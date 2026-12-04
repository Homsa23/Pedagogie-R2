import express from "express";
import PDFDocument from "pdfkit";
import { find, list } from "../../db.js";
import { requireAuth, requireRole } from "../../auth.js";
import { frDate } from "../../helpers.js";
import {
  WEEK_DAYS,
  allocatedRoomIds,
  calendar,
  gridOf,
  groupIdsOf,
  now,
  ref,
  semesterKey,
  settingsOf,
  targetLabel,
  teacherLoad,
} from "../engine.js";
import { canSeeDepartment, studentOfUser, trace, visibleDepartmentIds } from "../services.js";
import { departmentDashboard, facultyDashboard, roomOccupation, universityDashboard } from "../stats.js";

const router = express.Router();
router.use(requireAuth);

const GREEN = "#006633";
const INK = "#0F172A";
const MUTED = "#475569";
const LINE = "#CBD5E1";

/* ------------------------------ Gabarit PDF -------------------------------- */

function startPdf(res, filename, { landscape = true } = {}) {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  const doc = new PDFDocument({ margin: 36, size: "A4", layout: landscape ? "landscape" : "portrait" });
  doc.pipe(res);
  return doc;
}

/** En-tête de l'université et du département (M5). */
function header(doc, { title, departmentId, subtitle }) {
  const department = departmentId ? ref.department(departmentId) : null;
  const faculty = department ? list("faculties").find((f) => f.id === department.facultyId) : null;
  doc.rect(36, 30, doc.page.width - 72, 3).fill("#C8102E");
  doc.moveDown(0.6);
  doc.fillColor(INK).fontSize(9).text("République Algérienne Démocratique et Populaire — Ministère de l'Enseignement Supérieur et de la Recherche Scientifique", { align: "center" });
  doc.fontSize(13).fillColor(GREEN).text("Université Badji Mokhtar — Annaba", { align: "center" });
  if (faculty || department) doc.fontSize(10).fillColor(MUTED).text([faculty?.name, department?.name].filter(Boolean).join(" · "), { align: "center" });
  doc.moveDown(0.5);
  doc.fontSize(15).fillColor(INK).text(title, { align: "center" });
  if (subtitle) doc.fontSize(9.5).fillColor(MUTED).text(subtitle, { align: "center" });
  doc.fontSize(8.5).fillColor(MUTED).text(`Année ${calendar()?.year ?? ""} · ${semesterKey()} · Édité le ${frDate(now())}`, { align: "center" });
  doc.moveDown(0.6);
}

function footer(doc) {
  doc.fontSize(7.5).fillColor("#94A3B8").text("Document généré par le PUI — R2 Pédagogie à partir des données publiées.", 36, doc.page.height - 40, { width: doc.page.width - 72, align: "center" });
}

/** Grille hebdomadaire jours × créneaux ; `cellText(day, slot)` renvoie le contenu. */
function weekGrid(doc, departmentId, cellText, { highlight } = {}) {
  const grid = gridOf(departmentId);
  const left = 36;
  const width = doc.page.width - 72;
  const firstCol = 70;
  const colW = (width - firstCol) / WEEK_DAYS.length;
  const rowH = Math.min(62, (doc.page.height - doc.y - 60) / (grid.slots.length + 1));
  let y = doc.y;
  doc.lineWidth(0.6).strokeColor(LINE);
  doc.rect(left, y, width, rowH * 0.6).fillAndStroke("#EEF7F2", LINE);
  doc.fillColor(INK).fontSize(8.5);
  WEEK_DAYS.forEach((day, i) => doc.text(day.charAt(0).toUpperCase() + day.slice(1), left + firstCol + i * colW, y + 5, { width: colW, align: "center" }));
  y += rowH * 0.6;
  for (const slot of grid.slots) {
    doc.rect(left, y, firstCol, rowH).stroke();
    doc.fillColor(MUTED).fontSize(7.5).text(`C${slot.n}\n${slot.start}–${slot.end}`, left + 3, y + 6, { width: firstCol - 6, align: "center" });
    WEEK_DAYS.forEach((day, i) => {
      const x = left + firstCol + i * colW;
      const text = cellText(day, slot.n);
      if (text && highlight) doc.rect(x, y, colW, rowH).fillAndStroke("#F0FDF4", LINE);
      else doc.rect(x, y, colW, rowH).stroke();
      if (text) doc.fillColor(INK).fontSize(6.8).text(text, x + 3, y + 3, { width: colW - 6, height: rowH - 6, ellipsis: true });
    });
    y += rowH;
  }
  doc.y = y + 10;
  doc.x = left;
}

