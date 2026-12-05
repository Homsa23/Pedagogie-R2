import { departmentOfPromo, userDepartments } from "../scope.js";
import express from "express";
import { filter, find, insert, list, update } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import { createNotification, frTimestamp, sameDepartment } from "../helpers.js";
import {
  absenceStats,
  elapsedWeeks,
  facultyCoverage,
  hoursDistribution,
  roomOccupancy,
  teacherLoad,
  weekLabel,
  weekStart,
  weeklyTeacherReport,
  weightsFrom,
} from "../analytics.js";
import { getDepartmentSettings } from "../settings.js";
import {
  DEAN_KIND,
  TEACHER_KIND,
  forwardDepartmentReport,
  forwardFor,
  forwardsFor,
  submissionsFor,
  submitTeacherReport,
  teacherDepartments,
  teacherWeekRow,
  totalsOf,
} from "../weeklyFlow.js";

/**
 * Rapport hebdomadaire d'activité et d'absences des enseignants (A2 → N1 → N2) et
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

/** Semaines proposées : semaine courante + semaines ayant reçu des rapports (selon le profil). */
function weekOptions(user, week) {
  const relevant = list("weeklyReports").filter((item) => {
    if (!item.kind) return false;
    if (user.role === "A2") return item.kind === TEACHER_KIND && item.teacherMatricule === user.matricule;
    if (user.role === "N1") return sameDepartment(item.department, user.department);
    return item.kind === DEAN_KIND;
  });
  const current = weekStart(new Date());
  const weeks = [...new Set([current, week, ...relevant.map((item) => item.week)])].sort((a, b) => b.localeCompare(a));
  return weeks.map((value) => {
    const forwarded = user.role === "N1" ? Boolean(forwardFor(value, user.department)) : forwardsFor(value).length > 0;
    const received = user.role === "N1" ? submissionsFor({ week: value, department: user.department }).length : 0;
    const submitted = user.role === "A2" ? submissionsFor({ week: value, teacherMatricule: user.matricule }).length > 0 : false;
    return { week: value, label: weekLabel(value), forwarded, received, submitted };
  });
}

/** Semaine par défaut : N1 → dernière semaine reçue non transmise ; N2/N3 → dernière transmise. */
function defaultWeek(user) {
  const current = weekStart(new Date());
  const records = list("weeklyReports").filter((item) => item.kind);
  if (user.role === "N1") {
    const pending = records
      .filter((item) => item.kind === TEACHER_KIND && sameDepartment(item.department, user.department) && !forwardFor(item.week, user.department))
      .map((item) => item.week)
      .sort((a, b) => b.localeCompare(a))[0];
    return pending ?? current;
  }
  if (user.role === "N2" || user.role === "N3") {
    return records.filter((item) => item.kind === DEAN_KIND).map((item) => item.week).sort((a, b) => b.localeCompare(a))[0] ?? current;
  }
  return current;
}

const headOf = (department) => find("users", (item) => item.role === "N1" && sameDepartment(item.department, department));
const submissionInfo = (item) => ({ status: item.status, submittedAt: item.submittedAt, note: item.note });

