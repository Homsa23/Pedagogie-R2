import express from "express";
import { find, insert, list, remove, update } from "../../db.js";
import { requireAuth, requireRole } from "../../auth.js";
import {
  WEEK_DAYS,
  allocatedRoomIds,
  assignmentCheck,
  blockingConflicts,
  calendar,
  cohortSize,
  conflictReport,
  dayNameOf,
  describeSession,
  gridOf,
  groupIdsOf,
  isTeachingDay,
  proposals,
  r13Status,
  ref,
  roomTypeAccepts,
  semesterKey,
  settingsOf,
  targetLabel,
  warnings,
  addDays,
} from "../engine.js";
import {
  canSeeDepartment,
  facultyOf,
  headOf,
  notify,
  ownDepartment,
  regenerateDated,
  removeFutureDated,
  sessionAudience,
  sessionTitle,
  studentOfUser,
  todayIso,
  trace,
  visibleDepartmentIds,
} from "../services.js";

const router = express.Router();
router.use(requireAuth);

const ALL = ["A1", "A2", "A3", "N1", "N2", "N3"];

function timetableStatus(departmentId) {
  return settingsOf(departmentId)?.timetable ?? { status: "brouillon" };
}

function enrich(session) {
  const course = ref.course(session.courseId);
  const teacher = ref.teacher(session.replacementTeacherId ?? session.teacherId);
  const room = ref.room(session.roomId);
  return {
    ...session,
    courseName: course?.name,
    courseCode: course?.code,
    specialtyId: course?.specialtyId,
    teacherName: teacher?.name,
    originalTeacherName: session.replacementTeacherId ? ref.teacher(session.teacherId)?.name : null,
    roomCode: room?.code,
    targetLabel: targetLabel(session),
    groupIds: groupIdsOf(session),
    departmentShort: ref.department(session.departmentId)?.short,
  };
}

/* ------------------------------ E-07 Vues ---------------------------------- */

function studentWeekly(student) {
  const debts = list("debtEnrollments").filter((d) => d.studentId === student.id);
  const all = list("templateSessions").filter((s) => s.status === "publiee" || timetableStatus(s.departmentId).status === "publie");
  const home = all.filter((s) => groupIdsOf(s).includes(student.groupId)).map((s) => ({ ...s, role: "origine" }));
  const debt = all
    .filter((s) => debts.some((d) => d.courseId === s.courseId && groupIdsOf(s).includes(d.groupId)))
    .map((s) => ({ ...s, role: "dette", debtId: debts.find((d) => d.courseId === s.courseId)?.id }));
  return [...home, ...debt].map((s) => {
    const overlap = (s.role === "dette" ? home : debt).find((o) => o.day === s.day && Number(o.slot) === Number(s.slot));
    const debtRecord = debts.find((d) => d.id === (s.debtId ?? overlap?.debtId));
    const choice = debtRecord?.choices?.[`${s.day}|${s.slot}`] ?? null;
    return { ...s, overlap: overlap ? overlap.id : null, choice, followed: !overlap || !choice ? true : choice === s.role };
  });
}

router.get("/timetable", requireRole(...ALL), (req, res) => {
  const user = req.user;
  const q = req.query;
  if (user.role === "A1") {
    const student = studentOfUser(user);
    if (!student) return res.json({ sessions: [], status: null });
    return res.json({ sessions: studentWeekly(student).map(enrich), status: timetableStatus(student.departmentId), grid: gridOf(student.departmentId) });
  }
  let sessions = list("templateSessions").filter((s) => visibleDepartmentIds(user).includes(s.departmentId));
  if (user.role === "A2") {
    sessions = list("templateSessions").filter((s) => s.teacherId === user.teacherId && (s.status === "publiee" || timetableStatus(s.departmentId).status === "publie"));
  }
  if (user.role === "A3" || (user.role === "N2" && !q.includeDrafts)) {
    sessions = sessions.filter((s) => timetableStatus(s.departmentId).status === "publie" || user.role === "N2");
  }
  if (q.departmentId) sessions = sessions.filter((s) => s.departmentId === q.departmentId);
  if (q.specialtyId) sessions = sessions.filter((s) => ref.course(s.courseId)?.specialtyId === q.specialtyId);
  if (q.teacherId) sessions = sessions.filter((s) => s.teacherId === q.teacherId);
  if (q.groupId) sessions = sessions.filter((s) => groupIdsOf(s).includes(q.groupId));
  if (q.sectionId) sessions = sessions.filter((s) => s.sectionId === q.sectionId || groupIdsOf(s).some((g) => ref.group(g)?.sectionId === q.sectionId));
  if (q.roomId) sessions = sessions.filter((s) => s.roomId === q.roomId);
  const departmentId = q.departmentId ?? user.departmentId ?? (user.teacherId ? ref.teacher(user.teacherId)?.departmentIds?.[0] : null);
  res.json({
    sessions: sessions.map(enrich),
    status: departmentId ? timetableStatus(departmentId) : null,
    grid: departmentId ? gridOf(departmentId) : null,
  });
});