function table(doc, columns, rows) {
  const left = 36;
  const width = doc.page.width - 72;
  const total = columns.reduce((s, c) => s + c.w, 0);
  const scale = width / total;
  let y = doc.y;
  const drawRow = (cells, head) => {
    const h = 18;
    if (y + h > doc.page.height - 50) {
      doc.addPage();
      y = 40;
    }
    let x = left;
    cells.forEach((cell, i) => {
      const w = columns[i].w * scale;
      doc.rect(x, y, w, h).fillAndStroke(head ? "#EEF7F2" : "#FFFFFF", LINE);
      doc.fillColor(head ? GREEN : INK).fontSize(head ? 8 : 7.8).text(String(cell ?? ""), x + 4, y + 5, { width: w - 8, height: h - 6, ellipsis: true, align: columns[i].align ?? "left" });
      x += w;
    });
    y += h;
  };
  drawRow(columns.map((c) => c.label), true);
  rows.forEach((r) => drawRow(r, false));
  doc.y = y + 8;
  doc.x = left;
}

function cellLabel(s, { showTeacher = true, showRoom = true, showTarget = true } = {}) {
  return [
    `${ref.course(s.courseId)?.name ?? ""} · ${s.type}`,
    showTarget ? targetLabel(s).replace(/^L3 /, "") : null,
    showRoom ? ref.room(s.roomId)?.code : null,
    showTeacher ? ref.teacher(s.teacherId)?.name : null,
  ].filter(Boolean).join("\n");
}

function publishedSessions(departmentId) {
  return list("templateSessions").filter((s) => s.departmentId === departmentId);
}

function canEdit(req, departmentId) {
  if (["N1", "N2", "N3", "A3"].includes(req.user.role)) return canSeeDepartment(req.user, departmentId);
  return false;
}

/* ------------------------------ D-01 EDT par spécialité -------------------- */

router.get("/editions/specialty/:id/timetable.pdf", requireRole("A1", "A3", "N1", "N2", "N3"), (req, res) => {
  const specialty = ref.specialty(req.params.id);
  if (!specialty) return res.status(404).json({ error: "Spécialité introuvable." });
  const student = studentOfUser(req.user);
  const ownSpecialty = student && ref.section(student.sectionId)?.specialtyId === specialty.id;
  if (!(ownSpecialty || canEdit(req, specialty.departmentId))) return res.status(403).json({ error: "Édition non autorisée (RG-03)." });
  const sections = list("sections").filter((s) => s.specialtyId === specialty.id);
  const sessions = publishedSessions(specialty.departmentId);
  trace(req, { action: "EDITION_D01", target: specialty.id, detail: `EDT de la spécialité ${specialty.short}.` });
  const doc = startPdf(res, `edt-${specialty.short}.pdf`);
  let first = true;
  for (const section of sections) {
    for (const group of list("studyGroups").filter((g) => g.sectionId === section.id)) {
      if (!first) doc.addPage();
      first = false;
      header(doc, { title: `Emploi du temps — ${specialty.name}`, departmentId: specialty.departmentId, subtitle: `${section.label} · Groupe ${group.name}` });
      weekGrid(doc, specialty.departmentId, (day, slot) =>
        sessions.filter((s) => s.day === day && Number(s.slot) === slot && groupIdsOf(s).includes(group.id)).map((s) => cellLabel(s, { showTarget: s.type === "CM" })).join("\n—\n"),
      );
      footer(doc);
    }
  }
  doc.end();
});

/* ------------------------------ D-02 EMD par spécialité -------------------- */

