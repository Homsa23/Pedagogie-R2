import express from "express";
import { find, insert, list, remove, replaceCollection, update } from "../../db.js";
import { requireAuth, requireRole } from "../../auth.js";
import {
  allocatedRoomIds,
  calendar,
  clockOffsetMs,
  normalizeGrid,
  now,
  r13Status,
  ref,
  semesterKey,
  settingsOf,
  validateGrid,
} from "../engine.js";
import { SUGGESTED_ALLOCATION } from "../kit.js";
import {
  canSeeDepartment,
  evaluateDepartmentAlerts,
  facultyOf,
  headOf,
  notify,
  ownDepartment,
  runScheduledTasks,
  studentOfUser,
  trace,
  visibleDepartmentIds,
} from "../services.js";

export const R2_ROLES = ["A1", "A2", "A3", "N1", "N2", "N3"];
const router = express.Router();
router.use(requireAuth, requireRole(...R2_ROLES));

/* ------------------------------ Contexte ----------------------------------- */

router.get("/context", (req, res) => {
  const user = req.user;
  const departmentIds = visibleDepartmentIds(user);
  const student = studentOfUser(user);
  const teacher = user.teacherId ? ref.teacher(user.teacherId) : null;
  const specialties = list("specialties").filter((s) => departmentIds.includes(s.departmentId));
  const sections = list("sections").filter((s) => departmentIds.includes(s.departmentId));
  const groups = list("studyGroups").filter((g) => departmentIds.includes(g.departmentId));
  const courses = list("courses").filter((c) => departmentIds.includes(c.departmentId));
  const teachers = list("teachers").filter((t) => t.departmentIds.some((d) => departmentIds.includes(d)));
  const rooms =
    user.role === "N1"
      ? allocatedRoomIds(user.departmentId).map((id) => ref.room(id)).filter(Boolean)
      : list("classrooms").filter((r) => user.role === "N3" || r.facultyId === (user.facultyId ?? facultyOf(user.departmentId)));
  const groupSizes = Object.fromEntries(
    groups.map((g) => [g.id, list("students").filter((s) => s.groupId === g.id).length]),
  );
  res.json({
    user: { matricule: user.matricule, role: user.role, name: user.name, departmentId: user.departmentId ?? null, facultyId: user.facultyId ?? null },
    now: now().toISOString(),
    clockOffsetMs: clockOffsetMs(),
    semester: semesterKey(),
    calendar: calendar(),
    faculties: list("faculties"),
    departments: list("departments").filter((d) => user.role === "N3" || departmentIds.includes(d.id) || d.facultyId === user.facultyId),
    visibleDepartmentIds: departmentIds,
    specialties,
    sections,
    groups,
    groupSizes,
    courses,
    teachers: teachers.map((t) => ({ id: t.id, name: t.name, grade: t.grade, type: t.type, departmentIds: t.departmentIds })),
    rooms: rooms.map((r) => ({ ...r, r13: r13Status(r) })),
    student: student
      ? {
          ...student,
          debts: list("debtEnrollments").filter((d) => d.studentId === student.id),
        }
      : null,
    teacher,
    settings: departmentIds.map((d) => settingsOf(d)).filter(Boolean),
  });
});

/* ------------------------------ Horloge de démo ---------------------------- */

router.get("/clock", (_req, res) => {
  res.json({ now: now().toISOString(), offsetMs: clockOffsetMs() });
});

/** « Avancer l'horloge » (autorisé par le CDC pour la démo de RG-14). */
router.post("/clock", requireRole("N1", "A2"), (req, res) => {
  const { advanceMinutes, setTo, reset } = req.body ?? {};
  let offset = clockOffsetMs();
  if (reset) offset = 0;
  else if (setTo) {
    const target = new Date(setTo);
    if (Number.isNaN(target.getTime())) return res.status(400).json({ error: "Date invalide." });
    offset = target.getTime() - Date.now();
  } else if (Number.isFinite(Number(advanceMinutes))) {
    offset += Number(advanceMinutes) * 60000;
  } else {
    return res.status(400).json({ error: "Préciser advanceMinutes, setTo ou reset." });
  }
  const entry = find("meta", (m) => m.key === "r2ClockOffsetMs");
  if (entry) update("meta", entry.id, { value: offset });
  else insert("meta", { key: "r2ClockOffsetMs", value: offset });
  const tasks = runScheduledTasks();
  res.json({ now: now().toISOString(), offsetMs: offset, tasks });
});

