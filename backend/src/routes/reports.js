import { departmentOfPromo, userDepartments } from "../scope.js";
import express from "express";
import { filter, find, insert, list, update } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import { createNotification, frTimestamp, sameDepartment } from "../helpers.js";
import {
  absenceStats,
  elapsedWeeks,
  hoursDistribution,
  roomOccupancy,
  teacherLoad,
  weekLabel,
  weekStart,
  weeklyTeacherReport,
  weightsFrom,
} from "../analytics.js";
import { getDepartmentSettings } from "../settings.js";

/**
 * Rapport hebdomadaire d'activité et d'absences des enseignants (→ N1) et
 * statistiques de département / faculté.
 */
const router = express.Router();

const metaValue = (key, fallback = null) => find("meta", (item) => item.key === key)?.value ?? fallback;

/** Enseignants dans le périmètre : A2 lui-même, N1 son département, N2/N3 tous. */
export function teachersInScope(user) {
  const teachers = filter("users", (item) => item.role === "A2");
  if (user?.role === "A2") return teachers.filter((item) => item.matricule === user.matricule);
  if (user?.role === "N1" && user.department) {
    return teachers.filter((item) => !item.department || userDepartments(item).some((dep) => sameDepartment(dep, user.department)));
  }
  return teachers;
}

function sessionsFor(teachers, { includeUnknown = false } = {}) {
  const names = new Set(teachers.map((item) => item.name));
  return list("sessions").filter((item) => names.has(item.teacher) || (includeUnknown && !item.teacher));
}

/** Rapport calculé en direct pour la semaine et le périmètre de l'utilisateur. */
export function computeWeeklyReport(week, user) {
  const teachers = teachersInScope(user);
  // N1 : seulement les séances de son département (un enseignant peut intervenir dans deux).
  const sessions = sessionsFor(teachers).filter(
    (item) => user?.role !== "N1" || sameDepartment(departmentOfPromo(item.promo), user.department),
  );
  const deptSettings =
    user?.role === "N1" && user.department
      ? getDepartmentSettings(user.department)
      : null;
  const weights = deptSettings
    ? { pondTD: deptSettings.pondTD, pondTP: deptSettings.pondTP }
    : weightsFrom(list("meta"));
  return weeklyTeacherReport({
    week,
    sessions,
    teachers,
    teacherAbsences: list("teacherAbsences"),
    makeups: list("makeups"),
    weights,
  });
}

export function computeTeacherLoad(user, { teacher = null, weeks = null } = {}) {
  const teachers = teachersInScope(user);
  const deptSettings =
    user?.role === "N1" && user.department
      ? getDepartmentSettings(user.department)
      : null;
  const weights = deptSettings
    ? { pondTD: deptSettings.pondTD, pondTP: deptSettings.pondTP }
    : weightsFrom(list("meta"));
  return teacherLoad({
    sessions: sessionsFor(teachers),
    teachers,
    teacherAbsences: list("teacherAbsences"),
    makeups: list("makeups"),
    weights,
    weeks: Number(weeks) > 0 ? Number(weeks) : Number(metaValue("semesterWeeks", 14)),
    teacher,
  });
}

function restrictRows(report, user) {
  if (user.role !== "A2") return report;
  return {
    ...report,
    teachers: report.teachers.filter((row) => row.teacherMatricule === user.matricule),
  };
}

function storedWeeks() {
  return list("weeklyReports")
    .map((item) => ({ week: item.week, label: item.label, sentAt: item.sentAt, generatedBy: item.generatedBy }))
    .sort((a, b) => b.week.localeCompare(a.week));
}

router.get("/reports/weekly", requireAuth, requireRole("N1", "N2", "N3", "A2"), (req, res) => {
  const week = weekStart(req.query.week ? String(req.query.week) : new Date());
  const live = restrictRows(computeWeeklyReport(week, req.user), req.user);
  const snapshot = find("weeklyReports", (item) => item.week === week);
  const current = weekStart(new Date());
  const weeks = [
    ...new Map(
      [
        { week: current, label: weekLabel(current) },
        ...storedWeeks(),
        { week, label: weekLabel(week) },
      ].map((item) => [item.week, { ...item, label: weekLabel(item.week), sent: Boolean(find("weeklyReports", (r) => r.week === item.week)) }]),
    ).values(),
  ].sort((a, b) => b.week.localeCompare(a.week));
  res.json({
    ...live,
    sent: Boolean(snapshot),
    sentAt: snapshot?.sentAt ?? null,
    generatedBy: snapshot?.generatedBy ?? null,
    weeks,
  });
});

/**
 * Génère et enregistre le rapport d'une semaine, puis notifie N1.
 * `auto` : planificateur (aucun doublon pour une même semaine).
 */
