import { OUT_OF_DEPARTMENT, departmentOfPromo, scopeByPromo, ownsPromo } from "../scope.js";
import express from "express";
import { filter, find, insert, list, update } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import {
  createNotification,
  dayLabel,
  frTimestamp,
  slotRangeLabel,
  teacherMatriculeByName,
} from "../helpers.js";
import { dayOfIso, frShortDate, localIsoDate, weekStart } from "../analytics.js";

/**
 * Absences enseignants (rapport hebdomadaire) :
 *  - déclarées à l'avance par l'enseignant (statut « confirmée ») ;
 *  - détectées automatiquement si l'appel n'est pas ouvert 15 min après le
 *    début de la séance (statut « présumée ») ;
 *  - régularisées : l'enseignant explique, N1 confirme ou lève l'absence.
 */
const router = express.Router();

export const DETECTION_DELAY_MINUTES = 15;
const STATUS_LABELS = { presumee: "présumée", confirmee: "confirmée", levee: "levée" };

/** Trace l'ouverture de l'appel (QR émis, présence marquée ou clôture). */
export function recordRollCall(sessionId, now = new Date()) {
  const date = localIsoDate(now);
  const existing = find("rollCalls", (item) => item.sessionId === sessionId && item.date === date);
  if (existing) return existing;
  return insert("rollCalls", { sessionId, date, openedAt: now.toISOString() });
}

function notifyCancellation(absence, title) {
  createNotification({
    targetRoles: ["A1"],
    targetPromo: absence.promo,
    targetGroup: absence.group,
    targetTab: "edt",
    targetId: absence.sessionId,
    title,
    message: `${absence.module} (${absence.type} · ${absence.group}) du ${dayLabel(absence.day)} ${frShortDate(absence.date)} à ${slotRangeLabel(absence.slot)} n'aura pas lieu : séance à rattraper.`,
  });
}

function absenceRecord(session, date, extra) {
  return {
    sessionId: session.id,
    teacherName: session.teacher,
    teacherMatricule: teacherMatriculeByName(session.teacher),
    module: session.module,
    type: session.type,
    promo: session.promo,
    group: session.group,
    room: session.room,
    day: session.day,
    slot: session.slot,
    date,
    week: weekStart(date),
    makeUpStatus: "a_rattraper",
    regularization: null,
    decidedBy: null,
    createdAtIso: new Date().toISOString(),
    ...extra,
  };
}

/**
 * Détection automatique (+15 min sans appel) pour les séances du jour.
 * Appelée par le planificateur du serveur et par N1 (démonstration).
 */
export function detectMissedRollCalls(now = new Date()) {
  const date = localIsoDate(now);
  const day = dayOfIso(date);
  const minutes = now.getHours() * 60 + now.getMinutes();
  const created = [];
  list("sessions")
    .filter((session) => session.day === day && session.status !== "rattrapage")
    .forEach((session) => {
      const [h, m] = String(session.slot).split(":").map(Number);
      if (minutes < h * 60 + m + DETECTION_DELAY_MINUTES) return;
      const opened = find("rollCalls", (item) => item.sessionId === session.id && item.date === date);
      const known = find("teacherAbsences", (item) => item.sessionId === session.id && item.date === date);
      if (opened || known) return;
      const absence = insert(
        "teacherAbsences",
        absenceRecord(session, date, { source: "auto", status: "presumee", reason: "Appel non ouvert 15 min après le début de la séance." }),
      );
      created.push(absence);
      createNotification({
        targetRoles: ["N1"],
        targetDepartment: departmentOfPromo(absence.promo),
        targetTab: "pilotage",
        targetId: absence.id,
        title: "Absence enseignant présumée (appel non ouvert)",
        message: `${absence.teacherName} n'a pas ouvert l'appel de ${absence.module} (${absence.group}) — ${dayLabel(day)} ${slotRangeLabel(session.slot)}.`,
      });
      if (absence.teacherMatricule) {
        createNotification({
          targetRoles: ["A2"],
          recipientMatricule: absence.teacherMatricule,
          targetTab: "schedule",
          targetId: absence.id,
          title: "Absence présumée — appel non ouvert",
          message: `Aucun appel ouvert pour ${absence.module} (${absence.group}) à ${slotRangeLabel(session.slot)}. Régularisez si vous étiez présent(e).`,
        });
      }
      recordAudit({
        req: null,
        action: "TEACHER_ABSENCE_DETECTED",
        target: absence.id,
        detail: `Absence présumée : ${absence.teacherName} — ${absence.module} (${absence.group}) ${date} ${session.slot}.`,
      });
    });
  return created;
}