/* ------------------------------ Calendrier C-01 ---------------------------- */

router.get("/calendar", (_req, res) => res.json(calendar()));

function validCalendar(body) {
  const errors = [];
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ""));
  (body.semesters ?? []).forEach((s) => {
    if (!isDate(s.start) || !isDate(s.end) || s.end < s.start) errors.push(`Semestre ${s.key} : dates invalides.`);
  });
  (body.holidays ?? []).forEach((h) => {
    if (!isDate(h.date) || !String(h.label ?? "").trim()) errors.push("Jour férié : date et intitulé requis.");
  });
  (body.vacations ?? []).forEach((v) => {
    if (!isDate(v.start) || !isDate(v.end) || v.end < v.start) errors.push(`Vacances « ${v.label} » : dates invalides.`);
  });
  if (body.ramadan && (!isDate(body.ramadan.start) || !isDate(body.ramadan.end) || body.ramadan.end < body.ramadan.start)) {
    errors.push("Période du Ramadan : dates invalides.");
  }
  (body.emdPeriods ?? []).forEach((p) => {
    if (!isDate(p.start) || !isDate(p.end) || p.end < p.start) errors.push("Période d'EMD : dates invalides.");
  });
  return errors;
}

/** RG-19 : saisi par le rectorat, hérité par toutes les facultés et départements. */
router.put("/calendar", requireRole("N3"), (req, res) => {
  const current = calendar();
  const next = {
    ...current,
    year: req.body?.year ?? current.year,
    semesters: req.body?.semesters ?? current.semesters,
    holidays: req.body?.holidays ?? current.holidays,
    vacations: req.body?.vacations ?? current.vacations,
    ramadan: req.body?.ramadan ?? current.ramadan,
    emdPeriods: req.body?.emdPeriods ?? current.emdPeriods,
    updatedBy: req.user.matricule,
    updatedAt: new Date().toISOString(),
  };
  const errors = validCalendar(next);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  update("calendar", current.id, next);
  trace(req, { action: "CALENDAR_UPDATE", target: "calendar-current", before: current, after: next, reason: req.body?.reason ?? null, detail: "Mise à jour du calendrier universitaire (C-01)." });
  notify({
    kind: "calendrier",
    title: "Calendrier universitaire mis à jour",
    message: `Le rectorat a mis à jour le calendrier ${next.year} (semestres, jours fériés, vacances, Ramadan).`,
    audience: { deptRoles: list("departments").filter((d) => d.detailed).map((d) => headOf(d.id)) },
  });
  res.json(next);
});

/* ------------------------------ Salles C-02 -------------------------------- */

router.get("/rooms", (req, res) => {
  const semester = req.query.semester ?? semesterKey();
  const user = req.user;
  const facultyId = user.role === "N3" ? req.query.facultyId ?? "fac-1" : user.facultyId ?? facultyOf(user.departmentId);
  let rooms = list("classrooms").filter((r) => r.facultyId === facultyId);
  if (user.role === "N1") {
    const allowed = new Set(allocatedRoomIds(user.departmentId, semester));
    rooms = rooms.filter((r) => allowed.has(r.id));
  } else if (["A1", "A2"].includes(user.role)) {
    return res.status(403).json({ error: "Attribution des salles : accès réservé à N1, N2, N3 et A3." });
  }
  const allocations = list("roomAllocations").filter((a) => a.semester === semester);
  res.json(
    rooms.map((room) => ({
      ...room,
      r13: r13Status(room),
      departments: allocations
        .filter((a) => a.roomId === room.id && (user.role !== "N1" || a.departmentId === user.departmentId))
        .map((a) => a.departmentId),
    })),
  );
});