/* ------------------------------ E-01 à E-04 Saisie ------------------------- */

function candidateFrom(body, departmentId, existing = null) {
  const base = existing ?? {};
  const type = body.type ?? base.type;
  return {
    id: existing?.id,
    departmentId,
    semester: base.semester ?? semesterKey(),
    courseId: body.courseId ?? base.courseId,
    type,
    sectionId: type === "CM" ? body.sectionId ?? base.sectionId ?? null : null,
    groupId: type === "CM" ? null : body.groupId ?? base.groupId ?? null,
    teacherId: body.teacherId ?? base.teacherId,
    roomId: body.roomId ?? base.roomId,
    day: body.day ?? base.day,
    slot: Number(body.slot ?? base.slot),
    status: base.status ?? "brouillon",
  };
}

function shapeErrors(candidate) {
  const course = ref.course(candidate.courseId);
  if (!course || course.departmentId !== candidate.departmentId) return "Matière hors département.";
  if (!["CM", "TD", "TP"].includes(candidate.type) || !course.types.includes(candidate.type)) return `Type ${candidate.type} non prévu pour ${course.name}.`;
  if (candidate.type === "CM") {
    const section = ref.section(candidate.sectionId);
    if (!section || section.specialtyId !== course.specialtyId) return "Un CM se place sur une section de la spécialité.";
  } else {
    const group = ref.group(candidate.groupId);
    if (!group || ref.section(group.sectionId)?.specialtyId !== course.specialtyId) return "Un TD/TP se place sur un groupe de la spécialité.";
  }
  if (!WEEK_DAYS.includes(candidate.day)) return "RG-01 : jour invalide (dimanche à jeudi).";
  if (!gridOf(candidate.departmentId).slots.some((s) => s.n === candidate.slot)) return "Créneau absent de la grille horaire du département.";
  return null;
}

function evaluate(candidate) {
  const blocking = blockingConflicts(candidate);
  return {
    blocking,
    warnings: warnings(candidate),
    proposals: blocking.length ? proposals(candidate) : [],
  };
}

router.post("/timetable/check", requireRole("N1"), (req, res) => {
  const departmentId = ownDepartment(req, res, req.body?.departmentId);
  if (!departmentId) return;
  const existing = req.body?.id ? find("templateSessions", (s) => s.id === req.body.id && s.departmentId === departmentId) : null;
  const candidate = candidateFrom(req.body ?? {}, departmentId, existing);
  const shape = shapeErrors(candidate);
  if (shape) return res.status(400).json({ error: shape });
  const started = performance.now();
  const result = evaluate(candidate);
  res.json({ ...result, assignment: assignmentCheck(candidate), elapsedMs: Math.round((performance.now() - started) * 10) / 10 });
});

function rejectConflict(res, candidate, result) {
  const first = result.blocking[0];
  return res.status(409).json({
    error: first.message,
    rule: first.rule,
    resource: first.resource,
    existing: first.existingLabel ?? null,
    conflicts: result.blocking,
    warnings: result.warnings,
    proposals: result.proposals,
  });
}

