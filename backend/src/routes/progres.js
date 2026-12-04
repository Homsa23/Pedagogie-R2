import express from "express";
import { find, filter, insert, list, update } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import { frTimestamp } from "../helpers.js";

const router = express.Router();

/* -------------------------------------------------------------------------- */
/*  Notes PROGRES — STRICTEMENT EN LECTURE SEULE                              */
/*  Aucune route d'écriture n'existe : toute tentative renvoie 405.           */
/* -------------------------------------------------------------------------- */

const GRADES_READ_ONLY_ERROR =
  "Notes PROGRES en lecture seule : aucune modification n'est possible depuis R2.";

function teacherScope(user) {
  const pairs = new Set();
  list("sessions")
    .filter((session) => session.teacher === user.name)
    .forEach((session) => pairs.add(`${session.module}::${session.group}`));
  return pairs;
}

function departmentGroups(user) {
  return new Set(
    list("groups")
      .filter((group) => group.department === user.department)
      .map((group) => group.name),
  );
}

function scopedGrades(user) {
  const grades = list("grades");
  switch (user.role) {
    case "A1":
      return grades.filter((item) => item.studentMatricule === user.matricule);
    case "A2": {
      const pairs = teacherScope(user);
      return grades.filter((item) => pairs.has(`${item.module}::${item.group}`));
    }
    case "N1": {
      const groups = departmentGroups(user);
      return grades.filter(
        (item) =>
          item.department === user.department &&
          (groups.size === 0 || groups.has(item.group)),
      );
    }
    case "N2":
    case "N3":
      return grades;
    default:
      return [];
  }
}

router.get(
  "/progres/grades",
  requireAuth,
  requireRole("A1", "A2", "N1", "N2", "N3"),
  (req, res) => {
    let items = scopedGrades(req.user);
    if (req.query.module) {
      items = items.filter((item) => item.module === req.query.module);
    }
    if (req.query.group) {
      items = items.filter((item) => item.group === req.query.group);
    }
    res.set("Cache-Control", "no-store");
    res.json({
      readOnly: true,
      source: "PROGRES",
      scope: req.user.role,
      count: items.length,
      grades: items,
    });
  },
);

router.all(["/progres/grades", "/progres/grades/*"], (req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD") return next();
  res.set("Allow", "GET");
  return res.status(405).json({ error: GRADES_READ_ONLY_ERROR });
});

router.get(
  "/progres/transmissions",
  requireAuth,
  requireRole("N1", "N2", "N3"),
  (_req, res) => {
    res.json(list("transmissions"));
  },
);

/**
 * Transmission officielle des décisions vers PROGRES (M4 / P-05).
 * L'en-tête `Idempotency-Key` garantit qu'un rejeu ne crée pas de doublon.
 */
router.post(
  "/progres/transmissions",
  requireAuth,
  requireRole("N1"),
  (req, res) => {
    const key = req.get("Idempotency-Key") || req.body?.idempotencyKey;
    if (!key) {
      return res
        .status(400)
        .json({ error: "En-tête Idempotency-Key requis." });
    }

    const existing = find(
      "idempotency",
      (item) => item.key === key && item.scope === "progres-transmission",
    );
    if (existing) {
      return res.json({
        ...existing.response,
        idempotent: true,
        status: "Transmis — Idempotent",
      });
    }

    const confirmed = filter(
      "exclusions",
      (item) => item.status === "confirmed",
    );
    const pending = confirmed.filter((item) => !item.progresSynced);
    pending.forEach((item) =>
      update("exclusions", item.id, {
        progresSynced: true,
        progresTransmittedAt: frTimestamp(),
      }),
    );

    const response = {
      status: "Transmis",
      idempotent: false,
      transmissionId: `TR-${Date.now().toString(36).toUpperCase()}`,
      count: pending.length,
      total: confirmed.length,
      transmittedAt: frTimestamp(),
      message:
        pending.length > 0
          ? `${pending.length} décision(s) transmise(s) à PROGRES.`
          : "Aucune nouvelle décision à transmettre (déjà synchronisé).",
    };

    insert("idempotency", {
      key,
      scope: "progres-transmission",
      response,
      createdAt: new Date().toISOString(),
    });
    insert("transmissions", {
      id: response.transmissionId,
      key,
      status: "Transmis",
      count: pending.length,
      total: confirmed.length,
      payload: pending.map((item) => ({
        reference: item.id,
        matricule: item.studentMatricule,
        module: item.module,
        decision: "exclusion",
        verificationCode: item.verificationCode,
      })),
      createdAt: new Date().toISOString(),
    });

    recordAudit({
      req,
      action: "PROGRES_TRANSMISSION",
      target: response.transmissionId,
      detail: response.message,
      meta: { idempotencyKey: key },
    });

    res.status(201).json(response);
  },
);

export default router;
