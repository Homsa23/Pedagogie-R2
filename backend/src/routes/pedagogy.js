import express from "express";
import {
  find,
  filter,
  insert,
  list,
  update,
} from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import {
  createNotification,
  dayLabel,
  frDate,
  frTimestamp,
  slotRangeLabel,
  validateSessionCandidate,
} from "../helpers.js";

const router = express.Router();

/* -------------------------------------------------------------------------- */
/*  Annonces (A2 → A1)                                                        */
/* -------------------------------------------------------------------------- */

router.get("/announcements", requireAuth, (req, res) => {
  let items = list("announcements");
  if (req.user.role === "A1") {
    items = items.filter(
      (item) =>
        (item.promo === req.user.promo ||
          item.promo === "Toutes les promos") &&
        (item.group === req.user.group || item.group === "Tous les groupes"),
    );
  }
  res.json(items);
});

router.post(
  "/announcements",
  requireAuth,
  requireRole("A2", "N1"),
  (req, res) => {
    const { category, message, promo, group } = req.body ?? {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: "Message requis." });
    }
    const announcement = insert("announcements", {
      category: category ?? "Autre",
      message: String(message).trim(),
      promo: promo ?? "Licence 3",
      group: group ?? "Tous les groupes",
      author: req.user.name,
      createdAt: frDate(),
      createdAtIso: new Date().toISOString(),
    });
    createNotification({
      targetRoles: ["A1"],
      title: `Annonce : ${announcement.category}`,
      message: `${req.user.name} (${announcement.promo} · ${announcement.group}) : ${announcement.message}`,
    });
    recordAudit({
      req,
      action: "ANNOUNCEMENT_PUBLISH",
      target: announcement.id,
      detail: `Annonce « ${announcement.category} » publiée pour ${announcement.promo} · ${announcement.group}.`,
    });
    res.status(201).json(announcement);
  },
);

/* -------------------------------------------------------------------------- */
/*  Rattrapages (W4)                                                          */
/* -------------------------------------------------------------------------- */

router.get("/makeups", requireAuth, (req, res) => {
  let items = list("makeups");
  if (req.user.role === "A1") {
    items = items.filter((item) => item.group === req.user.group);
  }
  res.json(items);
});

router.post("/makeups", requireAuth, requireRole("A2"), (req, res) => {
  const body = req.body ?? {};
  if (!body.module || !body.date || !body.slot || !body.group) {
    return res
      .status(400)
      .json({ error: "Module, groupe, date et créneau requis." });
  }
  const request = insert("makeups", {
    module: body.module,
    type: body.type ?? "TD",
    promo: body.promo ?? "Licence 3",
    group: body.group,
    teacher: body.teacher ?? req.user.name,
    room: body.room ?? "Salle B-04",
    day: body.day ?? "mardi",
    date: body.date,
    slot: body.slot,
    slotLabel: slotRangeLabel(body.slot),
    reason: String(body.reason ?? "").trim(),
    status: "pending",
    createdAt: frDate(),
    createdAtIso: new Date().toISOString(),
  });
  createNotification({
    targetRoles: ["N1"],
    title: "Nouvelle demande de rattrapage",
    message: `${request.teacher} demande un rattrapage (${request.module} · ${request.group}) le ${request.date}.`,
  });
  recordAudit({
    req,
    action: "MAKEUP_REQUEST",
    target: request.id,
    detail: `Demande de rattrapage ${request.module} (${request.group}) le ${request.date} ${request.slot}.`,
  });
  res.status(201).json(request);
});

router.post(
  "/makeups/:id/review",
  requireAuth,
  requireRole("N1"),
  (req, res) => {
    const request = find("makeups", (item) => item.id === req.params.id);
    if (!request) {
      return res.status(404).json({ error: "Demande introuvable." });
    }
    const decision = req.body?.decision;
    if (!["approve", "reject"].includes(decision)) {
      return res.status(400).json({ error: "Décision invalide." });
    }

    let session = null;
    if (decision === "approve") {
      const check = validateSessionCandidate(
        {
          day: request.day,
          slot: request.slot,
          module: request.module,
          type: request.type,
          promo: request.promo,
          group: request.group,
          teacher: request.teacher,
          room: request.room,
        },
        list("sessions"),
        list("rooms"),
      );
      if (!check.ok) return res.status(409).json({ error: check.error });
      session = insert("sessions", {
        day: request.day,
        slot: request.slot,
        module: request.module,
        type: request.type,
        promo: request.promo,
        group: request.group,
        room: request.room,
        teacher: request.teacher,
        status: "rattrapage",
      });
    }

    const updated = update("makeups", request.id, {
      status: decision === "approve" ? "approved" : "rejected",
      reviewedAt: frTimestamp(),
      reviewedBy: req.user.name,
    });

    createNotification({
      targetRoles: ["A1", "A2"],
      title:
        decision === "approve"
          ? `Rattrapage validé (${request.module})`
          : `Rattrapage refusé (${request.module})`,
      message:
        decision === "approve"
          ? `Séance de rattrapage ajoutée à l'EDT : ${request.module} (${request.group}) le ${dayLabel(request.day)} · ${request.slotLabel} en ${request.room}.`
          : `La demande de rattrapage pour ${request.module} (${request.group}) a été refusée par N1.`,
    });
    recordAudit({
      req,
      action: "MAKEUP_REVIEW",
      target: request.id,
      detail: `Rattrapage ${decision === "approve" ? "validé" : "refusé"} pour ${request.module} (${request.group}).`,
    });
    res.json({ ...updated, session });
  },
);