function setAllocation(req, departmentId, roomIds, semester) {
  const before = allocatedRoomIds(departmentId, semester);
  const others = list("roomAllocations").filter((a) => !(a.departmentId === departmentId && a.semester === semester));
  const created = roomIds.map((roomId) => ({
    id: `ra-${departmentId}-${roomId}-${semester}`,
    roomId,
    departmentId,
    semester,
    allocatedBy: req.user.matricule,
    allocatedAt: new Date().toISOString(),
  }));
  replaceCollection("roomAllocations", [...others, ...created]);
  trace(req, {
    action: "ROOM_ALLOCATION",
    target: departmentId,
    before,
    after: roomIds,
    reason: req.body?.reason ?? null,
    detail: `Attribution des salles ${semester} : ${roomIds.map((id) => ref.room(id)?.code).join(", ") || "aucune"}.`,
  });
  return created;
}

/** RG-05 : la faculté (N2) attribue les salles et amphis à ses départements. */
router.put("/rooms/allocations", requireRole("N2"), (req, res) => {
  const { departmentId, roomIds, semester = semesterKey() } = req.body ?? {};
  const department = ref.department(departmentId);
  if (!department || department.facultyId !== req.user.facultyId) {
    return res.status(403).json({ error: "Ce département n'appartient pas à votre faculté." });
  }
  if (!Array.isArray(roomIds)) return res.status(400).json({ error: "roomIds doit être une liste." });
  const invalid = roomIds.find((id) => ref.room(id)?.facultyId !== req.user.facultyId);
  if (invalid) return res.status(400).json({ error: `Salle inconnue ou hors faculté : ${invalid}.` });
  const created = setAllocation(req, departmentId, [...new Set(roomIds)], semester);
  notify({
    kind: "attribution_salles",
    title: "Salles attribuées au département",
    message: `${created.length} salle(s) attribuée(s) pour le ${semester} : ${created.map((a) => ref.room(a.roomId)?.code).join(", ")}.`,
    audience: { deptRoles: [headOf(departmentId)] },
  });
  res.json({ departmentId, semester, roomIds: created.map((a) => a.roomId) });
});

router.post("/rooms/allocations/suggested", requireRole("N2"), (req, res) => {
  const semester = req.body?.semester ?? semesterKey();
  const result = {};
  for (const [departmentId, roomIds] of Object.entries(SUGGESTED_ALLOCATION)) {
    if (ref.department(departmentId)?.facultyId !== req.user.facultyId) continue;
    result[departmentId] = setAllocation(req, departmentId, roomIds, semester).map((a) => a.roomId);
    notify({
      kind: "attribution_salles",
      title: "Salles attribuées au département",
      message: `${roomIds.length} salle(s) attribuée(s) pour le ${semester}.`,
      audience: { deptRoles: [headOf(departmentId)] },
    });
  }
  res.json(result);
});

/** E-06 : vérification de disponibilité auprès du mock R13. */
router.get("/r13/availability", (req, res) => {
  const room = ref.room(req.query.roomId);
  if (!room) return res.status(404).json({ error: "Salle introuvable." });
  res.json({ room: room.code, ...r13Status(room) });
});

/* ------------------------------ Paramètres P-00 / E-00 --------------------- */

router.get("/settings", (req, res) => {
  const departmentId = req.query.departmentId ?? req.user.departmentId;
  if (!["N1", "N2", "N3"].includes(req.user.role) || !canSeeDepartment(req.user, departmentId)) {
    return res.status(403).json({ error: "Paramétrage du département : accès refusé." });
  }
  const settings = settingsOf(departmentId);
  if (!settings) return res.status(404).json({ error: "Aucun paramétrage pour ce département." });
  res.json(settings);
});