router.get("/editions/specialty/:id/exams.pdf", requireRole("A1", "A3", "N1", "N2", "N3"), (req, res) => {
  const specialty = ref.specialty(req.params.id);
  if (!specialty) return res.status(404).json({ error: "Spécialité introuvable." });
  const student = studentOfUser(req.user);
  const ownSpecialty = student && ref.section(student.sectionId)?.specialtyId === specialty.id;
  if (!(ownSpecialty || canEdit(req, specialty.departmentId))) return res.status(403).json({ error: "Édition non autorisée (RG-03)." });
  const exams = list("exams")
    .filter((e) => ref.course(e.courseId)?.specialtyId === specialty.id && (req.user.role === "N1" || e.status === "publiee"))
    .sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot);
  trace(req, { action: "EDITION_D02", target: specialty.id, detail: `Planning des EMD ${specialty.short}.` });
  const doc = startPdf(res, `emd-${specialty.short}.pdf`);
  header(doc, { title: `Planning des EMD — ${specialty.name}`, departmentId: specialty.departmentId, subtitle: `Période : ${calendar()?.emdPeriods?.[0]?.start ?? ""} → ${calendar()?.emdPeriods?.[0]?.end ?? ""}` });
  const grid = gridOf(specialty.departmentId);
  table(doc, [
    { label: "Date", w: 70 }, { label: "Créneau", w: 70 }, { label: "Matière", w: 150 }, { label: "Section", w: 110 },
    { label: "Salle(s)", w: 110 }, { label: "Surveillants", w: 170 }, { label: "Statut", w: 60 },
  ], exams.map((e) => {
    const slot = grid.slots.find((s) => s.n === Number(e.slot));
    return [e.date, slot ? `${slot.start}–${slot.end}` : e.slot, ref.course(e.courseId)?.name, ref.section(e.sectionId)?.label, (e.roomIds ?? []).map((id) => ref.room(id)?.code).join(", "), (e.proctorIds ?? []).map((id) => ref.teacher(id)?.name).join(", "), e.status === "publiee" ? "Publié" : "Brouillon"];
  }));
  if (exams.length === 0) doc.fontSize(10).fillColor(MUTED).text("Aucun EMD programmé.");
  footer(doc);
  doc.end();
});

/* ------------------------------ D-03 EDT par enseignant -------------------- */

router.get("/editions/teacher/:id/timetable.pdf", requireRole("A2", "A3", "N1", "N2", "N3"), (req, res) => {
  const teacher = ref.teacher(req.params.id);
  if (!teacher) return res.status(404).json({ error: "Enseignant introuvable." });
  const own = req.user.role === "A2" && req.user.teacherId === teacher.id;
  if (!(own || teacher.departmentIds.some((d) => canEdit(req, d)))) return res.status(403).json({ error: "Édition non autorisée." });
  const sessions = list("templateSessions").filter((s) => s.teacherId === teacher.id);
  trace(req, { action: "EDITION_D03", target: teacher.id, detail: `EDT de ${teacher.name}.` });
  const doc = startPdf(res, `edt-${teacher.id}.pdf`);
  header(doc, { title: `Emploi du temps — ${teacher.name}`, departmentId: req.user.departmentId ?? teacher.departmentIds[0], subtitle: `${teacher.grade} · ${teacher.departmentIds.map((d) => ref.department(d)?.short).join(" & ")}` });
  weekGrid(doc, teacher.departmentIds[0], (day, slot) =>
    sessions.filter((s) => s.day === day && Number(s.slot) === slot).map((s) => `${cellLabel(s, { showTeacher: false })}${teacher.departmentIds.length > 1 ? `\n(${ref.department(s.departmentId)?.short})` : ""}`).join("\n—\n"),
  );
  footer(doc);
  doc.end();
});

/* ------------------------------ D-04 Occupation d'une salle ---------------- */

router.get("/editions/room/:id/occupation.pdf", requireRole("A3", "N1", "N2", "N3"), (req, res) => {
  const room = ref.room(req.params.id);
  if (!room) return res.status(404).json({ error: "Salle introuvable." });
  if (req.user.role === "N1" && !allocatedRoomIds(req.user.departmentId).includes(room.id)) {
    return res.status(403).json({ error: "RG-05 : salle non attribuée à votre département." });
  }
  const departmentId = req.user.departmentId ?? list("roomAllocations").find((a) => a.roomId === room.id)?.departmentId ?? "dep-info";
  const occ = roomOccupation(room.id, departmentId);
  trace(req, { action: "EDITION_D04", target: room.id, detail: `Plan d'occupation de ${room.code}.` });
  const doc = startPdf(res, `occupation-${room.code.replace(/\s+/g, "-")}.pdf`);
  header(doc, { title: `Plan d'occupation — ${room.code}`, departmentId, subtitle: `${room.building} · ${room.capacity} places · taux d'occupation ${occ.rate} % (${occ.occupied} créneaux occupés sur ${occ.total})` });
  weekGrid(doc, departmentId, (day, slot) => occ.sessions.filter((s) => s.day === day && Number(s.slot) === slot).map((s) => `${cellLabel(s, { showRoom: false })}\n(${ref.department(s.departmentId)?.short})`).join("\n") || "", { highlight: true });
  doc.fontSize(9).fillColor(MUTED).text(`Créneaux libres : ${occ.total - occ.occupied}. Taux = créneaux occupés / créneaux de la grille (${WEEK_DAYS.length} jours × ${gridOf(departmentId).slots.length} créneaux).`);
  footer(doc);
  doc.end();
});

