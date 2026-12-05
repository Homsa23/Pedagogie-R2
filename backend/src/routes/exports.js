import express from "express";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { find, filter, list } from "../db.js";
import { ALL_ROLES, requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import { dayLabel, frDate, slotRangeLabel } from "../helpers.js";
import { dayOfIso, frShortDate, roomOccupancy, weekLabel, weekStart, weightsFrom } from "../analytics.js";
import { forwardFor, forwardsFor } from "../weeklyFlow.js";
import { endPdf, pdfHeader, pdfKpis, pdfParagraph, pdfSection, pdfTable, startPdf } from "../pdfLayout.js";
import { computeStatsOverview, computeTeacherLoad, computeWeeklyReport } from "./reports.js";
import { sortExams } from "./schedule.js";
import { getDepartmentSettings } from "../settings.js";

const router = express.Router();

const DAY_ORDER = {
  dimanche: 0,
  lundi: 1,
  mardi: 2,
  mercredi: 3,
  jeudi: 4,
  vendredi: 5,
  samedi: 6,
};

function scopedSessions(req) {
  // EDT = semaine type : les rattrapages datés (séances uniques) n'y figurent pas.
  let items = list("sessions").filter((item) => !item.date);
  if (req.user.role === "A1") {
    items = items.filter(
      (item) => item.promo === req.user.promo && item.group === req.user.group,
    );
  } else {
    if (req.query.promo) {
      items = items.filter((item) => item.promo === req.query.promo);
    }
    if (req.query.group) {
      items = items.filter((item) => item.group === req.query.group);
    }
    if (req.query.teacher) {
      items = items.filter((item) => item.teacher === req.query.teacher);
    }
  }
  return [...items].sort(
    (a, b) =>
      (DAY_ORDER[a.day] ?? 99) - (DAY_ORDER[b.day] ?? 99) ||
      String(a.slot).localeCompare(String(b.slot)),
  );
}

const TYPE_LABEL = { CM: "Cours (CM)", TD: "TD", TP: "TP" };
const STATUS_FR = { presumee: "présumée", confirmee: "confirmée", levee: "levée" };
const fmt = (value) => String(Math.round((Number(value) || 0) * 10) / 10).replace(".", ",");
const hours = (value) => `${fmt(value)} h`;
const percent = (value) => `${fmt(value)} %`;

router.get("/exports/edt.pdf", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  const sessions = scopedSessions(req);
  const scopeLabel =
    req.user.role === "A1"
      ? `${req.user.promo} · ${req.user.group}`
      : [req.query.promo, req.query.group, req.query.teacher].filter(Boolean).join(" · ") || "Tous les niveaux";
  recordAudit({ req, action: "EXPORT_EDT_PDF", target: "edt", detail: `Export PDF de l'emploi du temps (${scopeLabel}).` });

  const doc = startPdf(res, "pui-r2-edt.pdf", { landscape: true });
  pdfHeader(doc, { title: "Emploi du temps — Semestre 1", subtitle: "Dimanche au jeudi · créneaux de 1 h 30", scope: `Périmètre : ${scopeLabel}` });
  pdfTable(
    doc,
    [
      { label: "Jour", width: 1 },
      { label: "Créneau", width: 1.1 },
      { label: "Module", width: 2.2 },
      { label: "Type", width: 0.6 },
      { label: "Promo · Groupe", width: 1.6 },
      { label: "Salle", width: 1 },
      { label: "Enseignant", width: 1.7 },
      { label: "Statut", width: 0.9 },
    ],
    sessions.map((session) => [
      dayLabel(session.day),
      slotRangeLabel(session.slot),
      session.module,
      session.type,
      `${session.promo} · ${session.group}`,
      session.room,
      session.teacher,
      session.status === "publiee" ? "publiée" : session.status,
    ]),
    { empty: "Aucune séance planifiée." },
  );
  pdfParagraph(doc, `${sessions.length} séance(s) hebdomadaire(s). Toute modification après publication est motivée et notifiée (E-06).`);
  endPdf(doc);
});