function notifyMove(before, after, reason) {
  const audience = {
    teacherIds: [...new Set([before?.teacherId, after?.teacherId].filter(Boolean))],
    groupIds: [...new Set([...(before ? groupIdsOf(before) : []), ...(after ? groupIdsOf(after) : [])])],
  };
  const label = sessionTitle(after ?? before);
  const message = after
    ? `${label} : ${before ? `${before.day} créneau ${before.slot} (${ref.room(before.roomId)?.code}) → ` : ""}${after.day} créneau ${after.slot} (${ref.room(after.roomId)?.code}). Motif : ${reason}.`
    : `${label} (${before.day} créneau ${before.slot}) est supprimée de l'EDT. Motif : ${reason}.`;
  notify({ kind: after ? "seance_deplacee" : "seance_annulee", title: after ? "Séance déplacée" : "Séance annulée", message, audience, link: { tab: "edt" } });
}

router.post("/timetable", requireRole("N1"), (req, res) => {
  const departmentId = ownDepartment(req, res, req.body?.departmentId);
  if (!departmentId) return;
  const candidate = candidateFrom(req.body ?? {}, departmentId);
  const shape = shapeErrors(candidate);
  if (shape) return res.status(400).json({ error: shape });
  const unassigned = assignmentCheck(candidate);
  if (unassigned) return res.status(422).json({ error: unassigned, rule: "V-07" });
  const result = evaluate(candidate);
  if (result.blocking.length) return rejectConflict(res, candidate, result);
  const published = timetableStatus(departmentId).status === "publie";
  if (published && !String(req.body?.motif ?? "").trim()) {
    return res.status(400).json({ error: "E-08 : EDT publié — un motif est obligatoire pour toute modification." });
  }
  const saved = insert("templateSessions", { ...candidate, status: published ? "publiee" : "brouillon", updatedAt: new Date().toISOString() });
  if (published) {
    regenerateDated(saved);
    trace(req, { action: "EDT_PUBLISHED_ADD", target: saved.id, after: saved, reason: req.body.motif, detail: describeSession(saved) });
    notifyMove(null, saved, req.body.motif);
  }
  res.status(201).json({ session: enrich(saved), warnings: result.warnings });
});

router.put("/timetable/:id", requireRole("N1"), (req, res) => {
  const existing = find("templateSessions", (s) => s.id === req.params.id);
  if (!existing) return res.status(404).json({ error: "Séance introuvable." });
  const departmentId = ownDepartment(req, res, existing.departmentId);
  if (!departmentId) return;
  const candidate = candidateFrom(req.body ?? {}, departmentId, existing);
  const shape = shapeErrors(candidate);
  if (shape) return res.status(400).json({ error: shape });
  const teacherChanged = candidate.teacherId !== existing.teacherId || candidate.courseId !== existing.courseId || candidate.type !== existing.type || (candidate.groupId ?? candidate.sectionId) !== (existing.groupId ?? existing.sectionId);
  if (teacherChanged) {
    const unassigned = assignmentCheck(candidate);
    if (unassigned) return res.status(422).json({ error: unassigned, rule: "V-07" });
  }
  const result = evaluate(candidate);
  if (result.blocking.length) return rejectConflict(res, candidate, result);
  const published = existing.status === "publiee";
  if (published && !String(req.body?.motif ?? "").trim()) {
    return res.status(400).json({ error: "E-08 : EDT publié — un motif est obligatoire pour toute modification." });
  }
  const saved = update("templateSessions", existing.id, { ...candidate, updatedAt: new Date().toISOString() });
  if (published) {
    regenerateDated(saved);
    trace(req, { action: "EDT_PUBLISHED_MOVE", target: saved.id, before: existing, after: saved, reason: req.body.motif, detail: `${describeSession(existing)} → ${describeSession(saved)}` });
    notifyMove(existing, saved, req.body.motif);
  }
  res.json({ session: enrich(saved), warnings: result.warnings });
});

router.delete("/timetable/:id", requireRole("N1"), (req, res) => {
  const existing = find("templateSessions", (s) => s.id === req.params.id);
  if (!existing) return res.status(404).json({ error: "Séance introuvable." });
  if (!ownDepartment(req, res, existing.departmentId)) return;
  const motif = req.body?.motif ?? req.query.motif;
  if (existing.status === "publiee" && !String(motif ?? "").trim()) {
    return res.status(400).json({ error: "E-08 : EDT publié — un motif est obligatoire." });
  }
  remove("templateSessions", existing.id);
  if (existing.status === "publiee") {
    removeFutureDated(existing.id);
    trace(req, { action: "EDT_PUBLISHED_DELETE", target: existing.id, before: existing, reason: motif, detail: describeSession(existing) });
    notifyMove(existing, null, motif);
  }
  res.json({ ok: true });
});

