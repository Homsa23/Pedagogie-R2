import express from "express";
import fs from "node:fs";
import path from "node:path";
import {
  find,
  filter,
  insert,
  list,
  update,
  UPLOAD_DIR,
} from "../db.js";
import { ALL_ROLES, requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import {
  createNotification,
  frDate,
  frDateToIso,
  normalizeSize,
  slotRangeLabel,
} from "../helpers.js";
import { issueQrToken, verifyQrToken, QR_TTL_SECONDS } from "../qr.js";
import { justificatifUpload } from "../upload.js";
import { recordRollCall } from "./teacherAbsences.js";
import { now as clockNow } from "../clock.js";
import { localIsoDate } from "../analytics.js";

const router = express.Router();

/** États depuis lesquels un justificatif peut être (re)déposé. */
const JUSTIFIABLE_STATUSES = new Set(["non_justifiee", "refusee"]);

function getSession(id) {
  return find("sessions", (item) => item.id === id);
}

function teacherOwnsSession(user, session) {
  return user.role === "N1" || session.teacher === user.name;
}

/** Date (AAAA-MM-JJ) de l'appel en cours : les séances de l'EDT reviennent chaque semaine. */
function today() {
  return localIsoDate(clockNow());
}

/** Date d'un appel ; les anciens enregistrements sans date prennent celle de leur création. */
function attendanceDate(item) {
  return item.date ?? (item.createdAt ? localIsoDate(new Date(item.createdAt)) : null);
}

/** Date ISO d'une absence (anciens enregistrements : date française « 01 déc. 2026 »). */
export function absenceIsoDate(item) {
  return item.isoDate ?? frDateToIso(item.date);
}

/** Appel d'une séance pour un jour donné (un appel par séance et par date). */
function getAttendance(sessionId, date = today()) {
  return find("attendance", (item) => item.sessionId === sessionId && attendanceDate(item) === date) ?? null;
}

function upsertAttendance(sessionId, date = today()) {
  const existing = getAttendance(sessionId, date);
  if (existing) return existing;
  return insert("attendance", {
    sessionId,
    date,
    records: {},
    closedAt: null,
    createdAt: new Date().toISOString(),
  });
}

function rosterForGroup(group) {
  return list("users").filter(
    (item) => item.role === "A1" && item.group === group,
  );
}

function thresholdValue() {
  const entry = find("meta", (item) => item.key === "absenceThreshold");
  return Number(entry?.value ?? 3);
}

function evaluateModuleAlert(matricule) {
  const records = filter(
    "absences",
    (item) =>
      item.studentMatricule === matricule && item.status !== "justifiee",
  );
  const byModule = new Map();
  records.forEach((record) => {
    byModule.set(record.module, (byModule.get(record.module) ?? 0) + 1);
  });
  const alerts = [];
  byModule.forEach((count, module) => {
    const meta = find("modules", (item) => item.name === module);
    const total = meta?.totalSessions ?? 12;
    const rate = Math.min(100, Math.round((count / total) * 100));
    if (count >= thresholdValue() || rate >= 20) {
      alerts.push({ module, count, rate });
    }
  });
  return alerts;
}

/* -------------------------------------------------------------------------- */
/*  QR code dynamique (M2)                                                    */
/* -------------------------------------------------------------------------- */

router.post(
  "/attendance/sessions/:sessionId/qr",
  requireAuth,
  requireRole("A2", "N1"),
  (req, res) => {
    const session = getSession(req.params.sessionId);
    if (!session) return res.status(404).json({ error: "Séance introuvable." });
    if (!teacherOwnsSession(req.user, session)) {
      return res
        .status(403)
        .json({ error: "Cette séance n'est pas assignée à cet enseignant." });
    }
    const attendance = getAttendance(session.id);
    if (attendance?.closedAt) {
      return res.status(409).json({ error: "L'appel de cette séance est clôturé." });
    }
    const record = issueQrToken(session.id);
    recordRollCall(session.id, clockNow());
    recordAudit({
      req,
      action: "ATTENDANCE_QR_ISSUE",
      target: session.id,
      detail: `Émission d'un QR signé (${QR_TTL_SECONDS} s) pour ${session.module}.`,
    });
    res.json({
      sessionId: session.id,
      token: record.token,
      expiresAt: record.expiresAt,
      ttlSeconds: record.ttlSeconds,
      qrPayload: `${session.id.toUpperCase()}-${record.token}`,
    });
  },
);

router.post(
  "/attendance/scan",
  requireAuth,
  requireRole("A1"),
  (req, res) => {
    const raw = String(req.body?.code ?? req.body?.token ?? "").trim();
    if (!raw) {
      return res.status(400).json({ error: "Veuillez saisir un code QR." });
    }
    const parts = raw.includes("|") ? raw.split("|") : raw.split("-");
    const token = parts[parts.length - 1];

    // 1) Jeton signé valide et non expiré.
    const verified = verifyQrToken(token);
    if (!verified.ok) {
      // 410 Gone pour un jeton expiré, 400 pour un jeton invalide/falsifié/révoqué.
      return res
        .status(verified.code === "EXPIRED" ? 410 : 400)
        .json({ error: verified.error, code: verified.code });
    }

    const session = getSession(verified.record.sessionId);
    if (!session) return res.status(404).json({ error: "Séance introuvable." });

    // Le préfixe éventuel du QR (PUI-R2|ses-1|… ou SES-1-…) doit désigner la même séance.
    const claimedSessionId = raw.includes("|")
      ? parts.length >= 3
        ? parts[parts.length - 2]
        : null
      : parts.length >= 3
        ? parts.slice(0, -1).join("-")
        : null;
    if (
      claimedSessionId &&
      claimedSessionId.toLowerCase() !== session.id.toLowerCase()
    ) {
      return res.status(400).json({ error: "Code QR invalide pour cette séance." });
    }

    // 2) Appel non clôturé.
    const attendance = getAttendance(session.id);
    if (attendance?.closedAt) {
      return res.status(409).json({ error: "L'appel pour cette séance est déjà clôturé." });
    }

    // 3) Droit d'assister à la séance : même promotion et même groupe.
    if (!req.user.group || !req.user.promo) {
      return res.status(403).json({
        error: "Scan refusé : votre compte n'est inscrit dans aucun groupe pédagogique.",
      });
    }
    if (session.promo !== req.user.promo) {
      return res.status(403).json({
        error: `Scan refusé : cette séance est réservée à la promotion ${session.promo} (vous êtes inscrit en ${req.user.promo}).`,
      });
    }
    if (session.group !== req.user.group) {
      return res.status(403).json({
        error: `Scan refusé (P-02) : cette séance est réservée au ${session.group} (vous appartenez au ${req.user.group}).`,
      });
    }
    const enrolled = rosterForGroup(session.group).some(
      (student) => student.id === req.user.id,
    );
    if (!enrolled) {
      return res.status(403).json({
        error: "Scan refusé : vous n'êtes pas inscrit dans la liste de ce groupe.",
      });
    }

    const record = upsertAttendance(session.id);
    const alreadyPresent =
      record.records?.[req.user.id] === "present" ||
      record.records?.[req.user.matricule] === "present";
    if (alreadyPresent) {
      return res.json({
        ok: true,
        alreadyRecorded: true,
        session,
        message: `Votre présence est déjà enregistrée pour ${session.module} (${session.type} · ${session.group}).`,
      });
    }
    const records = { ...(record.records ?? {}) };
    records[req.user.id] = "present";
    records[req.user.matricule] = "present";
    update("attendance", record.id, { records });

    recordAudit({
      req,
      action: "ATTENDANCE_SCAN",
      target: session.id,
      detail: `Présence QR validée pour ${req.user.name} (${session.module}).`,
    });

    res.json({
      ok: true,
      session,
      message: `Présence enregistrée par QR Code pour ${session.module} (${session.type} · ${session.group}).`,
    });
  },
);

router.get(
  "/attendance/sessions/:sessionId",
  requireAuth,
  requireRole("A2", "N1"),
  (req, res) => {
    const session = getSession(req.params.sessionId);
    if (!session) return res.status(404).json({ error: "Séance introuvable." });
    if (!teacherOwnsSession(req.user, session)) {
      return res.status(403).json({ error: "Accès refusé à cette séance." });
    }
    const attendance = getAttendance(session.id);
    const roster = rosterForGroup(session.group);
    const records = attendance?.records ?? {};
    res.json({
      session,
      date: today(),
      closedAt: attendance?.closedAt ?? null,
      roster: roster.map((student) => ({
        id: student.id,
        matricule: student.matricule,
        name: student.name,
        status:
          records[student.id] ?? records[student.matricule] ?? "pending",
      })),
    });
  },
);

router.post(
  "/attendance/sessions/:sessionId/mark",
  requireAuth,
  requireRole("A2", "N1"),
  (req, res) => {
    const session = getSession(req.params.sessionId);
    if (!session) return res.status(404).json({ error: "Séance introuvable." });
    if (!teacherOwnsSession(req.user, session)) {
      return res.status(403).json({ error: "Accès refusé à cette séance." });
    }
    const attendance = getAttendance(session.id);
    if (attendance?.closedAt) {
      return res.status(409).json({ error: "L'appel est déjà clôturé." });
    }
    const { studentId, status } = req.body ?? {};
    if (!["present", "absent", "pending"].includes(status)) {
      return res.status(400).json({ error: "Statut invalide." });
    }
    const student = find(
      "users",
      (item) =>
        String(item.id) === String(studentId) ||
        item.matricule === String(studentId),
    );
    if (!student) return res.status(404).json({ error: "Étudiant introuvable." });
    recordRollCall(session.id, clockNow());
    const record = upsertAttendance(session.id);
    const records = { ...(record.records ?? {}) };
    records[student.id] = status;
    records[student.matricule] = status;
    const updated = update("attendance", record.id, { records });
    res.json({ ok: true, attendance: updated });
  },
);

router.post(
  "/attendance/sessions/:sessionId/close",
  requireAuth,
  requireRole("A2", "N1"),
  (req, res) => {
    const session = getSession(req.params.sessionId);
    if (!session) return res.status(404).json({ error: "Séance introuvable." });
    if (!teacherOwnsSession(req.user, session)) {
      return res.status(403).json({ error: "Accès refusé à cette séance." });
    }
    const existing = getAttendance(session.id);
    if (existing?.closedAt) {
      return res.json({
        ok: true,
        alreadyClosed: true,
        absents: existing.absents ?? 0,
        alerts: [],
      });
    }

    recordRollCall(session.id, clockNow());
    const record = existing ?? upsertAttendance(session.id);
    const provided = req.body?.records ?? {};
    const roster = rosterForGroup(session.group);
    const records = { ...(record.records ?? {}) };
    const absentStudents = [];

    roster.forEach((student) => {
      const status =
        provided[student.id] ??
        provided[student.matricule] ??
        records[student.id] ??
        records[student.matricule] ??
        "absent";
      const normalized = status === "present" ? "present" : "absent";
      records[student.id] = normalized;
      records[student.matricule] = normalized;
      if (normalized === "absent") absentStudents.push(student);
    });

    // Une absence par étudiant, par séance ET par date : la même séance
    // hebdomadaire manquée deux semaines de suite compte deux absences.
    const day = attendanceDate(record) ?? today();
    const dayDate = new Date(`${day}T12:00:00`);
    const createdAbsences = [];
    absentStudents.forEach((student) => {
      const already = find(
        "absences",
        (item) =>
          item.sessionId === session.id &&
          item.studentMatricule === student.matricule &&
          absenceIsoDate(item) === day,
      );
      if (already) return;
      createdAbsences.push(
        insert("absences", {
          studentMatricule: student.matricule,
          studentName: student.name,
          group: session.group,
          promo: session.promo,
          module: session.module,
          sessionId: session.id,
          date: frDate(dayDate),
          isoDate: day,
          slot: slotRangeLabel(session.slot),
          status: "non_justifiee",
          justificatif: null,
          createdAt: new Date().toISOString(),
        }),
      );
    });

    update("attendance", record.id, {
      records,
      closedAt: new Date().toISOString(),
      absents: absentStudents.length,
    });

    createdAbsences.forEach((absence) =>
      createNotification({
        targetRoles: ["A1"],
        targetMatricule: absence.studentMatricule,
        targetTab: "absences",
        targetId: absence.id,
        title: `Absence enregistrée (${absence.module})`,
        message: `Vous avez été marqué(e) absent(e) en ${absence.module} (${session.type} · ${session.group}) le ${absence.date}, ${absence.slot}. Vous pouvez déposer un justificatif.`,
      }),
    );

    const alerts = [];
    absentStudents.forEach((student) => {
      const moduleAlerts = evaluateModuleAlert(student.matricule);
      moduleAlerts.forEach((alert) => {
        const title = `Seuil d'absence franchi (${alert.module})`;
        const message = `${student.name} a atteint ${alert.count} absences non justifiées en ${alert.module} (${alert.rate}% du volume horaire).`;
        const already = find(
          "notifications",
          (item) =>
            item.title === title &&
            item.targetMatricule === student.matricule &&
            item.message === message,
        );
        if (!already) {
          createNotification({
            targetRoles: ["A1", "N1"],
            targetMatricule: student.matricule,
            targetTab: "absences",
            targetId: student.matricule,
            title,
            message,
          });
          alerts.push({ ...alert, studentMatricule: student.matricule });
        }
      });
    });

    recordAudit({
      req,
      action: "ATTENDANCE_CLOSE",
      target: session.id,
      detail: `Appel clôturé — ${absentStudents.length} absence(s), ${createdAbsences.length} enregistrement(s), ${alerts.length} alerte(s).`,
    });

    res.json({
      ok: true,
      absents: absentStudents.length,
      createdAbsences: createdAbsences.length,
      absences: createdAbsences,
      alerts,
      attendance: { sessionId: session.id, date: day, records, closedAt: new Date().toISOString() },
    });
  },
);

/* -------------------------------------------------------------------------- */
/*  Absences & justificatifs (W2)                                             */
/* -------------------------------------------------------------------------- */

router.get("/absences", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  let items = list("absences");
  if (req.user.role === "A2") {
    // Un enseignant ne voit que les absences de ses propres séances.
    const owned = new Set(
      list("sessions")
        .filter((session) => session.teacher === req.user.name)
        .map((session) => `${session.module}::${session.group}`),
    );
    items = items.filter((item) => owned.has(`${item.module}::${item.group}`));
  }
  if (req.user.role === "A1") {
    items = items.filter(
      (item) => item.studentMatricule === req.user.matricule,
    );
  }
  if (req.query.module) {
    items = items.filter((item) => item.module === req.query.module);
  }
  if (req.query.status) {
    items = items.filter((item) => item.status === req.query.status);
  }
  res.json(items);
});