router.get("/exports/emd.pdf", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  let exams = list("examSessions").filter((item) => item.status !== "annule");
  if (req.user.role === "A1") {
    exams = exams.filter(
      (item) => item.status === "publie" && item.promo === req.user.promo && (item.group === "Tous les groupes" || item.group === req.user.group),
    );
  } else if (req.user.role !== "N1") {
    exams = exams.filter((item) => item.status === "publie" || (req.user.role === "A2" && (item.proctors ?? []).includes(req.user.name)));
  }
  if (req.user.role !== "A1") {
    if (req.query.promo) exams = exams.filter((item) => item.promo === req.query.promo);
    if (req.query.group) exams = exams.filter((item) => item.group === req.query.group || item.group === "Tous les groupes");
  }
  exams = sortExams(exams);
  const scopeLabel = req.user.role === "A1" ? `${req.user.promo} · ${req.user.group}` : [req.query.promo, req.query.group].filter(Boolean).join(" · ") || "Toutes les promotions";
  recordAudit({ req, action: "EXPORT_EMD_PDF", target: "emd", detail: `Export PDF du planning des EMD (${scopeLabel}).` });

  const doc = startPdf(res, "pui-r2-planning-emd.pdf", { landscape: true });
  pdfHeader(doc, { title: "Planning des examens (EMD)", subtitle: "Session normale — Semestre 1", scope: `Périmètre : ${scopeLabel}` });
  pdfTable(
    doc,
    [
      { label: "Date", width: 1.5 },
      { label: "Créneau", width: 1.1 },
      { label: "Module", width: 2 },
      { label: "Promo · Section", width: 1.7 },
      { label: "Salle", width: 1 },
      { label: "Surveillants", width: 2.4 },
      { label: "Statut", width: 0.9 },
    ],
    exams.map((exam) => [
      `${dayLabel(dayOfIso(exam.date))} ${frShortDate(exam.date)}`,
      slotRangeLabel(exam.slot),
      exam.module,
      `${exam.promo} · ${exam.group}`,
      exam.room,
      (exam.proctors ?? []).join(", "),
      exam.status === "publie" ? "publié" : "brouillon",
    ]),
    { empty: "Aucun examen programmé." },
  );
  endPdf(doc);
});

router.get("/exports/rooms-occupancy.pdf", requireAuth, requireRole("N1", "N2", "N3"), (req, res) => {
  const occupancy = roomOccupancy(list("rooms"), list("sessions"));
  recordAudit({ req, action: "EXPORT_ROOMS_PDF", target: "rooms", detail: `Export PDF de l'occupation des salles (${percent(occupancy.global.rate)}).` });

  const doc = startPdf(res, "pui-r2-salles-occupation.pdf", { landscape: true });
  pdfHeader(doc, { title: "Salles réservées & taux d'occupation", subtitle: "Semaine type : 5 jours × 6 créneaux = 30 créneaux (45 h) par salle" });
  pdfKpis(doc, [
    ["Taux de réservation global", percent(occupancy.global.rate)],
    ["Créneaux réservés", `${occupancy.global.reservedSlots} / ${occupancy.global.availableSlots}`],
    ["Heures réservées", `${hours(occupancy.global.reservedHours)} / ${hours(occupancy.global.availableHours)}`],
    ["Salles en maintenance (R13)", String(occupancy.global.maintenanceRooms)],
  ]);
  pdfTable(
    doc,
    [
      { label: "Salle", width: 1 },
      { label: "Type", width: 0.7 },
      { label: "Statut", width: 1.1 },
      { label: "Créneaux", width: 0.8, align: "right" },
      { label: "Heures", width: 1, align: "right" },
      { label: "Taux", width: 0.7, align: "right" },
      { label: "Créneaux réservés", width: 4.2 },
    ],
    occupancy.rooms.map((room) => [
      room.code,
      room.type,
      room.status === "maintenance" ? "Maintenance R13" : "Disponible",
      `${room.reservedSlots} / ${room.totalSlots}`,
      `${hours(room.reservedHours)} / ${hours(room.availableHours)}`,
      percent(room.rate),
      room.slots.map((slot) => `${dayLabel(slot.day).slice(0, 3)}. ${slot.slot} ${slot.module} (${slot.group})`).join(" ; ") || "—",
    ]),
  );
  pdfSection(doc, "Par type de salle");
  pdfTable(
    doc,
    [{ label: "Type", width: 1 }, { label: "Salles disponibles", width: 1, align: "right" }, { label: "Créneaux réservés", width: 1, align: "right" }, { label: "Taux", width: 1, align: "right" }],
    occupancy.byType.map((row) => [row.type, row.rooms, `${row.reservedSlots} / ${row.totalSlots}`, percent(row.rate)]),
  );
  pdfParagraph(doc, "Le taux global exclut les salles en maintenance R13 (indisponibles).");
  endPdf(doc);
});