/* ------------------------------ E-05 / E-08 Rapport et publication --------- */

router.get("/timetable/conflicts", requireRole("N1", "N2", "N3"), (req, res) => {
  const departmentId = req.query.departmentId ?? req.user.departmentId;
  if (!canSeeDepartment(req.user, departmentId)) return res.status(403).json({ error: "Accès refusé (RG-03)." });
  const started = performance.now();
  const report = conflictReport(departmentId);
  res.json({ ...report, status: timetableStatus(departmentId), elapsedMs: Math.round((performance.now() - started) * 10) / 10 });
});

router.post("/timetable/publish", requireRole("N1"), (req, res) => {
  const departmentId = ownDepartment(req, res, req.body?.departmentId);
  if (!departmentId) return;
  const report = conflictReport(departmentId);
  if (report.blocking.length > 0) {
    return res.status(409).json({ error: `Publication impossible : ${report.blocking.length} conflit(s) bloquant(s) subsiste(nt) (E-05).`, conflicts: report.blocking });
  }
  const sessions = list("templateSessions").filter((s) => s.departmentId === departmentId);
  if (sessions.length === 0) return res.status(409).json({ error: "Aucune séance à publier." });
  let generated = 0;
  for (const session of sessions) {
    const saved = update("templateSessions", session.id, { status: "publiee" });
    generated += regenerateDated(saved).length;
  }
  const settings = settingsOf(departmentId);
  const timetable = { status: "publie", publishedAt: new Date().toISOString(), publishedBy: req.user.matricule, version: Number(settings.timetable?.version ?? 0) + 1 };
  update("deptSettings", settings.id, { timetable });
  trace(req, { action: "EDT_PUBLISH", target: departmentId, before: settings.timetable ?? null, after: timetable, detail: `Publication de l'EDT : ${sessions.length} séances types, ${generated} séances datées générées.` });
  notify({
    kind: "edt_publie",
    title: "Emploi du temps publié",
    message: `L'emploi du temps du ${semesterKey()} (${ref.department(departmentId)?.name}) est publié.`,
    audience: { deptRoles: [{ role: "A1", departmentId }, { role: "A2", departmentId }, { role: "A3", departmentId }], teacherIds: [...new Set(sessions.map((s) => s.teacherId))], groupIds: [...new Set(sessions.flatMap(groupIdsOf))] },
    link: { tab: "edt" },
  });
  res.json({ status: timetable, sessions: sessions.length, generated, warnings: report.warnings });
});

/* ------------------------------ Séances datées ----------------------------- */