router.get("/absences/stats/:matricule", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  if (
    req.user.role === "A1" &&
    req.user.matricule !== req.params.matricule
  ) {
    return res.status(403).json({ error: "Accès refusé." });
  }
  // Seuls les modules de la promo de l'étudiant (le catalogue couvre L1 → M2).
  const student = find("users", (item) => item.matricule === req.params.matricule);
  const modules = list("modules").filter(
    (mod) => !student?.promo || !mod.promo || mod.promo === student.promo,
  );
  const records = filter(
    "absences",
    (item) => item.studentMatricule === req.params.matricule,
  );
  const threshold = thresholdValue();
  const stats = modules.map((mod) => {
    const moduleRecords = records.filter((item) => item.module === mod.name);
    const unjustified = moduleRecords.filter(
      (item) => item.status !== "justifiee",
    ).length;
    const justified = moduleRecords.filter(
      (item) => item.status === "justifiee",
    ).length;
    const rate = Math.min(
      100,
      Math.round((unjustified / mod.totalSessions) * 100),
    );
    return {
      ...mod,
      unjustified,
      justified,
      rate,
      overThreshold: unjustified >= threshold || rate >= 20,
    };
  });
  res.json({ threshold, stats });
});

router.post(
  "/absences/:id/justificatif",
  requireAuth,
  requireRole("A1"),
  // Propriété et état vérifiés AVANT l'écriture du fichier sur disque.
  (req, res, next) => {
    const absence = find("absences", (item) => item.id === req.params.id);
    if (!absence) return res.status(404).json({ error: "Absence introuvable." });
    if (absence.studentMatricule !== req.user.matricule) {
      recordAudit({
        req,
        action: "JUSTIFICATIF_DENIED",
        target: absence.id,
        detail: `Dépôt refusé : l'absence appartient à un autre étudiant (${absence.studentMatricule}).`,
      });
      return res.status(403).json({ error: "Accès refusé : cette absence ne vous appartient pas." });
    }
    if (!JUSTIFIABLE_STATUSES.has(absence.status)) {
      return res.status(409).json({
        error:
          absence.status === "en_attente"
            ? "Un justificatif est déjà en cours d'examen pour cette absence."
            : "Cette absence est déjà justifiée.",
      });
    }
    req.absence = absence;
    return next();
  },
  justificatifUpload.single("file", { required: true }),
  (req, res) => {
    const absence = req.absence;
    const now = new Date();
    const updated = update("absences", absence.id, {
      status: "en_attente",
      justificatif: {
        fileName: req.file.originalname,
        storedFileName: req.file.filename,
        fileType: req.file.mimetype,
        size: normalizeSize(req.file.size),
        submittedAt: now.toLocaleString("fr-FR"),
        note: String(req.body?.note ?? "").trim(),
        reviewedAt: null,
        reviewer: null,
        reviewReason: "",
      },
    });
    createNotification({
      targetRoles: ["N1"],
      targetTab: "demandes",
      targetId: absence.id,
      title: "Nouveau justificatif déposé",
      message: `${absence.studentName} a déposé un justificatif pour ${absence.module} (${req.file.originalname}).`,
    });
    recordAudit({
      req,
      action: "JUSTIFICATIF_SUBMIT",
      target: absence.id,
      detail: `Dépôt d'un justificatif pour ${absence.module} (${req.file.originalname}, ${normalizeSize(req.file.size)}).`,
    });
    res.status(201).json(updated);
  },
);