router.get("/exports/teacher-load.pdf", requireAuth, requireRole("A2", "N1", "N2", "N3"), (req, res) => {
  let teacher = req.query.teacher ? String(req.query.teacher) : null;
  if (req.user.role === "A2") {
    if (teacher && teacher !== req.user.name && teacher !== req.user.matricule) {
      return res.status(403).json({ error: "Accès refusé : un enseignant ne peut exporter que son propre volume horaire." });
    }
    teacher = req.user.name;
  }
  const rows = computeTeacherLoad(req.user, { teacher, weeks: req.query.weeks });
  const weights =
    req.user.role === "N1" && req.user.department
      ? getDepartmentSettings(req.user.department)
      : weightsFrom(list("meta"));
  recordAudit({ req, action: "EXPORT_TEACHER_LOAD_PDF", target: teacher ?? "all", detail: `Export PDF du volume horaire (${teacher ?? "tous les enseignants"}).` });

  const doc = startPdf(res, "pui-r2-volume-horaire.pdf", { landscape: true });
  pdfHeader(doc, {
    title: "Volume horaire enseignant",
    subtitle: `Heures pondérées = (CM + TD × ${fmt(weights.pondTD)} + TP × ${fmt(weights.pondTP)}) × 1,5 h · ${rows[0]?.weeks ?? 14} semaines`,
    scope: teacher ? `Enseignant : ${teacher}` : "Tous les enseignants",
  });
  const sum = (pick) => rows.reduce((total, row) => total + pick(row), 0);
  pdfTable(
    doc,
    [
      { label: "Enseignant", width: 2 },
      { label: "CM / sem.", width: 0.8, align: "right" },
      { label: "TD / sem.", width: 0.8, align: "right" },
      { label: "TP / sem.", width: 0.8, align: "right" },
      { label: "Séances (semestre)", width: 1.1, align: "right" },
      { label: "Heures brutes", width: 1, align: "right" },
      { label: "Heures pondérées", width: 1.1, align: "right" },
      { label: "Absences", width: 1, align: "right" },
      { label: "Rattrapages", width: 1, align: "right" },
      { label: "Heures nettes", width: 1, align: "right" },
    ],
    [
      ...rows.map((row) => [
        row.teacherName,
        row.weekly.CM,
        row.weekly.TD,
        row.weekly.TP,
        row.semester.sessions,
        hours(row.semester.rawHours),
        hours(row.semester.weightedHours),
        `${row.absenceSessions} · ${hours(row.absenceHours)}`,
        hours(row.makeupHours),
        hours(row.netHours),
      ]),
      ...(rows.length > 1
        ? [{
            bold: true,
            fill: "#F8FAFC",
            cells: [
              "Total",
              sum((row) => row.weekly.CM),
              sum((row) => row.weekly.TD),
              sum((row) => row.weekly.TP),
              sum((row) => row.semester.sessions),
              hours(sum((row) => row.semester.rawHours)),
              hours(sum((row) => row.semester.weightedHours)),
              `${sum((row) => row.absenceSessions)} · ${hours(sum((row) => row.absenceHours))}`,
              hours(sum((row) => row.makeupHours)),
              hours(sum((row) => row.netHours)),
            ],
          }]
        : []),
    ],
    { empty: "Aucune séance attribuée." },
  );
  pdfParagraph(doc, "Heures nettes = heures brutes du semestre − heures d'absence (présumées ou confirmées) + heures de rattrapage validées.");
  endPdf(doc);
});

