import fs from "node:fs";
import path from "node:path";
import express from "express";
import { UPLOAD_DIR, find, insert, list, update } from "../../db.js";
import { requireAuth, requireRole } from "../../auth.js";
import { issueQrToken, verifyQrToken } from "../../qr.js";
import { justificatifUpload } from "../../upload.js";
import {
  dayNameOf,
  groupIdsOf,
  isoDate,
  justificationDeadline,
  now,
  ref,
  sessionStartDate,
  settingsOf,
  studentCounters,
  studentsBeyondThreshold,
  targetLabel,
} from "../engine.js";
import {
  canSeeDepartment,
  evaluateAlerts,
  headOf,
  isEnrolled,
  notify,
  ownDepartment,
  rosterOf,
  sessionTitle,
  studentOfUser,
  trace,
} from "../services.js";

const router = express.Router();
router.use(requireAuth);

function datedOr404(req, res) {
  const session = find("datedSessions", (d) => d.id === req.params.id);
  if (!session) {
    res.status(404).json({ error: "Séance datée introuvable." });
    return null;
  }
  return session;
}

/** Enseignant de la séance (ou remplaçant) ; N1 du département en lecture. */
function canRunRollCall(user, session) {
  return user.role === "A2" && (session.teacherId === user.teacherId || session.replacementTeacherId === user.teacherId) && !(session.replacementTeacherId && session.teacherId === user.teacherId);
}

function windowInfo(session) {
  const settings = settingsOf(session.departmentId);
  const start = sessionStartDate(session);
  const [eh, em] = session.end.split(":").map(Number);
  const end = new Date(start);
  end.setHours(eh, em, 0, 0);
  const scanUntil = new Date(start.getTime() + Number(settings?.callWindowMinutes ?? 15) * 60000);
  const current = now();
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    scanUntil: scanUntil.toISOString(),
    now: current.toISOString(),
    canOpen: current >= start && current <= end,
    scanOpen: current >= start && current <= scanUntil,
    beforeStart: current < start,
    afterEnd: current > end,
  };
}

function rollCallView(session) {
  const roster = rosterOf(session);
  const presences = list("presences").filter((p) => p.datedSessionId === session.id);
  const absences = list("studentAbsences").filter((a) => a.datedSessionId === session.id);
  return {
    session: {
      ...session,
      title: sessionTitle(session),
      courseName: ref.course(session.courseId)?.name,
      roomCode: ref.room(session.roomId)?.code,
      targetLabel: targetLabel(session),
      teacherName: ref.teacher(session.replacementTeacherId ?? session.teacherId)?.name,
    },
    window: windowInfo(session),
    roster: roster.map((student) => {
      const presence = presences.find((p) => p.studentId === student.id);
      const absence = absences.find((a) => a.studentId === student.id);
      return {
        id: student.id,
        matricule: student.matricule,
        name: student.name,
        debt: Boolean(student.debt),
        status: presence?.status ?? (absence ? "absent" : session.rollCall?.closedAt ? "absent" : "pending"),
        mode: presence?.mode ?? null,
        at: presence?.at ?? null,
      };
    }),
  };
}

/* ------------------------------ Séances de l'enseignant -------------------- */

router.get("/teacher/sessions", requireRole("A2"), (req, res) => {
  const from = req.query.from ?? isoDate(now());
  const to = req.query.to ?? from;
  const items = list("datedSessions")
    .filter((d) => !d.historique && d.date >= from && d.date <= to)
    .filter((d) => (d.replacementTeacherId ? d.replacementTeacherId === req.user.teacherId : d.teacherId === req.user.teacherId))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  res.json(items.map((d) => ({ ...d, title: sessionTitle(d), roomCode: ref.room(d.roomId)?.code, window: windowInfo(d), enrolled: rosterOf(d).length })));
});

/** Prochaine séance de l'enseignant (aide à la démo : « aller au début de la séance »). */
router.get("/teacher/next-session", requireRole("A2"), (req, res) => {
  const current = now();
  const next = list("datedSessions")
    .filter((d) => !d.historique && d.status === "prevue" && (d.replacementTeacherId ?? d.teacherId) === req.user.teacherId)
    .filter((d) => sessionStartDate(d).getTime() + 15 * 60000 > current.getTime())
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))[0];
  res.json(next ? { ...next, title: sessionTitle(next), startIso: sessionStartDate(next).toISOString() } : null);
});