router.post(
  "/absences/:id/review",
  requireAuth,
  requireRole("N1"),
  (req, res) => {
    const absence = find("absences", (item) => item.id === req.params.id);
    if (!absence) return res.status(404).json({ error: "Absence introuvable." });
    const decision = req.body?.decision;
    if (!["accept", "reject"].includes(decision)) {
      return res.status(400).json({ error: "Décision invalide." });
    }
    if (absence.status !== "en_attente") {
      return res.status(409).json({
        error: "Aucun justificatif en attente d'examen pour cette absence.",
      });
    }
    const reason = String(req.body?.reason ?? "").trim();
    if (decision === "reject" && reason.length < 4) {
      return res
        .status(400)
        .json({ error: "Motif de refus obligatoire (au moins 4 caractères)." });
    }
    const now = new Date();
    const updated = update("absences", absence.id, {
      status: decision === "accept" ? "justifiee" : "refusee",
      justificatif: {
        ...(absence.justificatif ?? {}),
        reviewedAt: now.toLocaleString("fr-FR"),
        reviewer: req.user.name,
        reviewReason: reason,
      },
    });
    createNotification({
      targetRoles: ["A1"],
      targetMatricule: absence.studentMatricule,
      targetTab: "absences",
      targetId: absence.id,
      title:
        decision === "accept"
          ? `Justificatif accepté (${absence.module})`
          : `Justificatif refusé (${absence.module})`,
      message:
        decision === "accept"
          ? `Votre absence du ${absence.date} en ${absence.module} est désormais justifiée. Taux recalculé.`
          : `Votre justificatif du ${absence.date} en ${absence.module} a été refusé : ${reason}`,
    });
    recordAudit({
      req,
      action: "JUSTIFICATIF_REVIEW",
      target: absence.id,
      detail: `Justificatif ${decision === "accept" ? "accepté" : "refusé"} pour ${absence.studentName} (${absence.module})${reason ? ` — motif : ${reason}` : ""}.`,
      meta: { decision, reason: reason || null },
    });
    res.json(updated);
  },
);

router.get(
  "/absences/:id/justificatif/download",
  requireAuth,
  // Pièces sensibles (médicales) : l'étudiant concerné, le N1 qui instruit, le N2.
  requireRole("A1", "N1", "N2"),
  (req, res) => {
    const absence = find("absences", (item) => item.id === req.params.id);
    if (!absence) return res.status(404).json({ error: "Absence introuvable." });
    if (
      req.user.role === "A1" &&
      absence.studentMatricule !== req.user.matricule
    ) {
      return res.status(403).json({ error: "Accès refusé." });
    }
    const stored = absence.justificatif?.storedFileName;
    if (!stored) {
      return res.status(404).json({ error: "Aucun fichier justificatif." });
    }
    const filePath = path.join(UPLOAD_DIR, path.basename(stored));
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "Fichier introuvable." });
    }
    res.download(filePath, absence.justificatif.fileName);
  },
);

export default router;
