/* -------------------------------------------------------------------------- */
/*  Indicateurs M6 (TB-01 à TB-06), partagés avec les éditions (D-04).         */
/* -------------------------------------------------------------------------- */

import { list } from "../db.js";
import { coverage } from "./assign.js";
import {
  WEEK_DAYS,
  allocatedRoomIds,
  gridOf,
  groupIdsOf,
  ref,
  studentsBeyondThreshold,
  targetLabel,
  teacherLoad,
} from "./engine.js";
import { lateTeachers, permanentTeachers } from "./services.js";

const pct = (num, den) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);

/** D-04 / TB-04 : créneaux occupés / créneaux de la grille. */
export function roomOccupation(roomId, departmentId) {
  const grid = gridOf(departmentId);
  const total = WEEK_DAYS.length * grid.slots.length;
  const sessions = list("templateSessions").filter((s) => s.roomId === roomId && s.status !== "supprimee");
  const occupied = new Set(sessions.map((s) => `${s.day}|${s.slot}`)).size;
  return { roomId, roomCode: ref.room(roomId)?.code, occupied, total, rate: pct(occupied, total), sessions };
}

/** TB-01 : taux d'absentéisme par matière et par groupe (appels clôturés). */
export function absenteeism(departmentId) {
  const closed = list("datedSessions").filter((d) => d.departmentId === departmentId && d.rollCall?.closedAt && d.status !== "annulee");
  const absences = list("studentAbsences").filter((a) => a.departmentId === departmentId && a.status !== "annulee_correction");
  const studentGroup = new Map(list("students").map((s) => [s.id, s.groupId]));
  const groupSize = new Map();
  list("students").forEach((s) => groupSize.set(s.groupId, (groupSize.get(s.groupId) ?? 0) + 1));

  const byCourse = new Map();
  const byGroup = new Map();
  for (const session of closed) {
    const c = byCourse.get(session.courseId) ?? { courseId: session.courseId, courseName: ref.course(session.courseId)?.name, slots: 0, absences: 0, sessions: 0 };
    c.slots += Number(session.enrolledCount ?? 0);
    c.sessions += 1;
    byCourse.set(session.courseId, c);
    for (const g of groupIdsOf(session)) {
      const entry = byGroup.get(g) ?? { groupId: g, label: targetLabel({ groupId: g }), slots: 0, absences: 0 };
      entry.slots += groupSize.get(g) ?? 0;
      byGroup.set(g, entry);
    }
  }
  const closedIds = new Set(closed.map((d) => d.id));
  for (const a of absences) {
    if (!closedIds.has(a.datedSessionId)) continue;
    const c = byCourse.get(a.courseId);
    if (c) c.absences += 1;
    const g = byGroup.get(studentGroup.get(a.studentId));
    if (g) g.absences += 1;
  }
  const totalSlots = [...byCourse.values()].reduce((s, c) => s + c.slots, 0);
  const totalAbs = [...byCourse.values()].reduce((s, c) => s + c.absences, 0);
  return {
    rate: pct(totalAbs, totalSlots),
    rollCalls: closed.length,
    absences: totalAbs,
    byCourse: [...byCourse.values()].map((c) => ({ ...c, rate: pct(c.absences, c.slots), counted: ref.course(c.courseId)?.absencesComptees !== false })).sort((a, b) => b.rate - a.rate),
    byGroup: [...byGroup.values()].map((g) => ({ ...g, rate: pct(g.absences, g.slots) })).sort((a, b) => a.label.localeCompare(b.label)),
    beyond: studentsBeyondThreshold(departmentId),
  };
}

/** TB-02 : absences des enseignants par enseignant et par matière. */
export function teacherAbsenceStats(departmentId) {
  const items = list("teacherAbsences").filter((a) => a.departmentId === departmentId);
  const sessions = new Map(list("datedSessions").map((d) => [d.id, d]));
  const byTeacher = new Map();
  const byCourse = new Map();
  for (const a of items) {
    const s = sessions.get(a.datedSessionId);
    const t = byTeacher.get(a.teacherId) ?? { teacherId: a.teacherId, name: ref.teacher(a.teacherId)?.name, total: 0, confirmed: 0, presumed: 0, declared: 0, lifted: 0 };
    t.total += 1;
    if (a.status === "confirmee") t.confirmed += 1;
    if (a.status === "presumee") t.presumed += 1;
    if (a.status === "declaree") t.declared += 1;
    if (a.status === "levee") t.lifted += 1;
    byTeacher.set(a.teacherId, t);
    if (s) {
      const c = byCourse.get(s.courseId) ?? { courseId: s.courseId, courseName: ref.course(s.courseId)?.name, total: 0 };
      c.total += 1;
      byCourse.set(s.courseId, c);
    }
  }
  const toMakeUp = items
    .filter((a) => a.makeup?.status === "a_rattraper" || (a.status === "declaree" && !a.makeup))
    .map((a) => {
      const s = sessions.get(a.datedSessionId);
      return { id: a.id, teacherName: ref.teacher(a.teacherId)?.name, status: a.status, date: s?.date, start: s?.start, courseName: ref.course(s?.courseId)?.name, type: s?.type, target: s ? targetLabel(s) : "" };
    });
  return {
    total: items.length,
    open: items.filter((a) => ["presumee", "declaree"].includes(a.status)).length,
    byTeacher: [...byTeacher.values()].sort((a, b) => b.total - a.total),
    byCourse: [...byCourse.values()].sort((a, b) => b.total - a.total),
    toMakeUp,
  };
}