router.get("/dated-sessions", requireRole(...ALL), (req, res) => {
  const user = req.user;
  const from = req.query.from ?? todayIso();
  const to = req.query.to ?? addDays(from, 6);
  let items = list("datedSessions").filter((d) => d.date >= from && d.date <= to);
  if (user.role === "A1") {
    const student = studentOfUser(user);
    const weekly = student ? studentWeekly(student) : [];
    const followedIds = new Set(weekly.filter((s) => s.followed).map((s) => s.id));
    const allIds = new Set(weekly.map((s) => s.id));
    items = items
      .filter((d) => (d.templateId ? allIds.has(d.templateId) : groupIdsOf(d).includes(student?.groupId)))
      .map((d) => ({ ...d, followed: d.templateId ? followedIds.has(d.templateId) : true }));
  } else if (user.role === "A2") {
    items = items.filter((d) => d.teacherId === user.teacherId || d.replacementTeacherId === user.teacherId);
  } else {
    items = items.filter((d) => visibleDepartmentIds(user).includes(d.departmentId));
    if (req.query.departmentId) items = items.filter((d) => d.departmentId === req.query.departmentId);
    if (req.query.teacherId) items = items.filter((d) => d.teacherId === req.query.teacherId);
    if (req.query.groupId) items = items.filter((d) => groupIdsOf(d).includes(req.query.groupId));
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  res.json({ from, to, sessions: items.map(enrich) });
});

/** Démonstration RG-20 : nombre de séances datées par date (fériés, Ramadan). */
router.get("/dated-sessions/summary", requireRole("N1", "N2", "N3"), (req, res) => {
  const departmentId = req.query.departmentId ?? req.user.departmentId;
  if (!canSeeDepartment(req.user, departmentId)) return res.status(403).json({ error: "Accès refusé (RG-03)." });
  const cal = calendar();
  const items = list("datedSessions").filter((d) => d.departmentId === departmentId);
  const byDate = new Map();
  items.forEach((d) => {
    const entry = byDate.get(d.date) ?? { date: d.date, count: 0, ramadan: 0, historique: 0 };
    entry.count += 1;
    if (d.grid === "ramadan") entry.ramadan += 1;
    if (d.historique) entry.historique += 1;
    byDate.set(d.date, entry);
  });
  res.json({
    holidays: (cal.holidays ?? []).map((h) => ({ ...h, sessions: byDate.get(h.date)?.count ?? 0 })),
    vacations: cal.vacations,
    ramadan: { ...cal.ramadan, sessions: items.filter((d) => d.grid === "ramadan").length, sample: items.filter((d) => d.grid === "ramadan").slice(0, 3).map(enrich) },
    days: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    total: items.length,
  });
});

/* ------------------------------ E-10 Choix de l'étudiant endetté ----------- */

router.get("/debts/mine", requireRole("A1"), (req, res) => {
  const student = studentOfUser(req.user);
  if (!student) return res.json([]);
  const weekly = studentWeekly(student);
  const debts = list("debtEnrollments").filter((d) => d.studentId === student.id);
  res.json(
    debts.map((debt) => {
      const overlaps = weekly
        .filter((s) => s.role === "dette" && s.debtId === debt.id && s.overlap)
        .map((s) => ({
          key: `${s.day}|${s.slot}`,
          day: s.day,
          slot: s.slot,
          debtSession: enrich(s),
          homeSession: enrich(weekly.find((h) => h.id === s.overlap)),
          choice: debt.choices?.[`${s.day}|${s.slot}`] ?? null,
        }));
      return { ...debt, courseName: ref.course(debt.courseId)?.name, groupLabel: targetLabel({ groupId: debt.groupId }), overlaps };
    }),
  );
});

router.post("/debts/:id/choice", requireRole("A1"), (req, res) => {
  const student = studentOfUser(req.user);
  const debt = find("debtEnrollments", (d) => d.id === req.params.id);
  if (!debt || !student || debt.studentId !== student.id) return res.status(404).json({ error: "Inscription en dette introuvable." });
  const { key, choice } = req.body ?? {};
  if (!["dette", "origine"].includes(choice) || !/^[a-z]+\|\d+$/.test(key ?? "")) return res.status(400).json({ error: "Choix invalide." });
  const updated = update("debtEnrollments", debt.id, { choices: { ...debt.choices, [key]: choice } });
  notify({
    kind: "choix_endette",
    title: "Choix de séance d'un étudiant endetté",
    message: `${student.name} suivra la séance ${choice === "dette" ? `de sa dette (${ref.course(debt.courseId)?.name})` : "de son groupe d'origine"} le ${key.replace("|", " créneau ")}.`,
    audience: { deptRoles: [headOf(student.departmentId)] },
  });
  res.json(updated);
});

/* ------------------------------ E-09 EMD ----------------------------------- */

function examPeriod() {
  return calendar()?.emdPeriods?.find((p) => p.semester === semesterKey()) ?? null;
}

function sectionSize(sectionId) {
  return cohortSize({ sectionId });
}

/** Contrôles bloquants d'un EMD (surveillants, salles, section, capacité, type, R13). */
function examConflicts(candidate) {
  const out = [];
  const period = examPeriod();
  if (!period || candidate.date < period.start || candidate.date > period.end) {
    out.push({ rule: "E-09", kind: "periode", message: `La date doit appartenir à la période d'EMD (${period?.start} → ${period?.end}).` });
  }
  if (!WEEK_DAYS.includes(dayNameOf(candidate.date))) out.push({ rule: "RG-01", kind: "jour", message: "RG-01 : les EMD se programment du dimanche au jeudi." });
  const teaching = isTeachingDay(candidate.date);
  if (!teaching.ok) out.push({ rule: "RG-19", kind: "calendrier", message: `${teaching.reason}.` });
  const others = list("exams").filter((e) => e.id !== candidate.id && e.date === candidate.date && Number(e.slot) === Number(candidate.slot));
  const sameSection = others.find((e) => e.sectionId === candidate.sectionId);
  if (sameSection) {
    out.push({ rule: "RG-06", kind: "section", existing: sameSection.id, message: `RG-06 — La section a déjà l'EMD ${ref.course(sameSection.courseId)?.name} sur ce créneau.` });
  }
  const sameDay = list("exams").filter((e) => e.id !== candidate.id && e.date === candidate.date && e.sectionId === candidate.sectionId);
  if (sameDay.length >= 2) out.push({ rule: "E-12", kind: "max", message: "E-12 — Maximum 2 EMD par jour et par section." });
  for (const proctorId of candidate.proctorIds ?? []) {
    const clash = others.find((e) => (e.proctorIds ?? []).includes(proctorId));
    if (clash) out.push({ rule: "RG-04", kind: "surveillant", existing: clash.id, message: `RG-04 — ${ref.teacher(proctorId)?.name} surveille déjà ${ref.course(clash.courseId)?.name} sur ce créneau.` });
  }
  let capacity = 0;
  for (const roomId of candidate.roomIds ?? []) {
    const room = ref.room(roomId);
    if (!room) {
      out.push({ rule: "RG-05", kind: "salle", message: "Salle introuvable." });
      continue;
    }
    capacity += room.capacity;
    if (!allocatedRoomIds(candidate.departmentId).includes(roomId)) out.push({ rule: "RG-05", kind: "salle", message: `RG-05 — ${room.code} n'est pas attribuée à votre département.` });
    if (!r13Status(room).available) out.push({ rule: "RG-05", kind: "r13", message: `RG-05 / R13 — ${room.code} est en maintenance.` });
    const clash = others.find((e) => (e.roomIds ?? []).includes(roomId));
    if (clash) out.push({ rule: "RG-05", kind: "salle", existing: clash.id, message: `RG-05 — ${room.code} accueille déjà l'EMD ${ref.course(clash.courseId)?.name}.` });
    if (!roomTypeAccepts("EMD", room.type)) out.push({ rule: "RG-07", kind: "type", message: `RG-07 — ${room.code} ne convient pas à un examen écrit.` });
  }
  const size = sectionSize(candidate.sectionId);
  if (capacity < size) out.push({ rule: "RG-07", kind: "capacite", message: `RG-07 — Capacité totale ${capacity} places pour ${size} étudiants : ajoutez une salle (E-12).` });
  if ((candidate.proctorIds ?? []).length < 1) {
    out.push({ rule: "E-09", kind: "surveillants", message: "E-09 — Désignez au moins un enseignant surveillant." });
  }
  return out;
}

function examProposals(candidate, limit = 4) {
  const period = examPeriod();
  if (!period) return [];
  const out = [];
  const grid = gridOf(candidate.departmentId);
  for (let date = period.start; date <= period.end && out.length < limit; date = addDays(date, 1)) {
    if (!WEEK_DAYS.includes(dayNameOf(date)) || !isTeachingDay(date).ok) continue;
    for (const slot of grid.slots) {
      if (out.length >= limit) break;
      const next = { ...candidate, date, slot: slot.n };
      if (examConflicts(next).length === 0) out.push({ date, slot: slot.n, reason: `${date} créneau ${slot.n} (${slot.start}–${slot.end})` });
    }
  }
  return out;
}

function enrichExam(exam) {
  const course = ref.course(exam.courseId);
  const slot = gridOf(exam.departmentId).slots.find((s) => s.n === Number(exam.slot));
  return {
    ...exam,
    courseName: course?.name,
    specialtyId: course?.specialtyId,
    sectionLabel: ref.section(exam.sectionId)?.label,
    rooms: (exam.roomIds ?? []).map((id) => ref.room(id)?.code),
    proctors: (exam.proctorIds ?? []).map((id) => ref.teacher(id)?.name),
    start: slot?.start,
    end: slot?.end,
    size: sectionSize(exam.sectionId),
  };
}

router.get("/exams", requireRole(...ALL), (req, res) => {
  const user = req.user;
  let items = list("exams");
  if (user.role === "A1") {
    const student = studentOfUser(user);
    const sections = new Set([student?.sectionId, ...list("debtEnrollments").filter((d) => d.studentId === student?.id).map((d) => ref.group(d.groupId)?.sectionId)]);
    items = items.filter((e) => e.status === "publiee" && sections.has(e.sectionId));
  } else if (user.role === "A2") {
    items = items.filter((e) => e.status === "publiee" && (e.proctorIds ?? []).includes(user.teacherId));
  } else {
    items = items.filter((e) => visibleDepartmentIds(user).includes(e.departmentId));
    if (user.role === "A3") items = items.filter((e) => e.status === "publiee");
    if (req.query.departmentId) items = items.filter((e) => e.departmentId === req.query.departmentId);
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot);
  res.json({ period: examPeriod(), exams: items.map(enrichExam) });
});

router.post("/exams", requireRole("N1"), (req, res) => {
  const departmentId = ownDepartment(req, res, req.body?.departmentId);
  if (!departmentId) return;
  const { courseId, sectionId, date, slot, roomIds = [], proctorIds = [] } = req.body ?? {};
  const course = ref.course(courseId);
  const section = ref.section(sectionId);
  if (!course || course.departmentId !== departmentId || !section || section.specialtyId !== course.specialtyId) {
    return res.status(400).json({ error: "Matière ou section invalide pour votre département." });
  }
  const candidate = { departmentId, courseId, sectionId, date, slot: Number(slot), roomIds, proctorIds, status: "brouillon" };
  const conflicts = examConflicts(candidate);
  if (conflicts.length) {
    return res.status(409).json({ error: conflicts[0].message, rule: conflicts[0].rule, conflicts, proposals: examProposals(candidate) });
  }
  const saved = insert("exams", { ...candidate, createdAt: new Date().toISOString() });
  res.status(201).json(enrichExam(saved));
});

router.delete("/exams/:id", requireRole("N1"), (req, res) => {
  const exam = find("exams", (e) => e.id === req.params.id);
  if (!exam) return res.status(404).json({ error: "EMD introuvable." });
  if (!ownDepartment(req, res, exam.departmentId)) return;
  if (exam.status === "publiee" && !String(req.body?.motif ?? req.query.motif ?? "").trim()) {
    return res.status(400).json({ error: "Planning publié : un motif est obligatoire." });
  }
  remove("exams", exam.id);
  if (exam.status === "publiee") trace(req, { action: "EMD_DELETE", target: exam.id, before: exam, reason: req.body?.motif ?? req.query.motif });
  res.json({ ok: true });
});

router.post("/exams/publish", requireRole("N1"), (req, res) => {
  const departmentId = ownDepartment(req, res, req.body?.departmentId);
  if (!departmentId) return;
  const items = list("exams").filter((e) => e.departmentId === departmentId);
  if (items.length === 0) return res.status(409).json({ error: "Aucun EMD à publier." });
  const blocked = items.map((e) => ({ exam: e, conflicts: examConflicts(e) })).filter((x) => x.conflicts.length);
  if (blocked.length) return res.status(409).json({ error: `${blocked.length} EMD en conflit : publication impossible.`, conflicts: blocked.flatMap((b) => b.conflicts) });
  items.forEach((e) => update("exams", e.id, { status: "publiee", publishedAt: new Date().toISOString() }));
  trace(req, { action: "EMD_PUBLISH", target: departmentId, after: { exams: items.length }, detail: `Publication du planning des EMD (${items.length} examens).` });
  notify({
    kind: "emd_publie",
    title: "Planning des EMD publié",
    message: `Le planning des EMD (${items.length} examens) est publié.`,
    audience: {
      groupIds: [...new Set(items.flatMap((e) => groupIdsOf({ sectionId: e.sectionId })))],
      teacherIds: [...new Set(items.flatMap((e) => e.proctorIds ?? []))],
      deptRoles: [{ role: "A3", departmentId }],
    },
    link: { tab: "edt" },
  });
  res.json({ published: items.length });
});

export default router;
export { facultyOf };
