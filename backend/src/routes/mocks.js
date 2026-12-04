import express from "express";
import { find, insert, list } from "../db.js";

const router = express.Router();

const MOCK_KEY = "pui-r2-mock-key";

function authorized(req, res) {
  const provided =
    req.get("X-Mock-Api-Key") ||
    req.get("x-api-key") ||
    req.query.apiKey ||
    MOCK_KEY;
  if (!provided) {
    res.status(401).json({ error: "Clé API mock requise." });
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
 * Simulateur PROGRES — réception d'une absence.
 * POST /mock/progres/absences (idempotent via Idempotency-Key).
 */
router.post("/progres/absences", (req, res) => {
  if (!authorized(req, res)) return;
  const key = req.get("Idempotency-Key");
  if (!key) {
    return res.status(400).json({ error: "En-tête Idempotency-Key requis." });
  }
  const existing = find(
    "idempotency",
    (item) => item.key === key && item.scope === "mock-progres-absences",
  );
  if (existing) {
    return res.json({
      ...existing.response,
      idempotent: true,
      message: "Absence déjà reçue — rejeu idempotent ignoré.",
    });
  }

  const body = req.body ?? {};
  if (!body.matricule || !body.module || !body.date) {
    return res
      .status(400)
      .json({ error: "matricule, module et date sont requis." });
  }

  const response = {
    received: true,
    idempotent: false,
    reference: `PROGRES-ABS-${Date.now().toString(36).toUpperCase()}`,
    matricule: body.matricule,
    module: body.module,
    date: body.date,
    justified: Boolean(body.justified),
    message: "Absence transmise à PROGRES.",
    receivedAt: new Date().toISOString(),
  };

  insert("idempotency", {
    key,
    scope: "mock-progres-absences",
    response,
    createdAt: new Date().toISOString(),
  });

  res.status(201).json(response);
});

export default router;
