import { find, insert, list, update } from "./db.js";
import { weekLabel, weekStart, weeklyTeacherReport } from "./analytics.js";
import { departmentOfPromo, userDepartments } from "./scope.js";
import { departmentKey, frTimestamp, sameDepartment } from "./helpers.js";
import { getDepartmentSettings } from "./settings.js";

/**
 * Rapports hebdomadaires — circuit hiérarchique strict :
 *   enseignant (A2) → chef de département (N1) → doyen (N2).
 *
 * Collection `weeklyReports`, deux sortes d'enregistrements :
 *  - kind "teacher_submission" : rapport d'UN enseignant pour UN département
 *    (un enseignant partagé envoie un rapport à chaque chef concerné) ;
 *  - kind "dean_forward" : rapport consolidé d'un département, transmis par
 *    son chef au doyen (lignes des enseignants qui ont envoyé leur rapport).
 */
export const TEACHER_KIND = "teacher_submission";
export const DEAN_KIND = "dean_forward";
export const STATUS_SUBMITTED = "submitted_to_n1";
export const STATUS_FORWARDED = "forwarded_to_n2";

const inDepartment = (promo, department) => sameDepartment(departmentOfPromo(promo), department);
const round1 = (value) => Math.round(value * 10) / 10;

export function departmentWeights(department) {
  const settings = getDepartmentSettings(department);
  return { pondTD: settings.pondTD, pondTP: settings.pondTP };
}

export const submissionId = (week, matricule, department) => `wr-t-${matricule}-${departmentKey(department)}-${week}`;
export const forwardId = (week, department) => `wr-dean-${departmentKey(department)}-${week}`;

/** Ligne hebdomadaire d'un enseignant, limitée aux séances d'un département. */
export function teacherWeekRow(week, teacher, department) {
  const report = weeklyTeacherReport({
    week,
    sessions: list("sessions").filter((item) => item.teacher === teacher.name && inDepartment(item.promo, department)),
    teachers: [teacher],
    teacherAbsences: list("teacherAbsences").filter((item) => !item.promo || inDepartment(item.promo, department)),
    makeups: list("makeups").filter((item) => !item.promo || inDepartment(item.promo, department)),
    weights: departmentWeights(department),
  });
  return { report, row: report.teachers[0] ?? null };
}

/** Départements où l'enseignant intervient (compte + séances planifiées). */
export function teacherDepartments(teacher) {
  const fromSessions = list("sessions")
    .filter((item) => item.teacher === teacher.name)
    .map((item) => departmentOfPromo(item.promo));
  const all = [...userDepartments(teacher), ...fromSessions];
  return all.filter((dep, index) => all.findIndex((other) => sameDepartment(other, dep)) === index);
}

export function totalsOf(rows) {
  const sum = (key, sub) => round1(rows.reduce((total, row) => total + (row[key]?.[sub] ?? 0), 0));
  return {
    teachers: rows.length,
    CM: sum("taught", "CM"),
    TD: sum("taught", "TD"),
    TP: sum("taught", "TP"),
    sessions: sum("taught", "sessions"),
    rawHours: sum("taught", "rawHours"),
    weightedHours: sum("taught", "weightedHours"),
    absences: sum("absences", "count"),
    absenceHours: sum("absences", "hours"),
    toMakeUp: rows.reduce((total, row) => total + (row.toMakeUp?.length ?? 0), 0),
  };
}

export function submissionsFor({ week, department = null, teacherMatricule = null }) {
  return list("weeklyReports").filter(
    (item) =>
      item.kind === TEACHER_KIND &&
      item.week === week &&
      (!department || sameDepartment(item.department, department)) &&
      (!teacherMatricule || item.teacherMatricule === teacherMatricule),
  );
}

export function forwardFor(week, department) {
  return find("weeklyReports", (item) => item.kind === DEAN_KIND && item.week === week && sameDepartment(item.department, department)) ?? null;
}

export function forwardsFor(week) {
  return list("weeklyReports").filter((item) => item.kind === DEAN_KIND && item.week === week);
}

/** A2 → N1 : enregistre (ou remplace) le rapport de l'enseignant pour un département. */
export function submitTeacherReport({ week, teacher, department, note = "" }) {
  const start = weekStart(week);
  const { report, row } = teacherWeekRow(start, teacher, department);
  if (!row) return { error: `Aucune séance ni absence cette semaine dans le ${department}.` };
  const id = submissionId(start, teacher.matricule, department);
  const existing = find("weeklyReports", (item) => item.id === id);
  const record = {
    kind: TEACHER_KIND,
    week: start,
    weekEnd: report.weekEnd,
    label: report.label,
    department,
    teacherMatricule: teacher.matricule,
    teacherName: teacher.name,
    row,
    taught: row.taught,
    absences: row.absences,
    modules: row.modules,
    toMakeUp: row.toMakeUp,
    weights: report.weights,
    note: String(note ?? "").trim().slice(0, 1000),
    status: STATUS_SUBMITTED,
    submittedAt: frTimestamp(),
    submittedAtIso: new Date().toISOString(),
  };
  const saved = existing ? update("weeklyReports", id, record) : insert("weeklyReports", { id, ...record });
  return { record: saved, created: !existing };
}

/** N1 → N2 : rapport consolidé des enseignants qui ont envoyé le leur. */
export function forwardDepartmentReport({ week, department, user, note = "" }) {
  const start = weekStart(week);
  const received = submissionsFor({ week: start, department });
  if (received.length === 0) return { error: "Aucun rapport d'enseignant reçu pour cette semaine : rien à transmettre au doyen." };
  const teachers = received.map((item) => item.row).sort((a, b) => a.teacherName.localeCompare(b.teacherName, "fr"));
  const id = forwardId(start, department);
  const existing = find("weeklyReports", (item) => item.id === id);
  const record = {
    kind: DEAN_KIND,
    week: start,
    weekEnd: received[0].weekEnd,
    label: weekLabel(start),
    department,
    teachers,
    totals: totalsOf(teachers),
    weights: departmentWeights(department),
    submissions: received.map((item) => ({ teacherMatricule: item.teacherMatricule, teacherName: item.teacherName, submittedAt: item.submittedAt, note: item.note })),
    forwardedBy: user.name,
    forwardedByMatricule: user.matricule,
    forwardedAt: frTimestamp(),
    forwardedAtIso: new Date().toISOString(),
    note: String(note ?? "").trim().slice(0, 1000),
    status: STATUS_FORWARDED,
  };
  const saved = existing ? update("weeklyReports", id, record) : insert("weeklyReports", { id, ...record });
  received.forEach((item) => update("weeklyReports", item.id, { status: STATUS_FORWARDED }));
  return { record: saved, created: !existing };
}