router.get("/exports/weekly-report.pdf", requireAuth, requireRole("A2", "N1", "N2", "N3"), (req, res) => {
  const week = weekStart(req.query.week ? String(req.query.week) : new Date());
  // Circuit A2 → N1 → N2 : chacun exporte ce qu'il a le droit de voir.
  let teachers;
  let scopeLabel;
  let report;
  if (req.user.role === "N2" || req.user.role === "N3") {
    // Option : un seul département (?department=…), sinon tous les rapports transmis.
    const only = req.query.department ? String(req.query.department) : null;
    const forwards = forwardsFor(week).filter((item) => !only || item.department === only);
    teachers = forwards.flatMap((item) => item.teachers);
    report = { label: weekLabel(week) };
    scopeLabel = forwards.length > 0
      ? forwards.map((item) => `${item.department} — transmis par ${item.forwardedBy} le ${item.forwardedAt}`).join(" ; ")
      : "Aucun rapport transmis par les chefs de département";
  } else if (req.user.role === "N1") {
    const forward = forwardFor(week, req.user.department);
    report = forward ?? computeWeeklyReport(week, req.user);
    teachers = report.teachers;
    scopeLabel = forward ? `Transmis au doyen le ${forward.forwardedAt}` : `${req.user.department} — calcul en direct`;
  } else {
    report = computeWeeklyReport(week, req.user);
    teachers = report.teachers.filter((row) => row.teacherMatricule === req.user.matricule);
    scopeLabel = "Rapport personnel";
  }
  recordAudit({ req, action: "EXPORT_WEEKLY_REPORT_PDF", target: week, detail: `Export PDF du rapport hebdomadaire (${report.label}).` });

  const doc = startPdf(res, `pui-r2-rapport-hebdo-${week}.pdf`, { landscape: true });
  pdfHeader(doc, {
    title: "Rapport hebdomadaire d'activité des enseignants",
    subtitle: report.label,
    scope: scopeLabel,
  });
  const totals = teachers.reduce(
    (acc, row) => ({
      CM: acc.CM + row.taught.CM,
      TD: acc.TD + row.taught.TD,
      TP: acc.TP + row.taught.TP,
      raw: acc.raw + row.taught.rawHours,
      weighted: acc.weighted + row.taught.weightedHours,
      absences: acc.absences + row.absences.count,
      absenceHours: acc.absenceHours + row.absences.hours,
      toMakeUp: acc.toMakeUp + row.toMakeUp.length,
    }),
    { CM: 0, TD: 0, TP: 0, raw: 0, weighted: 0, absences: 0, absenceHours: 0, toMakeUp: 0 },
  );
  pdfKpis(doc, [
    ["Séances assurées", `${totals.CM} CM · ${totals.TD} TD · ${totals.TP} TP`],
    ["Heures (brutes / pondérées)", `${hours(totals.raw)} / ${hours(totals.weighted)}`],
    ["Absences enseignants", `${totals.absences} · ${hours(totals.absenceHours)}`],
    ["Séances à rattraper", String(totals.toMakeUp)],
  ]);
  pdfTable(
    doc,
    [
      { label: "Enseignant", width: 1.6 },
      { label: "Modules · groupes", width: 2.8 },
      { label: "CM", width: 0.45, align: "right" },
      { label: "TD", width: 0.45, align: "right" },
      { label: "TP", width: 0.45, align: "right" },
      { label: "Heures", width: 0.75, align: "right" },
      { label: "Pondérées", width: 0.8, align: "right" },
      { label: "Absences", width: 0.9, align: "right" },
      { label: "Statut", width: 0.9 },
    ],
    teachers.map((row) => [
      row.teacherName,
      row.modules.map((entry) => `${entry.module} (${entry.groups.join(", ")})`).join(" ; ") || "—",
      row.taught.CM,
      row.taught.TD,
      row.taught.TP,
      hours(row.taught.rawHours),
      hours(row.taught.weightedHours),
      `${row.absences.count} · ${hours(row.absences.hours)}`,
      row.status === "complet" ? "Complet" : "Absences",
    ]),
    { empty: "Aucune activité cette semaine." },
  );
  const absences = teachers.flatMap((row) => row.absences.items.map((item) => ({ ...item, teacherName: row.teacherName })));
  pdfSection(doc, "Absences enseignants et séances à rattraper");
  pdfTable(
    doc,
    [
      { label: "Enseignant", width: 1.6 },
      { label: "Date", width: 1.3 },
      { label: "Créneau", width: 1 },
      { label: "Module · groupe", width: 2 },
      { label: "Origine", width: 1.1 },
      { label: "Statut", width: 0.9 },
      { label: "Rattrapage", width: 1 },
    ],
    absences.map((item) => [
      item.teacherName,
      `${dayLabel(item.day)} ${frShortDate(item.date)}`,
      slotRangeLabel(item.slot),
      `${item.module} (${item.type} · ${item.group})`,
      item.source === "auto" ? "Détection +15 min" : "Déclarée",
      STATUS_FR[item.status] ?? item.status,
      item.makeUpStatus === "rattrapee" ? "rattrapée" : item.status === "levee" ? "—" : "à rattraper",
    ]),
    { empty: "Aucune absence enseignant cette semaine." },
  );
  endPdf(doc);
});