function scoped(user) {
  const all = list("teacherAbsences");
  // AE-04 : l'étudiant voit les séances annulées de son groupe (absence non levée).
  if (user.role === "A1") {
    return all
      .filter((item) => item.promo === user.promo && (item.group === user.group || item.group === "Tous les groupes") && item.status !== "levee")
      .map(({ id, sessionId, module, type, promo, group, room, day, slot, date, week, status, makeUpStatus, teacherName }) => ({
        id, sessionId, module, type, promo, group, room, day, slot, date, week, status, makeUpStatus, teacherName,
      }));
  }
  if (user.role === "A2") {
    return all.filter((item) => item.teacherMatricule === user.matricule || item.teacherName === user.name);
  }
  return scopeByPromo(user, all);
}

router.get("/teacher-absences", requireAuth, requireRole("A1", "A2", "N1", "N2", "N3"), (req, res) => {
  let items = scoped(req.user);
  if (req.query.week) {
    const week = weekStart(String(req.query.week));
    items = items.filter((item) => weekStart(item.date) === week);
  }
  res.json([...items].sort((a, b) => `${b.date}${b.slot}`.localeCompare(`${a.date}${a.slot}`)));
});

router.post("/teacher-absences", requireAuth, requireRole("A2"), (req, res) => {
  const session = find("sessions", (item) => item.id === req.body?.sessionId);
  if (!session) return res.status(404).json({ error: "Séance introuvable." });
  if (session.teacher !== req.user.name) {
    return res.status(403).json({ error: "Vous ne pouvez déclarer une absence que sur vos propres séances." });
  }
  const date = String(req.body?.date ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || dayOfIso(date) !== session.day) {
    return res.status(400).json({ error: `La date doit correspondre à un ${dayLabel(session.day)} (jour de la séance).` });
  }
  const reason = String(req.body?.reason ?? "").trim();
  if (reason.length < 4) return res.status(400).json({ error: "Motif d'absence obligatoire (au moins 4 caractères)." });
  if (find("teacherAbsences", (item) => item.sessionId === session.id && item.date === date)) {
    return res.status(409).json({ error: "Une absence est déjà enregistrée pour cette séance à cette date." });
  }
  const absence = insert("teacherAbsences", absenceRecord(session, date, { source: "declared", status: "confirmee", reason }));
  createNotification({
    targetRoles: ["N1"],
    targetDepartment: departmentOfPromo(absence.promo),
    targetTab: "pilotage",
    targetId: absence.id,
    title: "Absence enseignant déclarée",
    message: `${req.user.name} sera absent(e) : ${absence.module} (${absence.group}) le ${dayLabel(absence.day)} ${frShortDate(date)} à ${slotRangeLabel(absence.slot)} — ${reason}`,
  });
  notifyCancellation(absence, `Séance annulée — ${absence.module}`);
  recordAudit({
    req,
    action: "TEACHER_ABSENCE_DECLARE",
    target: absence.id,
    detail: `Absence déclarée : ${absence.module} (${absence.group}) le ${date} ${absence.slot}.`,
  });
  res.status(201).json(absence);
});

