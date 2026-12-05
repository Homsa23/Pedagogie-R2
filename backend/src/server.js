import "dotenv/config";
import express from "express";
import cors from "cors";
import { flush, initStore, store } from "./db.js";
import { ensureSeedExtensions, seedIfEmpty } from "./seed.js";
import { verifyToken } from "./auth.js";
import { mountSwagger } from "./swagger.js";
import { multerErrorHandler } from "./upload.js";
import authRoutes from "./routes/auth.js";
import scheduleRoutes from "./routes/schedule.js";
import attendanceRoutes from "./routes/attendance.js";
import resourcesRoutes from "./routes/resources.js";
import pedagogyRoutes from "./routes/pedagogy.js";
import notificationsRoutes from "./routes/notifications.js";
import progresRoutes from "./routes/progres.js";
import auditRoutes from "./routes/audit.js";
import exportRoutes from "./routes/exports.js";
import mockRoutes from "./routes/mocks.js";
import messagesRoutes from "./routes/messages.js";
import wishesRoutes from "./routes/wishes.js";
import reportsRoutes from "./routes/reports.js";
import teacherAbsencesRoutes from "./routes/teacherAbsences.js";
import settingsRoutes from "./routes/settings.js";
import suggestedEdtsRoutes from "./routes/suggestedEdts.js";
import { runScheduledTasks } from "./scheduler.js";

const PORT = Number(process.env.PORT || 8000);

/**
 * Le Recteur (N3) dispose d'une supervision globale en LECTURE SEULE.
 * Défense en profondeur : en plus du RBAC de chaque route, toute requête
 * d'écriture émise par un compte N3 est refusée, sauf la messagerie
 * hiérarchique et le marquage de ses propres notifications comme lues.
 */
const N3_WRITE_ALLOWLIST = [
  { method: "POST", pattern: /^\/api\/messages\/?$/ },
  { method: "POST", pattern: /^\/api\/notifications\/(read-all|[^/]+\/read)\/?$/ },
  { method: "POST", pattern: /^\/api\/auth\/login\/?$/ },
];

function rectorReadOnly(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return next();
  let payload;
  try {
    payload = verifyToken(header.slice(7));
  } catch {
    return next();
  }
  if (payload?.role !== "N3") return next();
  const allowed = N3_WRITE_ALLOWLIST.some(
    (rule) => rule.method === req.method && rule.pattern.test(req.originalUrl.split("?")[0]),
  );
  if (allowed) return next();
  return res.status(403).json({
    error:
      "Accès refusé : le Recteur (N3) dispose d'une supervision en lecture seule (aucune modification de l'EDT, des justificatifs, des notes ou des décisions W3).",
  });
}

/** En-têtes de sécurité de base (sans dépendance externe). */
function securityHeaders(_req, res, next) {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-site",
  });
  next();
}

export async function createApp() {
  await initStore();
  const seeded = seedIfEmpty();
  if (seeded) console.log("[seed] Base vide : jeu de démonstration créé.");
  const extended = ensureSeedExtensions();
  if (extended.length > 0) {
    console.log(`[seed] Données complétées : ${extended.join(", ")}.`);
  }

  const app = express();
  const origins = (process.env.FRONTEND_ORIGIN || "http://localhost:3000")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || origins.includes("*") || origins.includes(origin)) {
          return callback(null, true);
        }
        // En développement (téléphone sur le LAN, proxy Vite), toute origine
        // est tolérée ; en production seule la liste FRONTEND_ORIGIN passe.
        return callback(null, process.env.NODE_ENV !== "production");
      },
      credentials: true,
      exposedHeaders: ["Content-Disposition"],
    }),
  );
  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: true }));

  app.get("/", (_req, res) => {
    res.json({
      name: "PUI — R2 Pédagogie API",
      version: "1.0.0",
      mode: store.mode,
      docs: `http://localhost:${PORT}/docs`,
      openapi: `http://localhost:${PORT}/docs/openapi.yaml`,
      health: `http://localhost:${PORT}/api/health`,
    });
  });

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      mode: store.mode,
      seeded,
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api", rectorReadOnly);
  app.use("/api/auth", authRoutes);
  app.use("/api", scheduleRoutes);
  app.use("/api", attendanceRoutes);
  app.use("/api", resourcesRoutes);
  app.use("/api", pedagogyRoutes);
  app.use("/api", wishesRoutes);
  app.use("/api", teacherAbsencesRoutes);
  app.use("/api", settingsRoutes);
  app.use("/api", suggestedEdtsRoutes);
  app.use("/api", reportsRoutes);
  app.use("/api", notificationsRoutes);
  app.use("/api", progresRoutes);
  app.use("/api", messagesRoutes);
  app.use("/api", auditRoutes);
  app.use("/api", exportRoutes);
  app.use("/mock", mockRoutes);

  mountSwagger(app);

  app.use((req, res) => {
    res.status(404).json({ error: `Route inconnue : ${req.method} ${req.path}` });
  });

  // Erreurs de téléversement → JSON 400/413 en français.
  app.use(multerErrorHandler);
  app.use((error, _req, res, _next) => {
    if (error?.type === "entity.parse.failed") {
      return res.status(400).json({ error: "Corps JSON invalide." });
    }
    if (error?.type === "entity.too.large") {
      return res.status(413).json({ error: "Requête trop volumineuse." });
    }
    console.error("[api]", error);
    return res.status(500).json({ error: "Erreur interne du serveur." });
  });

  return { app, seeded };
}

async function start() {
  const { app } = await createApp();
  // Planificateur : détection des appels non ouverts (+15 min) et rapport
  // hebdomadaire automatique en fin de semaine (une seule fois par semaine).
  const tick = () => {
    try {
      runScheduledTasks();
    } catch (error) {
      console.warn("[scheduler]", error.message);
    }
  };
  tick();
  setInterval(tick, Number(process.env.SCHEDULER_INTERVAL_MS || 60_000)).unref();
  app.listen(PORT, () => {
    console.log("");
    console.log("  PUI — R2 Pédagogie · API");
    console.log(`  ➜  API        http://localhost:${PORT}`);
    console.log(`  ➜  Swagger    http://localhost:${PORT}/docs`);
    console.log(`  ➜  Stockage   ${store.mode}`);
    console.log("  Comptes démo  demo1234 (202331045891, ENS-2026-01, ...)");
    console.log("");
  });
  // Arrêt propre : les écritures Supabase en cours sont terminées avant de quitter.
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      flush().finally(() => process.exit(0));
    });
  }
}

// Démarrage automatique sauf import par la suite de tests (node --test).
if (process.env.PUI_NO_LISTEN !== "1") {
  start().catch((error) => {
    console.error("[fatal]", error);
    process.exit(1);
  });
}