/* -------------------------------------------------------------------------- */
/*  Exclusions (W3)                                                           */
/* -------------------------------------------------------------------------- */

router.get("/exclusions", requireAuth, (req, res) => {
  let items = list("exclusions");
  if (req.user.role === "A1") {
    items = items.filter(
      (item) => item.studentMatricule === req.user.matricule,
    );
  }
  res.json(items);
});

router.post(
  "/exclusions",
  requireAuth,
  requireRole("N1"),
  (req, res) => {
    const body = req.body ?? {};
    if (!body.studentMatricule || !body.module) {
      return res
        .status(400)
        .json({ error: "Étudiant et module requis." });
    }
    const student = find(
      "users",
      (item) => item.matricule === body.studentMatricule,
    );
    const moduleMeta = find("modules", (item) => item.name === body.module);
    const absenceCount = Number(body.absenceCount ?? 0);
    const absenceRate = moduleMeta
      ? Math.min(100, Math.round((absenceCount / moduleMeta.totalSessions) * 100))
      : 0;
    const exclusion = insert("exclusions", {
      studentMatricule: body.studentMatricule,
      studentName: student?.name ?? body.studentName ?? "Étudiant",
      group: body.group ?? student?.group ?? "",
      module: body.module,
      absenceCount,
      absenceRate,
      reason: String(body.reason ?? "").trim(),
      status: "proposed_n2",
      proposedAt: frTimestamp(),
      proposedBy: req.user.name,
      decidedAt: null,
      decisionNote: "",
      verificationCode:
        String(body.verificationCode ?? "").trim() ||
        `PV-${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
      progresSynced: false,
    });
    createNotification({
      targetRoles: ["N2"],
      title: "Proposition d'exclusion (W3)",
      message: `N1 propose l'exclusion de ${exclusion.studentName} en ${exclusion.module} (${absenceCount} absences).`,
    });
    recordAudit({
      req,
      action: "EXCLUSION_PROPOSE",
      target: exclusion.id,
      detail: `Proposition d'exclusion de ${exclusion.studentName} en ${exclusion.module}.`,
    });
    res.status(201).json(exclusion);
  },
);

router.post(
  "/exclusions/:id/decision",
  requireAuth,
  requireRole("N2"),
  (req, res) => {
    const exclusion = find("exclusions", (item) => item.id === req.params.id);
    if (!exclusion) {
      return res.status(404).json({ error: "Exclusion introuvable." });
    }
    const decision = req.body?.decision;
    if (!["confirm", "reject"].includes(decision)) {
      return res.status(400).json({ error: "Décision invalide." });
    }
    const note = String(req.body?.note ?? "").trim();
    const updated = update("exclusions", exclusion.id, {
      status: decision === "confirm" ? "confirmed" : "rejected",
      decidedAt: frTimestamp(),
      decidedBy: req.user.name,
      decisionNote: note,
      progresSynced: decision === "confirm",
    });
    createNotification({
      targetRoles: ["A1", "N1"],
      targetMatricule: exclusion.studentMatricule,
      title:
        decision === "confirm"
          ? `Décision officielle : Exclusion (${exclusion.module})`
          : `Proposition d'exclusion rejetée (${exclusion.module})`,
      message:
        decision === "confirm"
          ? `Le Doyen (N2) a confirmé l'exclusion de ${exclusion.studentName} en ${exclusion.module}. Décision transmise à PROGRES.`
          : `Le Doyen (N2) a rejeté la proposition d'exclusion pour ${exclusion.studentName} en ${exclusion.module}.`,
    });
    recordAudit({
      req,
      action: "EXCLUSION_DECIDE",
      target: exclusion.id,
      detail: `Exclusion ${decision === "confirm" ? "confirmée" : "rejetée"} pour ${exclusion.studentName}.`,
    });
    res.json(updated);
  },
);

export default router;
