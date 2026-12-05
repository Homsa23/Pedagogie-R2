import { OUT_OF_DEPARTMENT, departmentOfPromo, departmentOfStudent, ownsPromo, ownsStudent, scopeByPromo } from "../scope.js";
import express from "express";
import {
  find,
  insert,
  list,
  update,
} from "../db.js";
import { ALL_ROLES, requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import {
  createNotification,
  dayLabel,
  frDate,
  frTimestamp,
  slotRangeLabel,
  validateSessionCandidate,
} from "../helpers.js";
import { WISH_MESSAGES, hasValidWish } from "../wishLogic.js";
import { teacherMatriculeByName } from "../helpers.js";
import { settleMakeUp } from "./teacherAbsences.js";
import { dayOfIso, frShortDate, localIsoDate, WEEK_DAYS } from "../analytics.js";
import { now as clockNow } from "../clock.js";

const router = express.Router();

/* -------------------------------------------------------------------------- */
/*  Annonces (A2 → A1)                                                        */
/* -------------------------------------------------------------------------- */

router.get("/announcements", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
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
    if (req.user.role === "N1" && promo && promo !== "Toutes les promos" && !ownsPromo(req.user, promo)) {
      return res.status(403).json({ error: OUT_OF_DEPARTMENT });
    }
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
      targetPromo: announcement.promo === "Toutes les promos" ? null : announcement.promo,
      targetGroup: announcement.group,
      targetTab: "home",
      targetId: announcement.id,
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

router.get("/makeups", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  let items = list("makeups");
  if (req.user.role === "A1") {
    items = items.filter(
      (item) => item.group === req.user.group && item.status === "approved",
    );
  }
  if (req.user.role === "A2") {
    items = items.filter((item) => item.teacher === req.user.name);
  }
  res.json(scopeByPromo(req.user, items));
});

/**
 * Demande de rattrapage (W3.5 / AE-07) : pour une séance « à rattraper » de
 * l'enseignant (absence confirmée ou présumée) ou, à défaut, pour l'un de ses
 * propres enseignements. La date choisie fixe le jour ; N1 vérifie les salles
 * libres ce jour-là et valide un créneau sans conflit.
 */
router.post("/makeups", requireAuth, requireRole("A2"), (req, res) => {
  const body = req.body ?? {};
  if (body.teacher && body.teacher !== req.user.name) {
    return res.status(403).json({
      error: "Accès refusé : un enseignant ne peut demander un rattrapage que pour lui-même.",
    });
  }
  // Prérequis M0 : vœux (≥ 3 modules + créneaux) transmis au chef de département.
  if (!hasValidWish(list("wishes"), req.user.matricule)) {
    return res.status(409).json({ error: WISH_MESSAGES.prerequisite, code: "WISH_REQUIRED" });
  }

  let absence = null;
  if (body.absenceId) {
    absence = find("teacherAbsences", (item) => item.id === body.absenceId);
    if (!absence) return res.status(404).json({ error: "Séance à rattraper introuvable." });
    if (absence.teacherMatricule !== req.user.matricule && absence.teacherName !== req.user.name) {
      return res.status(403).json({ error: "Cette séance à rattraper ne vous appartient pas." });
    }
    if (absence.status === "levee" || absence.makeUpStatus !== "a_rattraper") {
      return res.status(409).json({ error: "Cette séance n'est plus à rattraper (absence levée ou déjà rattrapée)." });
    }
    if (find("makeups", (item) => item.absenceId === absence.id && item.status === "pending")) {
      return res.status(409).json({ error: "Une demande de rattrapage est déjà en attente pour cette séance." });
    }
  }

  const source = absence ?? body;
  if (!source.module || !source.group || !body.date || !body.slot) {
    return res.status(400).json({ error: "Module, groupe, date et créneau requis." });
  }
  if (!find("modules", (item) => item.name === source.module)) {
    return res.status(400).json({ error: "Module inconnu." });
  }
  // Uniquement ses propres enseignements (module + groupe de son EDT).
  if (
    !absence &&
    !find("sessions", (item) => item.teacher === req.user.name && item.module === source.module && item.group === source.group)
  ) {
    return res.status(403).json({ error: `Vous n'enseignez pas ${source.module} au ${source.group} : rattrapage impossible.` });
  }
  const date = String(body.date).slice(0, 10);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? dayOfIso(date) : null;
  if (!day || !WEEK_DAYS.includes(day)) {
    return res.status(400).json({ error: "Date invalide : le rattrapage doit tomber un jour ouvré (dimanche → jeudi)." });
  }
  if (date < localIsoDate(clockNow())) {
    return res.status(400).json({ error: "La date du rattrapage ne peut pas être dans le passé." });
  }

  const request = insert("makeups", {
    module: source.module,
    type: absence?.type ?? body.type ?? "TD",
    promo: absence?.promo ?? body.promo ?? "Licence 3",
    group: source.group,
    absenceId: absence?.id ?? null,
    missedDate: absence?.date ?? null,
    // Toujours l'enseignant authentifié : impossible d'agir au nom d'un collègue.
    teacher: req.user.name,
    room: body.room ?? "Salle B-04",
    day,
    date,
    slot: body.slot,
    slotLabel: slotRangeLabel(body.slot),
    reason: String(body.reason ?? "").trim(),
    status: "pending",
    createdAt: frDate(),
    createdAtIso: new Date().toISOString(),
  });
  createNotification({
    targetRoles: ["N1"],
    targetDepartment: departmentOfPromo(request.promo),
    targetTab: "demandes",
    targetId: request.id,
    title: "Nouvelle demande de rattrapage",
    message: `${request.teacher} demande un rattrapage (${request.module} · ${request.group}) le ${dayLabel(request.day)} ${frShortDate(request.date)} à ${request.slotLabel}${request.missedDate ? ` — séance manquée du ${frShortDate(request.missedDate)}` : ""}.`,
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
    if (!ownsPromo(req.user, request.promo)) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
    if (request.status !== "pending") {
      return res.status(409).json({ error: "Cette demande de rattrapage a déjà été traitée." });
    }
    const decision = req.body?.decision;
    // no_room : aucune salle libre ce jour-là sur ce créneau — l'enseignant est notifié (W4).
    if (!["approve", "reject", "no_room"].includes(decision)) {
      return res.status(400).json({ error: "Décision invalide." });
    }

    let session = null;
    // Affectation de salle par N1 (optionnelle) : sinon la salle proposée.
    const room = String(req.body?.room ?? "").trim() || request.room;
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
          room,
          date: request.date,
        },
        list("sessions"),
        list("rooms"),
      );
      if (!check.ok) {
        const noRoom = ["RG-05", "RG-07", "E-06"].includes(check.rule); // salle occupée, inadaptée ou indisponible
        recordAudit({
          req,
          action: noRoom ? "MAKEUP_NO_ROOM" : "MAKEUP_CONFLICT",
          target: request.id,
          detail: `${noRoom ? "Aucune salle disponible" : "Conflit de planification"} pour le rattrapage ${request.module} (${request.group}) — ${check.error}`,
          meta: { room },
        });
        return res
          .status(409)
          .json({ error: check.error, code: noRoom ? "NO_ROOM" : "CONFLICT" });
      }
      session = insert("sessions", {
        day: request.day,
        slot: request.slot,
        module: request.module,
        type: request.type,
        promo: request.promo,
        group: request.group,
        room,
        teacher: request.teacher,
        status: "rattrapage",
        // Séance datée unique (pas une séance hebdomadaire) : n'apparaît que la semaine du rattrapage.
        date: request.date,
        makeupId: request.id,
        absenceId: request.absenceId ?? null,
      });
    }

    const updated = update("makeups", request.id, {
      status: decision === "approve" ? "approved" : decision === "no_room" ? "no_room" : "rejected",
      room: decision === "approve" ? room : request.room,
      reviewedAt: frTimestamp(),
      reviewedBy: req.user.name,
      reviewNote: String(req.body?.note ?? "").trim(),
    });

    const teacherMatricule = teacherMatriculeByName(request.teacher);
    const title =
      decision === "approve"
        ? `Rattrapage validé (${request.module})`
        : decision === "no_room"
          ? `Aucune salle disponible (${request.module})`
          : `Rattrapage refusé (${request.module})`;
    const message =
      decision === "approve"
        ? `Séance de rattrapage ajoutée à l'EDT : ${request.module} (${request.group}) le ${dayLabel(request.day)} ${frShortDate(request.date)} · ${request.slotLabel} en ${room}.`
        : decision === "no_room"
          ? `Aucune salle n'est libre le ${dayLabel(request.day)} ${frShortDate(request.date)} à ${request.slotLabel}. Proposez un autre créneau.`
          : `La demande de rattrapage pour ${request.module} (${request.group}) a été refusée par N1.`;
    if (teacherMatricule) {
      createNotification({ targetRoles: ["A2"], targetTeacher: teacherMatricule, targetTab: "rattrapages", targetId: request.id, title, message });
    }
    if (decision === "approve") {
      if (request.absenceId) update("teacherAbsences", request.absenceId, { makeUpStatus: "rattrapee", makeupSessionId: session.id });
      else settleMakeUp(request.teacher, request.module, request.group);
      createNotification({
        targetRoles: ["A1"],
        targetPromo: request.promo,
        targetGroup: request.group,
        targetTab: "edt",
        targetId: session?.id ?? request.id,
        title,
        message,
      });
    }
    recordAudit({
      req,
      action: decision === "approve" ? "MAKEUP_APPROVE" : decision === "no_room" ? "MAKEUP_NO_ROOM" : "MAKEUP_REJECT",
      target: request.id,
      detail:
        decision === "approve"
          ? `Rattrapage validé pour ${request.module} (${request.group}) — salle affectée : ${room}.`
          : `Rattrapage refusé pour ${request.module} (${request.group}).`,
      meta: { decision, room: decision === "approve" ? room : null, sessionId: session?.id ?? null },
    });
    res.json({ ...updated, session });
  },
);