/** TB-03 : vœux et charges (mêmes chiffres que M0). */
export function workloadStats(departmentId) {
  const campaign = list("campaigns").find((c) => c.departmentId === departmentId && c.status !== "archivee") ?? null;
  if (!campaign) return { campaign: null };
  const permanents = permanentTeachers(departmentId);
  const late = lateTeachers(campaign);
  const units = coverage(campaign);
  const teachers = list("teachers").filter((t) => t.departmentIds.includes(departmentId)).map((t) => ({ id: t.id, name: t.name, grade: t.grade, type: t.type, ...teacherLoad(t.id, departmentId) }));
  return {
    campaign: { id: campaign.id, semester: campaign.semester, status: campaign.status, validatedAt: campaign.validatedAt, closeAt: campaign.closeAt },
    submission: { submitted: permanents.length - late.length, total: permanents.length, rate: pct(permanents.length - late.length, permanents.length), late: late.map((t) => t.name) },
    coverage: { units: units.length, covered: units.filter((u) => u.covered).length, rate: pct(units.filter((u) => u.covered).length, units.length), uncovered: units.filter((u) => !u.covered).map((u) => `${ref.course(u.courseId)?.name} ${u.type} — ${targetLabel(u.targetKind === "section" ? { sectionId: u.targetId } : { groupId: u.targetId })}`) },
    underload: teachers.filter((t) => t.status === "sous_charge").length,
    overload: teachers.filter((t) => t.status === "surcharge").length,
    teachers,
  };
}

export function roomStats(departmentId) {
  const rooms = allocatedRoomIds(departmentId).map((id) => roomOccupation(id, departmentId));
  const occupied = rooms.reduce((s, r) => s + r.occupied, 0);
  const total = rooms.reduce((s, r) => s + r.total, 0);
  return { rate: pct(occupied, total), rooms: rooms.map(({ sessions, ...r }) => r) };
}

export function departmentDashboard(departmentId) {
  const department = ref.department(departmentId);
  return {
    department,
    students: list("students").filter((s) => s.departmentId === departmentId).length,
    absenteeism: absenteeism(departmentId),
    teacherAbsences: teacherAbsenceStats(departmentId),
    workload: workloadStats(departmentId),
    rooms: roomStats(departmentId),
  };
}

export function facultyDashboard(facultyId) {
  const faculty = list("faculties").find((f) => f.id === facultyId);
  const departments = list("departments").filter((d) => d.facultyId === facultyId);
  const detailed = departments.filter((d) => list("students").some((s) => s.departmentId === d.id));
  return {
    faculty,
    departments: departments.map((d) => ({ id: d.id, name: d.name, short: d.short, detailed: detailed.includes(d) })),
    comparison: detailed.map((d) => departmentDashboard(d.id)),
  };
}

export function universityDashboard() {
  return list("faculties").map((faculty) => {
    const deps = list("departments").filter((d) => d.facultyId === faculty.id);
    const detailed = deps.filter((d) => list("students").some((s) => s.departmentId === d.id));
    const dashboards = detailed.map((d) => departmentDashboard(d.id));
    const rollCallSlots = dashboards.reduce((s, d) => s + d.absenteeism.byCourse.reduce((x, c) => x + c.slots, 0), 0);
    const absences = dashboards.reduce((s, d) => s + d.absenteeism.absences, 0);
    return {
      id: faculty.id,
      name: faculty.name,
      departments: deps.length,
      departmentsWithData: detailed.length,
      students: dashboards.reduce((s, d) => s + d.students, 0),
      absenteeismRate: pct(absences, rollCallSlots),
      absences,
      beyond: dashboards.reduce((s, d) => s + d.absenteeism.beyond.length, 0),
      teacherAbsences: dashboards.reduce((s, d) => s + d.teacherAbsences.total, 0),
      coverageUnits: dashboards.reduce((s, d) => s + (d.workload.coverage?.units ?? 0), 0),
      coveredUnits: dashboards.reduce((s, d) => s + (d.workload.coverage?.covered ?? 0), 0),
    };
  });
}
