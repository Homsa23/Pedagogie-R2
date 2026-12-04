/* -------------------------------------------------------------------------- */
/*  Services R2 : périmètre (RG-03), notifications ciblées (M4), journal      */
/*  RG-16, listes d'appel (RG-21), séances datées (RG-20), alertes (RG-12),   */
/*  détection d'absence enseignant (RG-14) et relances (RG-17).               */
/* -------------------------------------------------------------------------- */

import { filter, find, insert, list, remove, replaceCollection, update } from "../db.js";
import { frTimestamp } from "../helpers.js";
import {
  addDays,
  datedTimes,
  datesFor,
  groupIdsOf,
  isoDate,
  now,
  ref,
  semesterRange,
  sessionStartDate,
  settingsOf,
  studentCounters,
  targetLabel,
} from "./engine.js";

/* ------------------------------ Périmètre ---------------------------------- */

export function facultyOf(departmentId) {
  return ref.department(departmentId)?.facultyId ?? null;
}

/** Départements visibles par l'utilisateur (RG-03 : N1 ne voit que le sien). */
export function visibleDepartmentIds(user) {
  const all = list("departments");
  switch (user.role) {
    case "N3":
      return all.map((d) => d.id);
    case "N2":
    case "A3":
      return all.filter((d) => d.facultyId === user.facultyId).map((d) => d.id);
    case "N1":
      return user.departmentId ? [user.departmentId] : [];
    case "A2":
      return ref.teacher(user.teacherId)?.departmentIds ?? [];
    case "A1":
      return user.departmentId ? [user.departmentId] : [];
    default:
      return [];
  }
}

export function canSeeDepartment(user, departmentId) {
  return visibleDepartmentIds(user).includes(departmentId);
}

/** Département géré (N1) — refuse toute action sur un autre département. */
export function ownDepartment(req, res, departmentId) {
  if (req.user.role !== "N1") {
    res.status(403).json({ error: "Action réservée au chef de département (N1)." });
    return null;
  }
  const dep = departmentId ?? req.user.departmentId;
  if (dep !== req.user.departmentId) {
    res.status(403).json({ error: "Accès refusé (RG-03) : vous ne gérez que votre propre département." });
    return null;
  }
  return dep;
}

export function studentOfUser(user) {
  return user?.studentId ? ref.student(user.studentId) : null;
}

/* ------------------------------ Notifications M4 --------------------------- */

/**
 * Notification ciblée. `audience` (OU logique) :
 *   matricules, teacherIds, studentIds, groupIds (étudiants inscrits, y compris
 *   par une dette), deptRoles [{ role, departmentId }], facultyRoles [{ role, facultyId }].
 */
export function notify({ kind, title, message, audience, link = null }) {
  const at = now();
  return insert("notifications", {
    kind,
    title,
    message,
    link,
    audience,
    targetRoles: [],
    createdAt: frTimestamp(at),
    createdAtIso: at.toISOString(),
    readBy: [],
  });
}

export function audienceMatches(audience, user) {
  if (!audience || !user) return false;
  if (audience.matricules?.includes(user.matricule)) return true;
  if (user.teacherId && audience.teacherIds?.includes(user.teacherId)) return true;
  if (user.studentId && audience.studentIds?.includes(user.studentId)) return true;
  if (user.role === "A1" && audience.groupIds?.length) {
    const student = studentOfUser(user);
    if (student) {
      const groups = new Set([
        student.groupId,
        ...list("debtEnrollments").filter((d) => d.studentId === student.id).map((d) => d.groupId),
      ]);
      if (audience.groupIds.some((g) => groups.has(g))) return true;
    }
  }
  if (audience.deptRoles?.some((r) => r.role === user.role && (
    user.departmentId === r.departmentId || (user.role === "A2" && ref.teacher(user.teacherId)?.departmentIds?.includes(r.departmentId))
  ))) return true;
  if (audience.facultyRoles?.some((r) => r.role === user.role && user.facultyId === r.facultyId)) return true;
  return false;
}

export function headOf(departmentId) {
  return { role: "N1", departmentId };
}

/* ------------------------------ Journal RG-16 ------------------------------ */