function statsCsv(stats) {
  const lines = [];
  const row = (...cells) => lines.push(cells.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(";"));
  row("Statistiques PUI R2", stats.scope.label, `Semaines: ${stats.weeks}`);
  row();
  row("Absentéisme", "Module", "Promo", "Groupe", "Étudiants", "Séances", "Absences non justifiées", "Moyenne par étudiant", "Taux %", "Au-delà du seuil");
  stats.absence.byModuleGroup.forEach((item) =>
    row("", item.module, item.promo, item.group, item.students, item.totalSessions, item.unjustified, item.avgPerStudent, item.rate, item.aboveThreshold),
  );
  row("", "Taux global %", stats.absence.global.rate);
  row("", "Taux d'absence enseignants %", stats.absence.teachers.rate, "Heures manquées", stats.absence.teachers.missedHours);
  row();
  row("Heures", "Enseignant", "CM h", "CM %", "TD h", "TD %", "TP h", "TP %", "Heures brutes", "Heures pondérées");
  stats.hours.byTeacher.forEach((item) =>
    row("", item.label, item.CM.hours, item.CM.pct, item.TD.hours, item.TD.pct, item.TP.hours, item.TP.pct, item.rawHours, item.weightedHours),
  );
  row("Heures", "Module", "Année", "CM h", "TD h", "TP h", "Heures brutes", "Heures pondérées");
  stats.hours.byModule.forEach((item) => row("", item.label, item.year, item.CM.hours, item.TD.hours, item.TP.hours, item.rawHours, item.weightedHours));
  row();
  row("Salles", "Salle", "Type", "Statut", "Créneaux réservés", "Créneaux", "Heures réservées", "Heures disponibles", "Taux %", "Créneaux");
  stats.rooms.rooms.forEach((room) =>
    row("", room.code, room.type, room.status === "maintenance" ? "Maintenance R13" : "Disponible", room.reservedSlots, room.totalSlots, room.reservedHours, room.availableHours, room.rate, room.slots.map((slot) => `${slot.day} ${slot.slot}`).join(" | ")),
  );
  row("", "Taux global %", stats.rooms.global.rate);
  return `\uFEFF${lines.join("\r\n")}`;
}

router.get("/exports/stats.csv", requireAuth, requireRole("N1", "N2", "N3"), (req, res) => {
  const stats = computeStatsOverview(req.user, { weeks: req.query.weeks });
  recordAudit({ req, action: "EXPORT_STATS_CSV", target: stats.scope.level, detail: `Export CSV des statistiques (${stats.scope.label}).` });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="pui-r2-statistiques.csv"');
  res.send(statsCsv(stats));
});