const NUMERIC_FIELDS = {
  absenceThreshold: [1, 50],
  justificationDays: [1, 15],
  callWindowMinutes: [5, 60],
  teacherAbsenceDelayMinutes: [5, 60],
};

router.put("/settings", requireRole("N1"), (req, res) => {
  const departmentId = ownDepartment(req, res, req.body?.departmentId);
  if (!departmentId) return;
  const before = settingsOf(departmentId);
  const patch = {};
  const body = req.body ?? {};
  for (const [field, [min, max]] of Object.entries(NUMERIC_FIELDS)) {
    if (body[field] === undefined) continue;
    const value = Number(body[field]);
    if (!Number.isInteger(value) || value < min || value > max) {
      return res.status(400).json({ error: `${field} doit être un entier entre ${min} et ${max}.` });
    }
    patch[field] = value;
  }
  for (const field of ["weightTD", "weightTP"]) {
    if (body[field] === undefined) continue;
    if (body[field] === null || body[field] === "") patch[field] = null;
    else {
      const value = Number(body[field]);
      if (!(value > 0 && value <= 5)) return res.status(400).json({ error: `${field} doit être compris entre 0 et 5.` });
      patch[field] = value;
    }
  }
  if (body.countCM !== undefined) patch.countCM = Boolean(body.countCM);
  if (body.countedCourses !== undefined) {
    const allowed = new Set(list("courses").filter((c) => c.departmentId === departmentId).map((c) => c.id));
    const next = { ...before.countedCourses };
    for (const [courseId, counted] of Object.entries(body.countedCourses)) {
      if (!allowed.has(courseId)) return res.status(400).json({ error: `Matière hors département : ${courseId}.` });
      next[courseId] = Boolean(counted);
    }
    patch.countedCourses = next;
  }
  if (body.referenceLoads !== undefined) {
    const next = {};
    for (const [grade, hours] of Object.entries(body.referenceLoads ?? {})) {
      if (hours === "" || hours === null) continue;
      const value = Number(hours);
      if (!(value >= 0 && value <= 40)) return res.status(400).json({ error: `Charge de référence invalide pour ${grade}.` });
      next[grade] = value;
    }
    patch.referenceLoads = next;
  }
  const updated = update("deptSettings", before.id, patch);
  trace(req, { action: "DEPT_SETTINGS", target: departmentId, before, after: updated, reason: body.reason ?? null, detail: `Paramètres modifiés : ${Object.keys(patch).join(", ")}.` });
  // P-00 : les compteurs se recalculent à la lecture ; préavis et alertes sont réévalués.
  const alerts = evaluateDepartmentAlerts(departmentId);
  res.json({ settings: updated, alertsEmitted: alerts.length });
});

router.put("/settings/grid/:kind", requireRole("N1"), (req, res) => {
  const departmentId = ownDepartment(req, res, req.body?.departmentId);
  if (!departmentId) return;
  const kind = req.params.kind;
  if (!["normale", "ramadan"].includes(kind)) return res.status(404).json({ error: "Grille inconnue." });
  const grid = { slots: req.body?.slots ?? [], pause: req.body?.pause ?? null };
  const errors = validateGrid(grid);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  const before = settingsOf(departmentId);
  const normalized = normalizeGrid(grid);
  const field = kind === "ramadan" ? "gridRamadan" : "gridNormal";
  if (kind === "normale" && normalized.slots.length < before.gridNormal.slots.length) {
    const maxSlot = normalized.slots.length;
    const used = list("templateSessions").some((s) => s.departmentId === departmentId && Number(s.slot) > maxSlot);
    if (used) return res.status(409).json({ error: "Des séances occupent des créneaux supprimés : déplacez-les d'abord." });
  }
  const updated = update("deptSettings", before.id, { [field]: normalized });
  trace(req, { action: "DEPT_GRID", target: `${departmentId}:${kind}`, before: before[field], after: normalized, reason: req.body?.reason ?? null, detail: `Grille ${kind} enregistrée (${normalized.slots.length} créneaux).` });
  res.json(updated);
});

export default router;
export { remove };