router.post("/teacher-absences/:id/regularize", requireAuth, requireRole("A2"), (req, res) => {
  const absence = scoped(req.user).find((item) => item.id === req.params.id);
  if (!absence) return res.status(404).json({ error: "Absence introuvable." });
  if (absence.status === "levee") return res.status(409).json({ error: "Cette absence est déjà levée." });
  const note = String(req.body?.note ?? "").trim();
  if (note.length < 4) return res.status(400).json({ error: "Expliquez la régularisation (au moins 4 caractères)." });
  const updated = update("teacherAbsences", absence.id, {
    regularization: { note, requestedAt: new Date().toISOString(), presentClaim: Boolean(req.body?.present) },
  });
  createNotification({
    targetRoles: ["N1"],
    targetDepartment: departmentOfPromo(absence.promo),
    targetTab: "pilotage",
    targetId: absence.id,
    title: "Régularisation d'absence enseignant",
    message: `${req.user.name} régularise ${absence.module} (${absence.group}) du ${frShortDate(absence.date)} : ${note}`,
  });
  recordAudit({ req, action: "TEACHER_ABSENCE_REGULARIZE", target: absence.id, detail: `Régularisation demandée — ${note}` });
  res.json(updated);
});

router.post("/teacher-absences/:id/decision", requireAuth, requireRole("N1"), (req, res) => {
  const absence = find("teacherAbsences", (item) => item.id === req.params.id);
  if (!absence) return res.status(404).json({ error: "Absence introuvable." });
  if (!ownsPromo(req.user, absence.promo)) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  const decision = req.body?.decision;
  if (!["confirm", "lift"].includes(decision)) return res.status(400).json({ error: "Décision invalide (confirm ou lift)." });
  const status = decision === "confirm" ? "confirmee" : "levee";
  const updated = update("teacherAbsences", absence.id, {
    status,
    decidedBy: req.user.name,
    decidedAt: frTimestamp(),
    makeUpStatus: status === "levee" ? "sans_objet" : absence.makeUpStatus,
  });
  if (absence.teacherMatricule) {
    createNotification({
      targetRoles: ["A2"],
      recipientMatricule: absence.teacherMatricule,
      targetTab: "schedule",
      targetId: absence.id,
      title: `Absence ${STATUS_LABELS[status]} par le chef de département`,
      message: `${absence.module} (${absence.group}) du ${frShortDate(absence.date)} : absence ${STATUS_LABELS[status]}.`,
    });
  }
  if (status === "confirmee" && absence.source === "auto") {
    notifyCancellation(absence, `Séance non assurée — ${absence.module}`);
  }
  recordAudit({
    req,
    action: decision === "confirm" ? "TEACHER_ABSENCE_CONFIRM" : "TEACHER_ABSENCE_LIFT",
    target: absence.id,
    detail: `Absence de ${absence.teacherName} (${absence.module}, ${absence.date}) ${STATUS_LABELS[status]}.`,
  });
  res.json(updated);
});

router.post("/teacher-absences/detect", requireAuth, requireRole("N1"), (req, res) => {
  const at = req.body?.at ? new Date(req.body.at) : new Date();
  if (Number.isNaN(at.getTime())) return res.status(400).json({ error: "Date de détection invalide." });
  const created = detectMissedRollCalls(at);
  recordAudit({
    req,
    action: "TEACHER_ABSENCE_DETECT_RUN",
    target: localIsoDate(at),
    detail: `Détection des appels non ouverts : ${created.length} absence(s) présumée(s).`,
  });
  res.json({ created: created.length, items: created });
});

/** Rattrapage validé : la plus ancienne séance « à rattraper » correspondante est soldée. */
export function settleMakeUp(teacherName, module, group) {
  const pending = filter(
    "teacherAbsences",
    (item) =>
      item.teacherName === teacherName &&
      item.module === module &&
      item.group === group &&
      item.makeUpStatus === "a_rattraper" &&
      item.status !== "levee",
  ).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (pending) update("teacherAbsences", pending.id, { makeUpStatus: "rattrapee" });
  return pending ?? null;
}

export default router;