router.get("/reports/weekly", requireAuth, requireRole("N1", "N2", "N3", "A2"), (req, res) => {
  const week = req.query.week ? weekStart(String(req.query.week)) : defaultWeek(req.user);
  const weeks = weekOptions(req.user, week);

  // A2 : sa propre semaine + ses envois au(x) chef(s) de département.
  if (req.user.role === "A2") {
    const live = restrictRows(computeWeeklyReport(week, req.user), req.user);
    const submissions = submissionsFor({ week, teacherMatricule: req.user.matricule }).map((item) => ({
      department: item.department,
      ...submissionInfo(item),
    }));
    const departments = teacherDepartments(req.user).filter((dep) => teacherWeekRow(week, req.user, dep).row);
    return res.json({
      ...live,
      submitted: submissions.length > 0,
      submittedAt: submissions.map((item) => item.submittedAt).sort().at(-1) ?? null,
      submissions,
      departments,
      weeks,
    });
  }

  // N1 : enseignants de SON département ; reçu / en attente ; transmis au doyen ou non.
  if (req.user.role === "N1") {
    const live = computeWeeklyReport(week, req.user);
    const received = submissionsFor({ week, department: req.user.department });
    const byTeacher = new Map(received.map((item) => [item.teacherMatricule, item]));
    const rows = live.teachers.map((row) => {
      const submission = byTeacher.get(row.teacherMatricule);
      // Rapport reçu : on affiche ce que l'enseignant a envoyé.
      return submission ? { ...submission.row, submission: submissionInfo(submission) } : { ...row, submission: null };
    });
    // Rapports reçus d'enseignants absents du calcul en direct (EDT modifié depuis).
    received
      .filter((item) => !rows.some((row) => row.teacherMatricule === item.teacherMatricule))
      .forEach((item) => rows.push({ ...item.row, submission: submissionInfo(item) }));
    rows.sort((a, b) => a.teacherName.localeCompare(b.teacherName, "fr"));
    const forward = forwardFor(week, req.user.department);
    return res.json({
      ...live,
      department: req.user.department,
      teachers: rows,
      totals: totalsOf(rows),
      received: received.length,
      pending: rows.filter((row) => !row.submission).length,
      forwardedToDean: Boolean(forward),
      forwardedAt: forward?.forwardedAt ?? null,
      forwardedBy: forward?.forwardedBy ?? null,
      forwardNote: forward?.note ?? "",
      weeks,
    });
  }

  // N2 / N3 : uniquement les rapports transmis par les chefs de département (lecture seule).
  const forwards = forwardsFor(week);
  const departmentReports = list("departments").map((dep) => {
    const forward = forwards.find((item) => sameDepartment(item.department, dep.name));
    return {
      department: dep.name,
      head: headOf(dep.name)?.name ?? dep.head ?? null,
      forwarded: Boolean(forward),
      forwardedAt: forward?.forwardedAt ?? null,
      forwardedBy: forward?.forwardedBy ?? null,
      note: forward?.note ?? "",
      teachers: forward?.teachers ?? [],
      totals: forward?.totals ?? totalsOf([]),
      submissions: forward?.submissions ?? [],
    };
  });
  const teachers = departmentReports.flatMap((dep) => dep.teachers.map((row) => ({ ...row, department: dep.department })));
  return res.json({
    week,
    weekEnd: forwards[0]?.weekEnd ?? null,
    label: weekLabel(week),
    weights: forwards[0]?.weights ?? weightsFrom(list("meta")),
    teachers,
    totals: totalsOf(teachers),
    departmentReports,
    forwardedToDean: forwards.length > 0,
    weeks,
  });
});

/** A2 → N1 : l'enseignant envoie son rapport de la semaine au(x) chef(s) de département. */
router.post("/reports/weekly/submit", requireAuth, requireRole("A2"), (req, res) => {
  const week = weekStart(req.body?.week ? String(req.body.week) : new Date());
  const all = teacherDepartments(req.user);
  let targets;
  if (req.body?.department) {
    const wanted = all.find((dep) => sameDepartment(dep, String(req.body.department)));
    if (!wanted) return res.status(403).json({ error: "Vous n'intervenez pas dans ce département." });
    targets = [wanted];
  } else {
    targets = all.filter((dep) => teacherWeekRow(week, req.user, dep).row);
  }
  if (targets.length === 0) {
    return res.status(409).json({ error: "Aucune séance ni absence cette semaine : rien à envoyer." });
  }
  const results = [];
  for (const department of targets) {
    const result = submitTeacherReport({ week, teacher: req.user, department, note: req.body?.note });
    if (result.error) return res.status(409).json({ error: result.error });
    results.push(result);
    const { record } = result;
    createNotification({
      targetRoles: ["N1"],
      targetDepartment: department,
      targetTab: "pilotage",
      targetId: week,
      title: "Rapport hebdomadaire reçu",
      message: `${req.user.name} a envoyé son rapport (${record.label}) : ${record.taught.sessions} séance(s) (${record.taught.CM} CM · ${record.taught.TD} TD · ${record.taught.TP} TP), ${record.absences.count} absence(s), ${record.toMakeUp.length} séance(s) à rattraper.`,
    });
    recordAudit({
      req,
      action: "WEEKLY_REPORT_SUBMIT",
      target: record.id,
      detail: `${record.label} — ${department}${result.created ? "" : " (renvoi)"}.`,
      meta: { week, department, totals: { CM: record.taught.CM, TD: record.taught.TD, TP: record.taught.TP, absences: record.absences.count } },
    });
  }
  const created = results.some((item) => item.created);
  res.status(created ? 201 : 200).json({ week, submissions: results.map((item) => item.record) });
});