/* -------------------------------------------------------------------------- */
/*  Exclusions (W3)                                                           */
/* -------------------------------------------------------------------------- */

router.get("/exclusions", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  let items = list("exclusions");
  if (req.user.role === "A1") {
    items = items.filter(
      (item) => item.studentMatricule === req.user.matricule,
    );
  }
  if (req.user.role === "N1") items = items.filter((item) => ownsStudent(req.user, item.studentMatricule));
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
      (item) => item.matricule === body.studentMatricule && item.role === "A1",
    );
    if (!student) {
      return res.status(404).json({ error: "Étudiant introuvable." });
    }
    if (!ownsStudent(req.user, student.matricule)) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
    const duplicate = find(
      "exclusions",
      (item) =>
        item.studentMatricule === body.studentMatricule &&
        item.module === body.module &&
        ["proposed_n2", "confirmed"].includes(item.status),
    );
    if (duplicate) {
      return res.status(409).json({
        error: "Une procédure d'exclusion est déjà en cours ou confirmée pour cet étudiant et ce module.",
      });
    }
    const moduleMeta = find("modules", (item) => item.name === body.module);
    const absenceCount = Number(body.absenceCount ?? 0);
    const absenceRate = moduleMeta
      ? Math.min(100, Math.round((absenceCount / moduleMeta.totalSessions) * 100))
      : 0;
    const exclusion = insert("exclusions", {
      studentMatricule: body.studentMatricule,
      studentName: student.name,
      group: student.group,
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
      targetTab: "exclusions",
      targetId: exclusion.id,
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
    if (exclusion.status !== "proposed_n2") {
      return res.status(409).json({ error: "Cette proposition d'exclusion a déjà été tranchée." });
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
      targetDepartment: departmentOfStudent(exclusion.studentMatricule),
      targetMatricule: exclusion.studentMatricule,
      targetTab: "absences",
      targetId: exclusion.id,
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
      action: decision === "confirm" ? "EXCLUSION_CONFIRM" : "EXCLUSION_REJECT",
      target: exclusion.id,
      detail: `Exclusion ${decision === "confirm" ? "confirmée" : "rejetée"} pour ${exclusion.studentName} (${exclusion.module})${note ? ` — ${note}` : ""}.`,
      meta: { decision, verificationCode: exclusion.verificationCode },
    });
    res.json(updated);
  },
);

export default router;