/* ------------------------------ P-01 à P-03 Appel -------------------------- */

router.get("/rollcall/:id", requireRole("A2", "N1"), (req, res) => {
  const session = datedOr404(req, res);
  if (!session) return;
  if (req.user.role === "N1" ? session.departmentId !== req.user.departmentId : !canRunRollCall(req.user, session)) {
    return res.status(403).json({ error: "Accès refusé à cet appel." });
  }
  res.json(rollCallView(session));
});

router.post("/rollcall/:id/open", requireRole("A2"), (req, res) => {
  const session = datedOr404(req, res);
  if (!session) return;
  if (!canRunRollCall(req.user, session)) return res.status(403).json({ error: "Seul l'enseignant de la séance ouvre l'appel." });
  if (["annulee", "remplacee"].includes(session.status) && !session.replacementTeacherId) {
    return res.status(409).json({ error: "Séance annulée : l'appel ne peut pas être ouvert." });
  }
  if (session.rollCall?.closedAt) return res.status(409).json({ error: "Appel déjà clôturé." });
  if (session.rollCall?.openedAt) return res.json(rollCallView(session));
  const window = windowInfo(session);
  if (!window.canOpen) {
    return res.status(409).json({ error: window.beforeStart ? "RG-09 : l'appel s'ouvre au début de la séance." : "RG-09 : la séance est terminée." });
  }
  const updated = update("datedSessions", session.id, {
    rollCall: { openedAt: now().toISOString(), closedAt: null, openedBy: req.user.teacherId },
    status: session.status === "absent_presume" ? "absent_presume" : "en_cours",
  });
  res.json(rollCallView(updated));
});

/** RG-10 : code renouvelé toutes les 20 s ; tout code précédent est révoqué. */
router.get("/rollcall/:id/qr", requireRole("A2"), (req, res) => {
  const session = datedOr404(req, res);
  if (!session) return;
  if (!canRunRollCall(req.user, session)) return res.status(403).json({ error: "Accès refusé." });
  if (!session.rollCall?.openedAt || session.rollCall?.closedAt) return res.status(409).json({ error: "L'appel n'est pas ouvert." });
  const window = windowInfo(session);
  if (!window.scanOpen) return res.status(409).json({ error: "RG-09 : la fenêtre de scan (+15 min) est dépassée. Corrigez manuellement puis clôturez." });
  const record = issueQrToken(`ds:${session.id}`);
  res.json({ code: `R2:${session.id}:${record.token}`, token: record.token, expiresAt: record.expiresAt, ttlSeconds: record.ttlSeconds, scanUntil: window.scanUntil });
});

router.post("/rollcall/scan", requireRole("A1"), (req, res) => {
  const student = studentOfUser(req.user);
  if (!student) return res.status(403).json({ error: "Profil étudiant introuvable." });
  const raw = String(req.body?.code ?? "").trim();
  const match = /^R2:([^:]+):([A-Fa-f0-9]{12}\.[A-Fa-f0-9]{16})$/.exec(raw);
  if (!match) return res.status(400).json({ error: "Code QR invalide." });
  const [, sessionId, token] = match;
  const verdict = verifyQrToken(token);
  if (!verdict.ok) return res.status(verdict.code === "EXPIRED" ? 410 : 400).json({ error: verdict.error });
  if (verdict.record.sessionId !== `ds:${sessionId}`) return res.status(400).json({ error: "Code QR non lié à cette séance." });
  const session = find("datedSessions", (d) => d.id === sessionId);
  if (!session?.rollCall?.openedAt) return res.status(409).json({ error: "L'appel n'est pas ouvert." });
  if (session.rollCall.closedAt) return res.status(409).json({ error: "Appel clôturé : scan refusé." });
  if (!windowInfo(session).scanOpen) return res.status(409).json({ error: "RG-09 : la fenêtre de scan (+15 min après le début) est dépassée." });
  if (!isEnrolled(session, student.id)) {
    return res.status(403).json({ error: "RG-10 : vous n'êtes pas inscrit(e) à cette séance (groupe ou inscription individuelle)." });
  }
  const already = list("presences").find((p) => p.datedSessionId === session.id && p.studentId === student.id);
  if (already) return res.status(409).json({ error: "RG-10 : présence déjà enregistrée pour cette séance (un seul scan)." });
  const presence = insert("presences", { datedSessionId: session.id, studentId: student.id, status: "present", mode: "qr", at: now().toISOString() });
  res.status(201).json({ ok: true, presence, session: sessionTitle(session) });
});