/** N1 → N2 : le chef de département transmet au doyen les rapports reçus de ses enseignants. */
router.post("/reports/weekly/forward", requireAuth, requireRole("N1"), (req, res) => {
  const week = weekStart(req.body?.week ? String(req.body.week) : new Date());
  if (req.body?.department && !sameDepartment(String(req.body.department), req.user.department)) {
    return res.status(403).json({ error: "Accès refusé : ce rapport relève d'un autre département." });
  }
  const result = forwardDepartmentReport({ week, department: req.user.department, user: req.user, note: req.body?.note });
  if (result.error) return res.status(409).json({ error: result.error });
  const { record } = result;
  createNotification({
    targetRoles: ["N2"],
    targetTab: "pilotage",
    targetId: week,
    title: `Rapport hebdomadaire transmis — ${req.user.department}`,
    message: `${req.user.name} a transmis le rapport ${record.label} : ${record.totals.teachers} enseignant(s), ${record.totals.sessions} séance(s) (${record.totals.CM} CM · ${record.totals.TD} TD · ${record.totals.TP} TP), ${record.totals.absences} absence(s), ${record.totals.toMakeUp} à rattraper.`,
  });
  recordAudit({
    req,
    action: "WEEKLY_REPORT_FORWARD_DEAN",
    target: record.id,
    detail: `${record.label} — ${record.totals.teachers} rapport(s) d'enseignant transmis au doyen${result.created ? "" : " (renvoi)"}.`,
    meta: { week, department: req.user.department, totals: record.totals },
  });
  res.status(result.created ? 201 : 200).json(record);
});

/** Ancien envoi du rapport par le chef de département à lui-même : supprimé. */
router.post("/reports/weekly/send", requireAuth, (req, res) => {
  res.status(403).json({
    error: "Envoi supprimé : l'enseignant envoie son rapport au chef de département, qui le transmet au doyen.",
  });
});

/**
 * Fin de semaine (jeudi ≥ 17:30, vendredi ou samedi) : rappel unique aux
 * enseignants qui n'ont pas encore envoyé leur rapport (aucun rapport n'est
 * généré à leur place).
 */
export function remindWeeklyReports(now = new Date()) {
  const day = now.getDay(); // 4 = jeudi
  const minutes = now.getHours() * 60 + now.getMinutes();
  const endOfWeek = (day === 4 && minutes >= 17 * 60 + 30) || day === 5 || day === 6;
  if (!endOfWeek) return null;
  const week = weekStart(now);
  const key = `weeklyReminder:${week}`;
  if (find("meta", (item) => item.key === key)) return { week, skipped: true, reminded: 0 };
  const teachers = filter("users", (item) => item.role === "A2").filter(
    (teacher) =>
      submissionsFor({ week, teacherMatricule: teacher.matricule }).length === 0 &&
      teacherDepartments(teacher).some((dep) => teacherWeekRow(week, teacher, dep).row),
  );
  teachers.forEach((teacher) =>
    createNotification({
      targetRoles: ["A2"],
      targetTeacher: teacher.matricule,
      targetTab: "home",
      targetId: week,
      title: "Rapport hebdomadaire à envoyer",
      message: `Pensez à envoyer votre rapport de la semaine (${weekLabel(week)}) au chef de département.`,
    }),
  );
  insert("meta", { key, value: new Date().toISOString() });
  return { week, skipped: false, reminded: teachers.length };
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

/**
 * Vue doyen / recteur : départements → promos → modules, avec l'enseignant
 * attribué (M0) ou programmé à l'EDT ; « Enseignant manquant » sinon.
 */
router.get("/faculty/coverage", requireAuth, requireRole("N2", "N3"), (_req, res) => {
  const heads = Object.fromEntries(
    list("departments").map((dep) => {
      const head = find("users", (item) => item.role === "N1" && sameDepartment(item.department, dep.name));
      return [dep.name, head ? { name: head.name, matricule: head.matricule } : dep.head ? { name: dep.head, matricule: null } : null];
    }),
  );
  res.json(
    facultyCoverage({
      departments: list("departments").map((dep) => dep.name),
      levels: list("levels"),
      modules: list("modules"),
      assignments: list("moduleAssignments"),
      sessions: list("sessions").filter((item) => item.status !== "rattrapage" && !item.date),
      heads,
    }),
  );
});

export default router;