export function sendWeeklyReport({ week, req = null, auto = false }) {
  const start = weekStart(week);
  const existing = find("weeklyReports", (item) => item.week === start);
  if (auto && existing) return { report: existing, created: false, skipped: true };
  const n1 = find("users", (item) => item.role === "N1");
  const report = computeWeeklyReport(start, req?.user ?? n1 ?? { role: "N1" });
  const record = {
    week: start,
    weekEnd: report.weekEnd,
    label: report.label,
    department: (req?.user ?? n1)?.department ?? null,
    teachers: report.teachers,
    totals: report.totals,
    weights: report.weights,
    generatedBy: auto ? "auto" : req?.user?.name ?? "N1",
    sentAt: frTimestamp(),
    sentAtIso: new Date().toISOString(),
  };
  const saved = existing ? update("weeklyReports", existing.id, record) : insert("weeklyReports", { id: `wr-${start}`, ...record });
  createNotification({
    targetRoles: ["N1"],
    targetTab: "pilotage",
    targetId: start,
    title: "Rapport hebdomadaire disponible",
    message: `${report.label} : ${report.totals.sessions} séances (${report.totals.CM} CM · ${report.totals.TD} TD · ${report.totals.TP} TP, ${report.totals.rawHours} h), ${report.totals.absences} absence(s) enseignant, ${report.totals.toMakeUp} séance(s) à rattraper.`,
  });
  recordAudit({
    req,
    action: "WEEKLY_REPORT_SENT",
    target: saved.id,
    detail: `${report.label} — ${report.teachers.length} enseignant(s)${auto ? " (envoi automatique)" : ""}${existing ? " (régénéré)" : ""}.`,
    meta: { week: start, auto, totals: report.totals },
  });
  return { report: saved, created: !existing, skipped: false };
}

router.post("/reports/weekly/send", requireAuth, requireRole("N1"), (req, res) => {
  const week = req.body?.week ? String(req.body.week) : new Date();
  const result = sendWeeklyReport({ week, req });
  res.status(result.created ? 201 : 200).json(result.report);
});

/** Fin de semaine (jeudi ≥ 17:30, vendredi ou samedi) : envoi automatique unique. */
export function maybeSendScheduledReport(now = new Date()) {
  const day = now.getDay(); // 4 = jeudi
  const minutes = now.getHours() * 60 + now.getMinutes();
  const endOfWeek = (day === 4 && minutes >= 17 * 60 + 30) || day === 5 || day === 6;
  if (!endOfWeek) return null;
  return sendWeeklyReport({ week: now, auto: true });
}

/* -------------------------------------------------------------------------- */
/*  Statistiques (N1 département, N2 / N3 faculté et comparaison)             */
/* -------------------------------------------------------------------------- */

/** Indicateurs d'un département (null = tous) : séances, absences et salles de SES spécialités. */
function departmentStats(department, weeks) {
  const inScope = (promo) => !department || sameDepartment(departmentOfPromo(promo), department);
  const sessions = list("sessions").filter((item) => inScope(item.promo));
  const absences = list("absences").filter((item) => inScope(item.promo));
  const teacherAbsences = list("teacherAbsences").filter((item) => inScope(item.promo));
  const deptSettings = department ? getDepartmentSettings(department) : getDepartmentSettings();
  const weights = { pondTD: deptSettings.pondTD, pondTP: deptSettings.pondTP };
  return {
    absence: absenceStats({
      absences,
      modules: list("modules"),
      students: filter("users", (item) => item.role === "A1" && inScope(item.promo)),
      sessions,
      threshold: deptSettings.absenceThreshold,
      countCmAbsences: deptSettings.countCmAbsences,
      teacherAbsences,
      weights,
      weeks,
    }),
    hours: hoursDistribution(sessions, list("modules"), weights),
    rooms: roomOccupancy(list("rooms"), list("sessions")),
  };
}

export function computeStatsOverview(user, { weeks = null } = {}) {
  const periodWeeks = Number(weeks) > 0 ? Number(weeks) : elapsedWeeks(metaValue("semesterStart", "2026-09-20"));
  const stats = departmentStats(user.role === "N1" ? user.department : null, periodWeeks);
  const scope =
    user.role === "N1"
      ? { level: "department", label: user.department ?? "Département" }
      : { level: user.role === "N2" ? "faculty" : "university", label: user.role === "N2" ? "Faculté des Sciences" : "Université" };
  const result = { scope, weeks: periodWeeks, generatedAt: new Date().toISOString(), ...stats };
  if (user.role !== "N1") {
    const allTeachers = filter("users", (item) => item.role === "A2");
    result.departments = list("departments").map((department) => {
      const members = allTeachers.filter((item) => userDepartments(item).some((dep) => sameDepartment(dep, department.name)));
      const dept = departmentStats(department.name, periodWeeks);
      const usedRooms = new Set(
        list("sessions")
          .filter((item) => sameDepartment(departmentOfPromo(item.promo), department.name))
          .map((item) => `${item.room}::${item.day}::${item.slot}`),
      ).size;
      const available = dept.rooms.global.availableSlots;
      return {
        name: department.name,
        code: department.code,
        teachers: members.length,
        absenceRate: dept.absence.global.rate,
        unjustified: dept.absence.global.unjustified,
        teacherAbsenceRate: dept.absence.teachers.rate,
        rawHours: dept.hours.totals.rawHours,
        weightedHours: dept.hours.totals.weightedHours,
        cmPct: dept.hours.totals.CM.pct,
        tdPct: dept.hours.totals.TD.pct,
        tpPct: dept.hours.totals.TP.pct,
        roomShare: available ? Math.round((usedRooms / available) * 1000) / 10 : 0,
      };
    });
  }
  return result;
}

router.get("/stats/overview", requireAuth, requireRole("N1", "N2", "N3"), (req, res) => {
  res.json(computeStatsOverview(req.user, { weeks: req.query.weeks }));
});

export default router;