router.get("/exports/stats.pdf", requireAuth, requireRole("N1", "N2", "N3"), (req, res) => {
  const stats = computeStatsOverview(req.user, { weeks: req.query.weeks });
  recordAudit({ req, action: "EXPORT_STATS_PDF", target: stats.scope.level, detail: `Export PDF des statistiques (${stats.scope.label}).` });
  const doc = startPdf(res, "pui-r2-statistiques.pdf", { landscape: true });
  pdfHeader(doc, { title: "Statistiques pédagogiques", subtitle: stats.scope.label, scope: `Période : ${stats.weeks} semaine(s)` });
  pdfKpis(doc, [
    ["Absentéisme moyen", percent(stats.absence.global.rate)],
    ["Absences enseignants", `${percent(stats.absence.teachers.rate)} · ${hours(stats.absence.teachers.missedHours)}`],
    ["Heures hebdo (brutes / pondérées)", `${hours(stats.hours.totals.rawHours)} / ${hours(stats.hours.totals.weightedHours)}`],
    ["Réservation des salles", percent(stats.rooms.global.rate)],
  ]);
  pdfSection(doc, "Moyenne d'absentéisme par module et groupe");
  pdfTable(
    doc,
    [
      { label: "Module", width: 2 }, { label: "Promo · Groupe", width: 1.5 }, { label: "Étudiants", width: 0.8, align: "right" },
      { label: "Séances", width: 0.8, align: "right" }, { label: "Abs. non justifiées", width: 1.1, align: "right" },
      { label: "Moy. / étudiant", width: 1, align: "right" }, { label: "Taux", width: 0.8, align: "right" }, { label: "Au-delà du seuil", width: 1, align: "right" },
    ],
    stats.absence.byModuleGroup.map((item) => [item.module, `${item.promo} · ${item.group}`, item.students, item.totalSessions, item.unjustified, fmt(item.avgPerStudent), percent(item.rate), item.aboveThreshold]),
  );
  pdfSection(doc, "Répartition des heures par enseignant (semaine type)");
  pdfTable(
    doc,
    [
      { label: "Enseignant", width: 2 }, { label: "CM", width: 1, align: "right" }, { label: "TD", width: 1, align: "right" },
      { label: "TP", width: 1, align: "right" }, { label: "Heures brutes", width: 1, align: "right" }, { label: "Heures pondérées", width: 1, align: "right" },
    ],
    [
      ...stats.hours.byTeacher.map((item) => [item.label, `${hours(item.CM.hours)} (${percent(item.CM.pct)})`, `${hours(item.TD.hours)} (${percent(item.TD.pct)})`, `${hours(item.TP.hours)} (${percent(item.TP.pct)})`, hours(item.rawHours), hours(item.weightedHours)]),
      { bold: true, fill: "#F8FAFC", cells: ["Total", `${hours(stats.hours.totals.CM.hours)} (${percent(stats.hours.totals.CM.pct)})`, `${hours(stats.hours.totals.TD.hours)} (${percent(stats.hours.totals.TD.pct)})`, `${hours(stats.hours.totals.TP.hours)} (${percent(stats.hours.totals.TP.pct)})`, hours(stats.hours.totals.rawHours), hours(stats.hours.totals.weightedHours)] },
    ],
  );
  pdfSection(doc, "Répartition des heures par module et année");
  pdfTable(
    doc,
    [{ label: "Module", width: 2 }, { label: "Année", width: 1 }, { label: "CM", width: 0.8, align: "right" }, { label: "TD", width: 0.8, align: "right" }, { label: "TP", width: 0.8, align: "right" }, { label: "Heures brutes", width: 1, align: "right" }, { label: "Heures pondérées", width: 1, align: "right" }],
    stats.hours.byModule.map((item) => [item.label, item.year, hours(item.CM.hours), hours(item.TD.hours), hours(item.TP.hours), hours(item.rawHours), hours(item.weightedHours)]),
  );
  pdfSection(doc, "Taux de réservation des salles");
  pdfTable(
    doc,
    [{ label: "Salle", width: 1 }, { label: "Type", width: 0.7 }, { label: "Statut", width: 1.2 }, { label: "Créneaux", width: 0.9, align: "right" }, { label: "Heures", width: 1.1, align: "right" }, { label: "Taux", width: 0.8, align: "right" }],
    stats.rooms.rooms.map((room) => [room.code, room.type, room.status === "maintenance" ? "Maintenance R13" : "Disponible", `${room.reservedSlots} / ${room.totalSlots}`, `${hours(room.reservedHours)} / ${hours(room.availableHours)}`, percent(room.rate)]),
  );
  if (stats.departments) {
    pdfSection(doc, "Comparaison des départements");
    pdfTable(
      doc,
      [{ label: "Département", width: 2 }, { label: "Enseignants", width: 0.8, align: "right" }, { label: "Absentéisme", width: 1, align: "right" }, { label: "Abs. enseignants", width: 1, align: "right" }, { label: "Heures hebdo", width: 1, align: "right" }, { label: "CM / TD / TP", width: 1.6, align: "right" }],
      stats.departments.map((dept) => [dept.name, dept.teachers, percent(dept.absenceRate), percent(dept.teacherAbsenceRate), hours(dept.rawHours), `${percent(dept.cmPct)} / ${percent(dept.tdPct)} / ${percent(dept.tpPct)}`]),
    );
  }
  endPdf(doc);
});