/* ------------------------------ D-05 Volume horaire d'un enseignant -------- */

router.get("/editions/teacher/:id/load.pdf", requireRole("A2", "N1", "N2", "N3"), (req, res) => {
  const teacher = ref.teacher(req.params.id);
  if (!teacher) return res.status(404).json({ error: "Enseignant introuvable." });
  const own = req.user.role === "A2" && req.user.teacherId === teacher.id;
  if (!(own || teacher.departmentIds.some((d) => canEdit(req, d)))) return res.status(403).json({ error: "Édition non autorisée." });
  const departments = req.user.role === "N1" ? [req.user.departmentId] : teacher.departmentIds;
  trace(req, { action: "EDITION_D05", target: teacher.id, detail: `Volume horaire de ${teacher.name}.` });
  const doc = startPdf(res, `volume-${teacher.id}.pdf`, { landscape: false });
  header(doc, { title: `Volume horaire hebdomadaire — ${teacher.name}`, departmentId: departments[0], subtitle: `${teacher.grade} · ${teacher.type === "vacataire" ? "Vacataire" : "Permanent"}` });
  for (const departmentId of departments) {
    const load = teacherLoad(teacher.id, departmentId);
    const assignments = list("assignments").filter((a) => a.teacherId === teacher.id && a.departmentId === departmentId);
    doc.fontSize(11).fillColor(GREEN).text(ref.department(departmentId)?.name);
    doc.moveDown(0.3);
    table(doc, [{ label: "Matière", w: 170 }, { label: "Type", w: 50 }, { label: "Section / groupe", w: 150 }, { label: "Séances / sem.", w: 80, align: "right" }], assignments.map((a) => [ref.course(a.courseId)?.name, a.type, targetLabel(a.targetKind === "section" ? { sectionId: a.targetId } : { groupId: a.targetId }), a.weekly ?? 1]));
    const wTd = load.weightTD ?? 1;
    const wTp = load.weightTP ?? 1;
    doc.fontSize(9.5).fillColor(INK);
    doc.text(`Nb CM = ${load.counts.CM} · Nb TD = ${load.counts.TD} · Nb TP = ${load.counts.TP}`);
    doc.text(`Pondérations du département : TD = ${load.weightTD ?? "non saisie (1 par défaut)"}, TP = ${load.weightTP ?? "non saisie (1 par défaut)"}`);
    doc.text(`RG-15 : (${load.counts.CM} + ${load.counts.TD} × ${wTd} + ${load.counts.TP} × ${wTp}) × 1,5 h = ${load.hours} h / semaine`);
    doc.text(`Charge de référence (${teacher.grade}) : ${load.reference ?? "non saisie"}${load.delta !== null ? ` · écart ${load.delta > 0 ? "+" : ""}${load.delta} h (${load.status === "surcharge" ? "surcharge" : load.status === "sous_charge" ? "sous-charge" : "équilibre"})` : ""}`);
    doc.moveDown(0.8);
  }
  footer(doc);
  doc.end();
});

/* ------------------------------ V-08 Récapitulatif des charges ------------- */

router.get("/editions/workload.pdf", requireRole("N1", "N2", "N3"), (req, res) => {
  const departmentId = req.query.departmentId ?? req.user.departmentId;
  if (!canSeeDepartment(req.user, departmentId)) return res.status(403).json({ error: "Accès refusé (RG-03)." });
  const teachers = list("teachers").filter((t) => t.departmentIds.includes(departmentId));
  const courses = list("courses").filter((c) => c.departmentId === departmentId);
  trace(req, { action: "EDITION_V08", target: departmentId, detail: "Récapitulatif des charges." });
  const doc = startPdf(res, `charges-${departmentId}.pdf`);
  header(doc, { title: "Récapitulatif des charges par enseignant et par matière", departmentId, subtitle: "Volumes hebdomadaires (RG-15) — totaux identiques à l'affectation V-04" });
  const rows = teachers.map((t) => {
    const load = teacherLoad(t.id, departmentId);
    const perCourse = courses.map((c) => {
      const items = list("assignments").filter((a) => a.teacherId === t.id && a.courseId === c.id && a.departmentId === departmentId);
      return items.length ? items.map((a) => a.type).reduce((acc, type) => ({ ...acc, [type]: (acc[type] ?? 0) + 1 }), {}) : null;
    });
    return [t.name, t.grade, ...perCourse.map((p) => (p ? Object.entries(p).map(([k, v]) => `${v} ${k}`).join(" ") : "—")), `${load.hours} h`, load.reference ?? "—"];
  });
  table(doc, [{ label: "Enseignant", w: 120 }, { label: "Grade", w: 50 }, ...courses.map((c) => ({ label: c.name, w: 72 })), { label: "Total", w: 50, align: "right" }, { label: "Réf.", w: 40, align: "right" }], rows);
  const total = teachers.reduce((s, t) => s + teacherLoad(t.id, departmentId).hours, 0);
  doc.fontSize(9.5).fillColor(INK).text(`Volume total du département : ${Math.round(total * 100) / 100} h / semaine.`);
  footer(doc);
  doc.end();
});