export function trace(req, { action, target, before = null, after = null, reason = null, detail = "" }) {
  const entry = {
    id: `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    action,
    actor: req?.user?.matricule ?? "SYSTEM",
    actorName: req?.user?.name ?? "Système",
    actorRole: req?.user?.role ?? "SYSTEM",
    target: target ?? null,
    detail,
    before,
    after,
    reason,
    meta: { before, after, reason },
    departmentId: req?.user?.departmentId ?? null,
    createdAt: new Date().toISOString(),
  };
  insert("audit", entry);
  return entry;
}

/* ------------------------------ Listes d'appel ----------------------------- */

function choiceKey(day, slot) {
  return `${day}|${slot}`;
}

/** P-01 : inscrits d'une séance datée (groupe + endettés, selon leur choix E-10). */
export function rosterOf(session) {
  const groups = groupIdsOf(session);
  const key = choiceKey(session.day, session.slot);
  const debts = list("debtEnrollments");
  const home = list("students").filter((s) => groups.includes(s.groupId)).filter((s) => {
    const myDebts = debts.filter((d) => d.studentId === s.id);
    return !myDebts.some((d) => d.choices?.[key] === "dette");
  });
  const debtors = debts
    .filter((d) => d.courseId === session.courseId && groups.includes(d.groupId) && d.choices?.[key] !== "origine")
    .map((d) => ({ ...ref.student(d.studentId), debt: true }))
    .filter((s) => s.id);
  return [...home, ...debtors];
}

export function isEnrolled(session, studentId) {
  return rosterOf(session).some((s) => s.id === studentId);
}

/* ------------------------------ Séances datées RG-20 ----------------------- */

export function todayIso() {
  return isoDate(now());
}

/** (Ré)génère les séances datées futures d'une séance type, hors fériés/vacances. */
export function regenerateDated(template) {
  const range = semesterRange(template.semester);
  if (!range) return [];
  const from = todayIso() > range.start ? todayIso() : range.start;
  const keep = list("datedSessions").filter(
    (d) => d.templateId !== template.id || d.historique || d.date < from || d.rollCall?.openedAt || d.status !== "prevue",
  );
  const keptDates = new Set(keep.filter((d) => d.templateId === template.id).map((d) => d.date));
  const generated = datesFor(template, from, range.end)
    .filter((date) => !keptDates.has(date))
    .map((date) => {
      const times = datedTimes(template.departmentId, template.slot, date);
      return {
        id: `ds-${template.id}-${date}`,
        templateId: template.id,
        historique: false,
        departmentId: template.departmentId,
        courseId: template.courseId,
        type: template.type,
        sectionId: template.sectionId,
        groupId: template.groupId,
        teacherId: template.teacherId,
        replacementTeacherId: null,
        roomId: template.roomId,
        day: template.day,
        slot: template.slot,
        date,
        start: times.start,
        end: times.end,
        grid: times.kind,
        status: "prevue",
        rollCall: null,
      };
    });
  replaceCollection("datedSessions", [...keep, ...generated]);
  return generated;
}

export function removeFutureDated(templateId) {
  const from = todayIso();
  replaceCollection(
    "datedSessions",
    list("datedSessions").filter(
      (d) => d.templateId !== templateId || d.date < from || d.rollCall?.openedAt || d.status !== "prevue",
    ),
  );
}

export function sessionAudience(session) {
  return {
    teacherIds: [session.teacherId, session.replacementTeacherId].filter(Boolean),
    groupIds: groupIdsOf(session),
  };
}

export function sessionTitle(session) {
  const course = ref.course(session.courseId);
  return `${course?.name ?? "Séance"} ${session.type} — ${targetLabel(session)}`;
}

/* ------------------------------ Alertes RG-12 ------------------------------ */

/**
 * P-05 / P-06 : préavis à l'atteinte du seuil, alerte (N1 + étudiant) au
 * dépassement — une seule fois par matière et par valeur de seuil.
 */
export function evaluateAlerts(studentIds) {
  const emitted = [];
  for (const studentId of new Set(studentIds)) {
    const student = ref.student(studentId);
    if (!student) continue;
    for (const counter of studentCounters(studentId)) {
      if (!counter.courseCounted && counter.counted === 0) continue;
      const kinds = [];
      if (counter.counted >= counter.threshold) kinds.push("preavis");
      if (counter.counted > counter.threshold) kinds.push("depassement");
      for (const kind of kinds) {
        const already = find(
          "alertLog",
          (a) => a.studentId === studentId && a.courseId === counter.courseId && a.kind === kind && a.threshold === counter.threshold,
        );
        if (already) continue;
        insert("alertLog", { studentId, courseId: counter.courseId, kind, threshold: counter.threshold, at: now().toISOString() });
        if (kind === "preavis") {
          notify({
            kind: "preavis_seuil",
            title: "Préavis : seuil d'absences atteint",
            message: `${counter.courseName} : ${counter.counted} absence(s) comptée(s) sur ${counter.threshold} autorisées. La prochaine absence non justifiée dépassera le seuil.`,
            audience: { studentIds: [studentId] },
            link: { tab: "absences", courseId: counter.courseId },
          });
        } else {
          notify({
            kind: "seuil_depasse",
            title: "Seuil d'absences dépassé",
            message: `${counter.courseName} : ${counter.counted} absences comptées (seuil ${counter.threshold}).`,
            audience: { studentIds: [studentId] },
            link: { tab: "absences", courseId: counter.courseId },
          });
          notify({
            kind: "seuil_depasse",
            title: "Seuil d'absences dépassé",
            message: `${student.name} (${student.matricule}) — ${counter.courseName} : ${counter.counted} absences comptées (seuil ${counter.threshold}).`,
            audience: { deptRoles: [headOf(student.departmentId)] },
            link: { tab: "presences", studentId },
          });
        }
        emitted.push({ studentId, courseId: counter.courseId, kind });
      }
    }
  }
  return emitted;
}

export function evaluateDepartmentAlerts(departmentId) {
  const ids = list("studentAbsences").filter((a) => a.departmentId === departmentId).map((a) => a.studentId);
  return evaluateAlerts(ids);
}

/* ------------------------------ Tâches planifiées -------------------------- */

/** RG-14 / AE-02 : appel non ouvert à +15 min → « enseignant absent présumé ». */
export function detectTeacherAbsences() {
  const current = now();
  const flagged = [];
  for (const session of filter("datedSessions", (d) => !d.historique && d.status === "prevue" && !d.rollCall?.openedAt)) {
    const delay = Number(settingsOf(session.departmentId)?.teacherAbsenceDelayMinutes ?? 15);
    const start = sessionStartDate(session);
    if (current.getTime() < start.getTime() + delay * 60000) continue;
    if (current.getTime() - start.getTime() > 36 * 3600000) continue; // pas de rattrapage massif du passé
    update("datedSessions", session.id, { status: "absent_presume" });
    const teacherId = session.replacementTeacherId ?? session.teacherId;
    const absence = insert("teacherAbsences", {
      datedSessionId: session.id,
      teacherId,
      departmentId: session.departmentId,
      origin: "detectee",
      reason: `Aucun appel ouvert ${delay} min après le début (RG-14).`,
      status: "presumee",
      decidedBy: null,
      decidedAt: null,
      regularization: null,
      makeup: null,
      createdAt: current.toISOString(),
    });
    const label = `${sessionTitle(session)}, ${session.date} ${session.start}`;
    notify({
      kind: "absence_enseignant",
      title: "Enseignant absent présumé",
      message: `${ref.teacher(teacherId)?.name} — ${label} : aucun appel ouvert à +${delay} min.`,
      audience: { deptRoles: [headOf(session.departmentId)] },
      link: { tab: "absences-enseignants", id: absence.id },
    });
    notify({
      kind: "absence_a_regulariser",
      title: "Absence à régulariser",
      message: `${label} : aucun appel n'a été ouvert. Régularisez (retard, oubli d'appel) avec un motif.`,
      audience: { teacherIds: [teacherId] },
      link: { tab: "absences", id: absence.id },
    });
    notify({
      kind: "seance_annulee",
      title: "Séance annulée",
      message: `${label} : enseignant absent présumé, la séance est indiquée comme annulée.`,
      audience: { groupIds: groupIdsOf(session) },
      link: { tab: "edt" },
    });
    flagged.push(session.id);
  }
  return flagged;
}

/** RG-17 : relance automatique 2 jours avant la clôture, aux seuls retardataires. */
export function remindLateTeachers(campaign, { manual = false } = {}) {
  const late = lateTeachers(campaign);
  if (late.length > 0) {
    notify({
      kind: "relance_voeux",
      title: "Relance : fiche de vœux non soumise",
      message: `La campagne de vœux ${campaign.semester} se clôture le ${campaign.closeAt}. Merci de soumettre votre fiche (au moins 3 choix classés).`,
      audience: { teacherIds: late.map((t) => t.id) },
      link: { tab: "voeux" },
    });
  }
  update("campaigns", campaign.id, {
    reminderSentAt: now().toISOString(),
    reminderCount: Number(campaign.reminderCount ?? 0) + 1,
    reminderManual: manual,
    remindedTeacherIds: late.map((t) => t.id),
  });
  return late;
}

export function permanentTeachers(departmentId) {
  return list("teachers").filter((t) => t.type === "permanent" && t.departmentIds.includes(departmentId));
}

export function lateTeachers(campaign) {
  const submitted = new Set(
    list("wishes").filter((w) => w.campaignId === campaign.id && w.submittedAt).map((w) => w.teacherId),
  );
  return permanentTeachers(campaign.departmentId).filter((t) => !submitted.has(t.id));
}

export function reminderTick() {
  const today = todayIso();
  const sent = [];
  for (const campaign of list("campaigns")) {
    if (campaign.status !== "ouverte" || campaign.reminderSentAt) continue;
    if (today >= addDays(campaign.closeAt, -2) && today <= campaign.closeAt) {
      sent.push({ campaignId: campaign.id, teachers: remindLateTeachers(campaign).map((t) => t.id) });
    }
  }
  return sent;
}

export function runScheduledTasks() {
  return { reminders: reminderTick(), teacherAbsences: detectTeacherAbsences() };
}

export { remove };