function icsEscape(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function icsDateTime(day, slot, end = false) {
  const offsets = {
    dimanche: 6,
    lundi: 7,
    mardi: 8,
    mercredi: 9,
    jeudi: 10,
    vendredi: 11,
    samedi: 12,
  };
  const date = String(2026) + "12" + String(offsets[day] ?? 6).padStart(2, "0");
  const range = slotRangeLabel(slot);
  const parts = range.split("–").map((part) => part.trim());
  const time = (end ? parts[1] ?? parts[0] : parts[0]) ?? "08:00";
  return `${date}T${time.replace(":", "")}00`;
}

router.get("/exports/edt.ics", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  const sessions = scopedSessions(req);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PUI//R2 Pedagogie//FR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:PUI R2 — Emploi du temps",
    "X-WR-TIMEZONE:Africa/Algiers",
  ];
  sessions.forEach((session) => {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${session.id}@pui-r2.local`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
      `DTSTART;TZID=Africa/Algiers:${icsDateTime(session.day, session.slot)}`,
      `DTEND;TZID=Africa/Algiers:${icsDateTime(session.day, session.slot, true)}`,
      `SUMMARY:${icsEscape(`${session.module} (${session.type})`)}`,
      `LOCATION:${icsEscape(session.room)}`,
      `DESCRIPTION:${icsEscape(`${session.promo} · ${session.group} · ${session.teacher}. Séance ${session.status}.`)}`,
      "END:VEVENT",
    );
  });
  lines.push("END:VCALENDAR");

  recordAudit({
    req,
    action: "EXPORT_EDT_ICS",
    target: "edt",
    detail: `Export iCalendar de l'emploi du temps (${sessions.length} séances).`,
  });

  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="pui-r2-edt.ics"',
  );
  res.send(lines.join("\r\n"));
});