/* ------------------------------ E-15 Export iCal --------------------------- */

router.get("/editions/ical", requireRole("A1", "A2"), (req, res) => {
  let sessions = list("datedSessions").filter((d) => !d.historique && d.status !== "annulee");
  if (req.user.role === "A2") sessions = sessions.filter((d) => (d.replacementTeacherId ?? d.teacherId) === req.user.teacherId);
  else {
    const student = studentOfUser(req.user);
    const debts = list("debtEnrollments").filter((d) => d.studentId === student?.id);
    sessions = sessions.filter((d) => groupIdsOf(d).includes(student?.groupId) || debts.some((x) => x.courseId === d.courseId && groupIdsOf(d).includes(x.groupId)));
  }
  const stamp = (date, time) => `${date.replaceAll("-", "")}T${time.replace(":", "")}00`;
  const esc = (v) => String(v ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//UBMA//PUI R2 Pedagogie//FR", "CALSCALE:GREGORIAN", "X-WR-TIMEZONE:Africa/Algiers"];
  for (const d of sessions) {
    lines.push("BEGIN:VEVENT", `UID:${d.id}@pui-r2.univ-annaba.dz`, `DTSTAMP:${stamp(d.date, d.start)}`, `DTSTART;TZID=Africa/Algiers:${stamp(d.date, d.start)}`, `DTEND;TZID=Africa/Algiers:${stamp(d.date, d.end)}`, `SUMMARY:${esc(`${ref.course(d.courseId)?.name} (${d.type})`)}`, `LOCATION:${esc(ref.room(d.roomId)?.code)}`, `DESCRIPTION:${esc(`${targetLabel(d)} — ${ref.teacher(d.replacementTeacherId ?? d.teacherId)?.name}`)}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="pui-r2-edt.ics"');
  res.send(lines.join("\r\n"));
});

/* ------------------------------ M6 Tableaux de bord ------------------------ */

/** Loi 18-07 : hors N1, la liste « au-delà du seuil » est anonymisée (indicateurs seulement). */
function anonymize(dashboard) {
  return {
    ...dashboard,
    absenteeism: {
      ...dashboard.absenteeism,
      beyond: dashboard.absenteeism.beyond.map(({ courseId, courseName, group, counted, threshold }) => ({ courseId, courseName, group, counted, threshold, anonymous: true })),
    },
  };
}

router.get("/dashboard/department", requireRole("N1", "N2", "N3"), (req, res) => {
  const departmentId = req.query.departmentId ?? req.user.departmentId;
  if (!canSeeDepartment(req.user, departmentId)) return res.status(403).json({ error: "Accès refusé (RG-03) : un chef ne voit que son département." });
  const dashboard = departmentDashboard(departmentId);
  res.json(req.user.role === "N1" ? dashboard : anonymize(dashboard));
});

router.get("/dashboard/faculty", requireRole("N2", "N3"), (req, res) => {
  const facultyId = req.user.role === "N2" ? req.user.facultyId : req.query.facultyId ?? "fac-1";
  const dashboard = facultyDashboard(facultyId);
  res.json({ ...dashboard, comparison: dashboard.comparison.map(anonymize) });
});

router.get("/dashboard/university", requireRole("N3"), (_req, res) => {
  res.json({ faculties: universityDashboard() });
});

/** Données agrégées accessibles au département (lecture des paramètres pour N2/N3). */
router.get("/dashboard/scope", requireRole("N1", "N2", "N3"), (req, res) => {
  res.json({ departments: visibleDepartmentIds(req.user).map((id) => ({ ...ref.department(id), settings: settingsOf(id) ?? null })) });
});

export default router;
export { find };