router.post("/rollcall/:id/mark", requireRole("A2"), (req, res) => {
  const session = datedOr404(req, res);
  if (!session) return;
  if (!canRunRollCall(req.user, session)) return res.status(403).json({ error: "Accès refusé." });
  const { studentId, status, reason } = req.body ?? {};
  if (!["present", "absent"].includes(status)) return res.status(400).json({ error: "Statut invalide." });
  if (!session.rollCall?.openedAt) return res.status(409).json({ error: "Ouvrez d'abord l'appel." });
  if (!isEnrolled(session, studentId)) return res.status(400).json({ error: "Étudiant non inscrit à la séance." });
  const closed = Boolean(session.rollCall.closedAt);
  if (closed && !String(reason ?? "").trim()) return res.status(400).json({ error: "P-03 : une correction après clôture exige un motif (RG-16)." });
  const existing = list("presences").find((p) => p.datedSessionId === session.id && p.studentId === studentId);
  const before = existing?.status ?? (closed ? "absent" : "pending");
  const record = { datedSessionId: session.id, studentId, status, mode: closed ? "correction" : "web", at: now().toISOString() };
  if (existing) update("presences", existing.id, record);
  else insert("presences", record);
  if (closed) {
    const absence = list("studentAbsences").find((a) => a.datedSessionId === session.id && a.studentId === studentId);
    if (status === "present" && absence) {
      update("studentAbsences", absence.id, { status: "annulee_correction" });
    } else if (status === "absent" && !absence) {
      insert("studentAbsences", { studentId, departmentId: session.departmentId, courseId: session.courseId, type: session.type, datedSessionId: session.id, date: session.date, status: "non_justifiee", justificationId: null });
    } else if (status === "absent" && absence?.status === "annulee_correction") {
      update("studentAbsences", absence.id, { status: "non_justifiee" });
    }
    trace(req, { action: "ROLLCALL_CORRECTION", target: `${session.id}:${studentId}`, before, after: status, reason, detail: `Correction d'appel (${sessionTitle(session)}, ${session.date}).` });
    evaluateAlerts([studentId]);
  }
  res.json(rollCallView(find("datedSessions", (d) => d.id === session.id)));
});

router.post("/rollcall/:id/close", requireRole("A2"), (req, res) => {
  const session = datedOr404(req, res);
  if (!session) return;
  if (!canRunRollCall(req.user, session)) return res.status(403).json({ error: "Accès refusé." });
  if (!session.rollCall?.openedAt) return res.status(409).json({ error: "L'appel n'est pas ouvert." });
  if (session.rollCall.closedAt) return res.status(409).json({ error: "Appel déjà clôturé." });
  const roster = rosterOf(session);
  const presentIds = new Set(list("presences").filter((p) => p.datedSessionId === session.id && p.status === "present").map((p) => p.studentId));
  const absents = roster.filter((s) => !presentIds.has(s.id));
  for (const student of absents) {
    if (!list("presences").some((p) => p.datedSessionId === session.id && p.studentId === student.id)) {
      insert("presences", { datedSessionId: session.id, studentId: student.id, status: "absent", mode: "cloture", at: now().toISOString() });
    }
    insert("studentAbsences", {
      studentId: student.id,
      departmentId: session.departmentId,
      courseId: session.courseId,
      type: session.type,
      datedSessionId: session.id,
      date: session.date,
      status: "non_justifiee",
      justificationId: null,
    });
  }
  const updated = update("datedSessions", session.id, {
    rollCall: { ...session.rollCall, closedAt: now().toISOString(), closedBy: req.user.teacherId },
    status: session.status === "absent_presume" ? "absent_presume" : "effectuee",
    enrolledCount: roster.length,
  });
  // P-05 / P-06 : préavis et alertes à la clôture qui fait atteindre ou dépasser le seuil.
  const alerts = evaluateAlerts(absents.map((s) => s.id));
  res.json({ ...rollCallView(updated), absents: absents.length, alerts });
});

/* ------------------------------ P-04 Compteurs ----------------------------- */