router.get(
  "/exports/exclusions/:id.pdf",
  requireAuth,
  requireRole("N1", "N2", "N3"),
  async (req, res, next) => {
    try {
      const exclusion = find(
        "exclusions",
        (item) => item.id === req.params.id,
      );
      if (!exclusion) {
        return res.status(404).json({ error: "Exclusion introuvable." });
      }
      const qrPayload = [
        "PUI-R2",
        "EXCLUSION",
        exclusion.id,
        exclusion.studentMatricule,
        exclusion.module,
        exclusion.verificationCode,
      ].join("|");
      const qrBuffer = await QRCode.toBuffer(qrPayload, {
        width: 240,
        margin: 1,
        color: { dark: "#0F172A", light: "#FFFFFF" },
      });

      recordAudit({
        req,
        action: "EXPORT_EXCLUSION_PDF",
        target: exclusion.id,
        detail: `Édition du PV d'exclusion pour ${exclusion.studentName} (${exclusion.module}).`,
      });

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="pui-r2-exclusion-${exclusion.id}.pdf"`,
      );
      const doc = new PDFDocument({ margin: 54, size: "A4" });
      doc.pipe(res);

      doc.fontSize(18).fillColor("#0F172A").text("PUI — R2 Pédagogie");
      doc.moveDown(0.2);
      doc
        .fontSize(13)
        .fillColor("#2563EB")
        .text("Procès-verbal officiel d'exclusion — Workflow W3");
      doc.moveDown(0.8);
      doc
        .fontSize(10)
        .fillColor("#475569")
        .text(`Référence : ${exclusion.id}`)
        .text(`Code de vérification : ${exclusion.verificationCode}`)
        .text(`Émis le : ${frDate()}`);
      doc.moveDown(0.8);

      doc.fillColor("#0F172A").fontSize(11);
      doc.text(`Étudiant : ${exclusion.studentName}`);
      doc.text(`Matricule : ${exclusion.studentMatricule}`);
      doc.text(`Groupe : ${exclusion.group}`);
      doc.text(`Module : ${exclusion.module}`);
      doc.text(`Absences non justifiées : ${exclusion.absenceCount}`);
      doc.text(`Taux d'absence : ${exclusion.absenceRate}%`);
      doc.moveDown(0.6);
      doc.text(`Motif : ${exclusion.reason || "—"}`, { width: 420 });
      doc.moveDown(0.4);
      doc.text(`Décision : ${exclusion.status === "confirmed" ? "EXCLUSION CONFIRMÉE" : exclusion.status}`);
      doc.text(`Décidée par : ${exclusion.decidedBy ?? "Doyen (N2)"} le ${exclusion.decidedAt ?? "—"}`);
      doc.text(`Note : ${exclusion.decisionNote || "—"}`, { width: 420 });

      doc.image(qrBuffer, 380, 560, { width: 140 });
      doc
        .fontSize(8)
        .fillColor("#64748B")
        .text(
          "Scannez ce QR code pour vérifier l'authenticité du PV.",
          380,
          706,
          { width: 140 },
        );
      doc
        .fontSize(8)
        .fillColor("#94A3B8")
        .text(
          "Document généré par la plateforme PUI — R2. Les notes et relevés relèvent exclusivement de PROGRES.",
          54,
          740,
          { width: 460 },
        );
      doc.end();
    } catch (error) {
      next(error);
    }
  },
);

router.get("/exports/exclusions.pdf", requireAuth, requireRole("N1", "N2", "N3"), (req, res) => {
  const exclusions = filter("exclusions", (item) => item.status === "confirmed");
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="pui-r2-exclusions.pdf"',
  );
  const doc = new PDFDocument({ margin: 50 });
  doc.pipe(res);
  doc.fontSize(18).fillColor("#0F172A").text("PUI — R2 Pédagogie");
  doc.moveDown(0.2);
  doc.fontSize(12).fillColor("#2563EB").text("Registre des exclusions confirmées (W3)");
  doc.moveDown(0.8);
  if (exclusions.length === 0) {
    doc.fontSize(10).fillColor("#64748B").text("Aucune exclusion confirmée.");
  }
  exclusions.forEach((item) => {
    doc
      .fontSize(10)
      .fillColor("#0F172A")
      .text(`${item.studentName} (${item.studentMatricule}) — ${item.module}`);
    doc
      .fontSize(9)
      .fillColor("#475569")
      .text(
        `${item.absenceCount} absences · taux ${item.absenceRate}% · code ${item.verificationCode} · décidé le ${item.decidedAt ?? "—"}`,
      );
    doc.moveDown(0.4);
  });
  doc.end();
});

export default router;
