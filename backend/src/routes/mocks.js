import express from "express";
import crypto from "node:crypto";
import { list } from "../db.js";
import { runIdempotent } from "../idempotency.js";

const router = express.Router();

// Simulateurs des systèmes externes (R13, PROGRES). L'accès exige la clé
// d'API partagée, transmise uniquement par en-tête (jamais dans l'URL).
const MOCK_KEY = process.env.MOCK_API_KEY || "pui-r2-mock-key";

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function authorized(req, res) {
  const provided = req.get("X-Mock-Api-Key") || req.get("x-api-key");
  if (!provided) {
    res.status(401).json({ error: "Clé API mock requise (en-tête X-Mock-Api-Key)." });
    return false;
  }
  if (!safeEqual(provided, MOCK_KEY)) {
    res.status(403).json({ error: "Clé API mock invalide." });
    return false;
  }
  return true;
}

/**
 * Simulateur du référentiel R13 — disponibilité des salles.
 * GET /mock/r13/salles/disponibilite
 */
router.get("/r13/salles/disponibilite", (req, res) => {
  if (!authorized(req, res)) return;
  const rooms = list("rooms").map((room) => ({
    code: room.code,
    type: room.type,
    building: room.building,
    capacity: room.capacity,
    status: room.status,
    available: room.status !== "maintenance",
    note: room.note || null,
  }));
  res.json({
    source: "R13",
    checkedAt: new Date().toISOString(),
    total: rooms.length,
    available: rooms.filter((room) => room.available).length,
    maintenance: rooms.filter((room) => !room.available).length,
    rooms,
  });
});

/**
 * Simulateur PROGRES — groupes pédagogiques.
 * GET /mock/progres/groupes
 */
router.get("/progres/groupes", (req, res) => {
  if (!authorized(req, res)) return;
  const groups = list("groups").map((group) => ({
    ...group,
    students: list("users").filter(
      (user) => user.role === "A1" && user.group === group.name,
    ).length,
  }));
  res.json({
    source: "PROGRES",
    checkedAt: new Date().toISOString(),
    groups,
  });
});

/**
 * Simulateur PROGRES — réception d'une absence finalisée.
 * POST /mock/progres/absences (idempotent via Idempotency-Key).
 */
router.post("/progres/absences", (req, res) => {
  if (!authorized(req, res)) return;
  const body = req.body ?? {};
  if (!body.matricule || !body.module || !body.date) {
    return res
      .status(400)
      .json({ error: "matricule, module et date sont requis." });
  }
  const payload = {
    matricule: String(body.matricule),
    module: String(body.module),
    date: String(body.date),
    justified: Boolean(body.justified),
  };
  return runIdempotent({
    req,
    res,
    scope: "mock-progres-absences",
    actor: "mock-client",
    payload,
    handler: () => ({
      status: 201,
      body: {
        received: true,
        idempotent: false,
        reference: `PROGRES-ABS-${Date.now().toString(36).toUpperCase()}`,
        ...payload,
        message: "Absence transmise à PROGRES.",
        receivedAt: new Date().toISOString(),
      },
    }),
  });
});

export default router;