router.get("/absences/mine", requireRole("A1"), (req, res) => {
  const student = studentOfUser(req.user);
  if (!student) return res.json({ counters: [], absences: [] });
  const days = Number(settingsOf(student.departmentId)?.justificationDays ?? 3);
  const today = isoDate(now());
  const absences = list("studentAbsences")
    .filter((a) => a.studentId === student.id && a.status !== "annulee_correction")
    .map((a) => {
      const deadline = justificationDeadline(a.date, days);
      const justification = a.justificationId ? find("justifications", (j) => j.id === a.justificationId) : null;
      return {
        ...a,
        courseName: ref.course(a.courseId)?.name,
        deadline,
        canJustify: a.status === "non_justifiee" && today <= deadline && (!justification || justification.status === "refusee"),
        justificationStatus: justification?.status ?? null,
        justificationReason: justification?.reason ?? null,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  res.json({ counters: studentCounters(student.id), absences, threshold: settingsOf(student.departmentId)?.absenceThreshold ?? 5 });
});

router.get("/absences/department", requireRole("N1", "N2", "N3"), (req, res) => {
  const departmentId = req.query.departmentId ?? req.user.departmentId;
  if (!canSeeDepartment(req.user, departmentId)) return res.status(403).json({ error: "Accès refusé (RG-03)." });
  const students = list("students").filter((s) => s.departmentId === departmentId);
  const withAbsences = new Set(list("studentAbsences").filter((a) => a.departmentId === departmentId).map((a) => a.studentId));
  const detail = req.user.role === "N1";
  res.json({
    beyond: studentsBeyondThreshold(departmentId),
    threshold: settingsOf(departmentId)?.absenceThreshold ?? 5,
    // N2 / N3 : indicateurs agrégés ; le détail nominatif reste au N1 (loi 18-07).
    students: detail
      ? students.filter((s) => withAbsences.has(s.id)).map((s) => ({ id: s.id, name: s.name, matricule: s.matricule, group: targetLabel({ groupId: s.groupId }), counters: studentCounters(s.id) }))
      : [],
  });
});

/* ------------------------------ P-07 Justificatifs ------------------------- */

router.post("/justifications", requireRole("A1"), justificatifUpload.single("file", { required: true }), (req, res) => {
  const student = studentOfUser(req.user);
  const ids = String(req.body?.absenceIds ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const fail = (status, error) => {
    justificatifUpload.discard(req.file);
    return res.status(status).json({ error });
  };
  if (!student) return fail(403, "Profil étudiant introuvable.");
  if (ids.length === 0) return fail(400, "Sélectionnez au moins une absence.");
  const days = Number(settingsOf(student.departmentId)?.justificationDays ?? 3);
  const today = isoDate(now());
  const absences = ids.map((id) => find("studentAbsences", (a) => a.id === id));
  for (const absence of absences) {
    if (!absence || absence.studentId !== student.id) return fail(404, "Absence introuvable.");
    if (absence.status !== "non_justifiee") return fail(409, "Absence déjà justifiée.");
    if (today > justificationDeadline(absence.date, days)) return fail(409, `RG-13 : délai de ${days} jours ouvrés dépassé pour l'absence du ${absence.date}.`);
    const pending = absence.justificationId && find("justifications", (j) => j.id === absence.justificationId && j.status === "en_attente");
    if (pending) return fail(409, "Un justificatif est déjà en attente pour cette absence.");
  }
  const justification = insert("justifications", {
    studentId: student.id,
    departmentId: student.departmentId,
    absenceIds: ids,
    note: String(req.body?.note ?? "").slice(0, 1000),
    file: { storedFileName: req.file.filename, fileName: req.file.originalname, size: req.file.size, mimeType: req.file.mimetype },
    status: "en_attente",
    submittedAt: now().toISOString(),
    reason: null,
    decidedBy: null,
    decidedAt: null,
  });
  ids.forEach((id) => update("studentAbsences", id, { justificationId: justification.id }));
  notify({
    kind: "justificatif_depose",
    title: "Justificatif déposé",
    message: `${student.name} (${student.matricule}) a déposé un justificatif pour ${ids.length} absence(s).`,
    audience: { deptRoles: [headOf(student.departmentId)] },
    link: { tab: "presences", justificationId: justification.id },
  });
  res.status(201).json(justification);
});

function justificationView(j) {
  const student = ref.student(j.studentId);
  return {
    ...j,
    studentName: student?.name,
    matricule: student?.matricule,
    group: targetLabel({ groupId: student?.groupId }),
    absences: j.absenceIds.map((id) => {
      const a = find("studentAbsences", (x) => x.id === id);
      return a ? { id: a.id, date: a.date, type: a.type, courseName: ref.course(a.courseId)?.name, status: a.status } : null;
    }).filter(Boolean),
  };
}

/** Loi 18-07 : seuls l'étudiant concerné et le N1 de son département. */
router.get("/justifications", requireRole("A1", "N1"), (req, res) => {
  if (req.user.role === "A1") {
    const student = studentOfUser(req.user);
    return res.json(list("justifications").filter((j) => j.studentId === student?.id).map(justificationView));
  }
  res.json(list("justifications").filter((j) => j.departmentId === req.user.departmentId).map(justificationView));
});

router.get("/justifications/:id/file", requireRole("A1", "N1"), (req, res) => {
  const j = find("justifications", (x) => x.id === req.params.id);
  if (!j) return res.status(404).json({ error: "Justificatif introuvable." });
  const allowed = req.user.role === "A1" ? j.studentId === req.user.studentId : j.departmentId === req.user.departmentId;
  if (!allowed) return res.status(403).json({ error: "Accès refusé (loi 18-07) : pièce réservée à l'étudiant et à son chef de département." });
  const filePath = path.join(UPLOAD_DIR, path.basename(j.file.storedFileName));
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: "Fichier introuvable." });
  res.download(filePath, j.file.fileName);
});

router.post("/justifications/:id/decide", requireRole("N1"), (req, res) => {
  const j = find("justifications", (x) => x.id === req.params.id);
  if (!j) return res.status(404).json({ error: "Justificatif introuvable." });
  if (!ownDepartment(req, res, j.departmentId)) return;
  if (j.status !== "en_attente") return res.status(409).json({ error: "Justificatif déjà traité." });
  const { decision, reason } = req.body ?? {};
  if (!["acceptee", "refusee"].includes(decision)) return res.status(400).json({ error: "Décision invalide." });
  if (decision === "refusee" && !String(reason ?? "").trim()) return res.status(400).json({ error: "Un motif est obligatoire en cas de refus." });
  const before = { ...j };
  const updated = update("justifications", j.id, { status: decision, reason: reason ?? null, decidedBy: req.user.matricule, decidedAt: now().toISOString() });
  if (decision === "acceptee") j.absenceIds.forEach((id) => update("studentAbsences", id, { status: "justifiee" }));
  trace(req, { action: "JUSTIFICATION_DECISION", target: j.id, before: { status: before.status }, after: { status: decision }, reason });
  const student = ref.student(j.studentId);
  const counters = studentCounters(j.studentId);
  notify({
    kind: decision === "acceptee" ? "justificatif_accepte" : "justificatif_refuse",
    title: decision === "acceptee" ? "Justificatif accepté" : "Justificatif refusé",
    message: decision === "acceptee"
      ? `Votre justificatif (${j.absenceIds.length} absence(s)) est accepté : votre compteur est recalculé.`
      : `Votre justificatif est refusé. Motif : ${reason}.`,
    audience: { studentIds: [j.studentId] },
    link: { tab: "absences" },
  });
  res.json({ justification: justificationView(updated), counters, student: student?.name });
});

/* ------------------------------ M3 Absences des enseignants ---------------- */

function teacherAbsenceView(a) {
  const session = find("datedSessions", (d) => d.id === a.datedSessionId);
  return {
    ...a,
    teacherName: ref.teacher(a.teacherId)?.name,
    session: session ? { ...session, title: sessionTitle(session), roomCode: ref.room(session.roomId)?.code, replacementName: ref.teacher(session.replacementTeacherId)?.name ?? null } : null,
    decidedByName: a.decidedBy ? list("users").find((u) => u.matricule === a.decidedBy)?.name : null,
  };
}

router.get("/teacher-absences", requireRole("A2", "N1", "N2", "N3"), (req, res) => {
  let items = list("teacherAbsences");
  if (req.user.role === "A2") items = items.filter((a) => a.teacherId === req.user.teacherId);
  else items = items.filter((a) => canSeeDepartment(req.user, a.departmentId));
  if (req.query.departmentId) items = items.filter((a) => a.departmentId === req.query.departmentId);
  items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  res.json(items.map(teacherAbsenceView));
});

/** AE-01 : déclaration préalable (séances, motif, pièce jointe facultative). */
router.post("/teacher-absences", requireRole("A2"), justificatifUpload.single("file"), (req, res) => {
  const ids = String(req.body?.datedSessionIds ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const reason = String(req.body?.reason ?? "").trim();
  const fail = (status, error) => {
    justificatifUpload.discard(req.file);
    return res.status(status).json({ error });
  };
  if (ids.length === 0) return fail(400, "Sélectionnez au moins une séance.");
  if (!reason) return fail(400, "Le motif est obligatoire.");
  const sessions = ids.map((id) => find("datedSessions", (d) => d.id === id));
  for (const session of sessions) {
    if (!session || session.teacherId !== req.user.teacherId) return fail(404, "Séance introuvable.");
    if (session.rollCall?.openedAt || session.status !== "prevue") return fail(409, `La séance du ${session.date} n'est plus déclarable.`);
  }
  const created = sessions.map((session) => {
    update("datedSessions", session.id, { status: "annulee" });
    const absence = insert("teacherAbsences", {
      datedSessionId: session.id,
      teacherId: req.user.teacherId,
      departmentId: session.departmentId,
      origin: "declaree",
      reason,
      file: req.file ? { storedFileName: req.file.filename, fileName: req.file.originalname } : null,
      status: "declaree",
      decidedBy: null,
      decidedAt: null,
      regularization: null,
      makeup: null,
      createdAt: now().toISOString(),
    });
    const label = `${sessionTitle(session)}, ${session.date} ${session.start}`;
    notify({ kind: "absence_enseignant", title: "Absence d'enseignant déclarée", message: `${ref.teacher(session.teacherId)?.name} — ${label}. Motif : ${reason}.`, audience: { deptRoles: [headOf(session.departmentId)] }, link: { tab: "absences-enseignants", id: absence.id } });
    notify({ kind: "seance_annulee", title: "Séance annulée", message: `${label} : absence de l'enseignant.`, audience: { groupIds: groupIdsOf(session) }, link: { tab: "edt" } });
    return absence;
  });
  res.status(201).json(created.map(teacherAbsenceView));
});

/** AE-03 : régularisation par l'enseignant (retard, oubli d'appel, motif). */
router.post("/teacher-absences/:id/regularize", requireRole("A2"), (req, res) => {
  const absence = find("teacherAbsences", (a) => a.id === req.params.id);
  if (!absence || absence.teacherId !== req.user.teacherId) return res.status(404).json({ error: "Absence introuvable." });
  if (!["presumee"].includes(absence.status)) return res.status(409).json({ error: "Seule une absence présumée se régularise." });
  const { kind, reason } = req.body ?? {};
  if (!["retard", "oubli", "autre"].includes(kind) || !String(reason ?? "").trim()) return res.status(400).json({ error: "Nature et motif obligatoires." });
  const updated = update("teacherAbsences", absence.id, { regularization: { kind, reason, at: now().toISOString() } });
  notify({ kind: "absence_regularisee", title: "Régularisation d'absence à examiner", message: `${ref.teacher(absence.teacherId)?.name} : ${kind === "retard" ? "retard" : kind === "oubli" ? "oubli d'appel" : "autre"} — ${reason}.`, audience: { deptRoles: [headOf(absence.departmentId)] }, link: { tab: "absences-enseignants", id: absence.id } });
  res.json(teacherAbsenceView(updated));
});

/** AE-03 / W3-4 : le chef confirme ou lève l'absence ; statut final et auteur tracés. */
router.post("/teacher-absences/:id/decide", requireRole("N1"), (req, res) => {
  const absence = find("teacherAbsences", (a) => a.id === req.params.id);
  if (!absence) return res.status(404).json({ error: "Absence introuvable." });
  if (!ownDepartment(req, res, absence.departmentId)) return;
  if (["confirmee", "levee"].includes(absence.status)) return res.status(409).json({ error: "Décision déjà prise." });
  const { decision, reason } = req.body ?? {};
  if (!["confirmee", "levee"].includes(decision)) return res.status(400).json({ error: "Décision invalide." });
  const session = find("datedSessions", (d) => d.id === absence.datedSessionId);
  const patch = { status: decision, decidedBy: req.user.matricule, decidedAt: now().toISOString(), decisionReason: reason ?? null };
  if (decision === "confirmee") patch.makeup = { status: "a_rattraper" };
  const updated = update("teacherAbsences", absence.id, patch);
  if (session) update("datedSessions", session.id, { status: decision === "confirmee" ? "annulee" : session.rollCall?.closedAt ? "effectuee" : "prevue" });
  trace(req, { action: "TEACHER_ABSENCE_DECISION", target: absence.id, before: { status: absence.status }, after: { status: decision }, reason });
  notify({ kind: "absence_decision", title: decision === "confirmee" ? "Absence confirmée" : "Absence levée", message: `${session ? sessionTitle(session) : "Séance"} du ${session?.date ?? "?"} : absence ${decision === "confirmee" ? "confirmée (séance à rattraper)" : "levée"}.`, audience: { teacherIds: [absence.teacherId] } });
  res.json(teacherAbsenceView(updated));
});

/** AE-06 (bonus) : enseignants de la même matière libres sur ce créneau. */
router.get("/teacher-absences/:id/replacements", requireRole("N1"), (req, res) => {
  const absence = find("teacherAbsences", (a) => a.id === req.params.id);
  if (!absence || !ownDepartment(req, res, absence.departmentId)) return;
  const session = find("datedSessions", (d) => d.id === absence.datedSessionId);
  if (!session) return res.status(404).json({ error: "Séance introuvable." });
  const sameCourse = new Set(list("assignments").filter((a) => a.courseId === session.courseId).map((a) => a.teacherId));
  list("templateSessions").filter((s) => s.courseId === session.courseId).forEach((s) => sameCourse.add(s.teacherId));
  const candidates = [...sameCourse]
    .filter((id) => id !== absence.teacherId)
    .map((id) => ref.teacher(id))
    .filter(Boolean)
    .filter((t) => !list("datedSessions").some((d) => d.date === session.date && Number(d.slot) === Number(session.slot) && (d.replacementTeacherId ?? d.teacherId) === t.id && d.status !== "annulee"));
  res.json(candidates.map((t) => ({ id: t.id, name: t.name, grade: t.grade, type: t.type })));
});

router.post("/teacher-absences/:id/replace", requireRole("N1"), (req, res) => {
  const absence = find("teacherAbsences", (a) => a.id === req.params.id);
  if (!absence || !ownDepartment(req, res, absence.departmentId)) return;
  const session = find("datedSessions", (d) => d.id === absence.datedSessionId);
  const teacher = ref.teacher(req.body?.teacherId);
  if (!session || !teacher) return res.status(400).json({ error: "Remplaçant invalide." });
  const busy = list("datedSessions").some((d) => d.id !== session.id && d.date === session.date && Number(d.slot) === Number(session.slot) && (d.replacementTeacherId ?? d.teacherId) === teacher.id && d.status !== "annulee");
  if (busy) return res.status(409).json({ error: `RG-04 — ${teacher.name} a déjà une séance sur ce créneau.` });
  update("datedSessions", session.id, { replacementTeacherId: teacher.id, status: "remplacee", rollCall: null });
  const updated = update("teacherAbsences", absence.id, { status: absence.status === "presumee" || absence.status === "declaree" ? "confirmee" : absence.status, makeup: { status: "remplacee", replacementTeacherId: teacher.id }, decidedBy: req.user.matricule, decidedAt: now().toISOString() });
  trace(req, { action: "TEACHER_REPLACEMENT", target: absence.id, after: { replacementTeacherId: teacher.id } });
  notify({ kind: "remplacant_designe", title: "Remplaçant désigné", message: `Vous remplacez ${ref.teacher(absence.teacherId)?.name} : ${sessionTitle(session)}, ${session.date} ${session.start}.`, audience: { teacherIds: [teacher.id] } });
  notify({ kind: "remplacant_designe", title: "Séance assurée par un remplaçant", message: `${sessionTitle(session)}, ${session.date} ${session.start} : assurée par ${teacher.name}.`, audience: { groupIds: groupIdsOf(session) }, link: { tab: "edt" } });
  res.json(teacherAbsenceView(updated));
});

export default router;
export { dayNameOf };
