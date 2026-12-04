import "dotenv/config";
import express from "express";
import cors from "cors";
import { initStore, store } from "./db.js";
import { seedIfEmpty } from "./seed.js";
import { mountSwagger } from "./swagger.js";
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

const PORT = Number(process.env.PORT || 8000);

async function start() {
  await initStore();
  const seeded = seedIfEmpty();
  if (seeded) console.log("[seed] Base vide : jeu de démonstration créé.");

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
        return callback(null, true);
      },
      credentials: true,
      exposedHeaders: ["Content-Disposition"],
    }),
  );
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

  app.use("/api/auth", authRoutes);
  app.use("/api", scheduleRoutes);
  app.use("/api", attendanceRoutes);
  app.use("/api", resourcesRoutes);
  app.use("/api", pedagogyRoutes);
  app.use("/api", notificationsRoutes);
  app.use("/api", progresRoutes);
  app.use("/api", auditRoutes);
  app.use("/api", exportRoutes);
  app.use("/mock", mockRoutes);

  mountSwagger(app);

  app.use((req, res) => {
    res.status(404).json({ error: `Route inconnue : ${req.method} ${req.path}` });
  });

  app.use((error, _req, res, _next) => {
    if (error?.code === "LIMIT_FILE_SIZE") {
      return res
        .status(413)
        .json({ error: "Fichier trop volumineux : 20 Mo maximum." });
    }
    console.error("[api]", error);
    return res
      .status(500)
      .json({ error: error?.message || "Erreur interne du serveur." });
  });

  app.listen(PORT, () => {
    console.log("");
    console.log("  PUI — R2 Pédagogie · API");
    console.log(`  ➜  API        http://localhost:${PORT}`);
    console.log(`  ➜  Swagger    http://localhost:${PORT}/docs`);
    console.log(`  ➜  Stockage   ${store.mode}`);
    console.log("  Comptes démo  demo1234 (202331045891, ENS-2026-01, ...)");
    console.log("");
  });
}

start().catch((error) => {
  console.error("[fatal]", error);
  process.exit(1);
});
