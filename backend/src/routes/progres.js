import express from "express";
import { find, filter, insert, list, update } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import { frTimestamp } from "../helpers.js";

const router = express.Router();

router.get(
  "/progres/transmissions",
  requireAuth,
  requireRole("N1", "N2"),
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
