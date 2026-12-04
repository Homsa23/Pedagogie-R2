import express from "express";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { find, filter, list } from "../db.js";
import { ALL_ROLES, requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import { dayLabel, frDate, slotRangeLabel } from "../helpers.js";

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
  let items = list("sessions");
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

router.get("/exports/edt.pdf", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  const sessions = scopedSessions(req);
  const scopeLabel =
    req.user.role === "A1"
      ? `${req.user.promo} · ${req.user.group}`
      : [req.query.promo, req.query.group, req.query.teacher]
          .filter(Boolean)
          .join(" · ") || "Tous les niveaux";

  recordAudit({
    req,
    action: "EXPORT_EDT_PDF",
    target: "edt",
    detail: `Export PDF de l'emploi du temps (${scopeLabel}).`,
  });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", 'attachment; filename="pui-r2-edt.pdf"');
  const doc = new PDFDocument({ margin: 48, size: "A4" });
  doc.pipe(res);

  doc.fontSize(20).fillColor("#0F172A").text("PUI — R2 Pédagogie");
  doc.moveDown(0.2);
  doc.fontSize(12).fillColor("#2563EB").text("Emploi du temps officiel — Semestre 1");
  doc.moveDown(0.4);
  doc.fontSize(10).fillColor("#475569").text(`Périmètre : ${scopeLabel}`);
  doc.text(`Année universitaire 2026 — 2027 · Généré le ${frDate()}`);
  doc.moveDown(0.8);

  let currentDay = null;
  sessions.forEach((session) => {
    if (session.day !== currentDay) {
      currentDay = session.day;
      doc.moveDown(0.4);
      doc
        .fontSize(11)
        .fillColor("#0F172A")
        .text(String(dayLabel(session.day)).toUpperCase());
      doc.moveDown(0.2);
    }
    doc
      .fontSize(9.5)
      .fillColor("#334155")
      .text(
        `${slotRangeLabel(session.slot)}   ${session.module} · ${session.type} · ${session.group} — ${session.room} — ${session.teacher}`,
        { width: 500 },
      );
    doc.moveDown(0.15);
  });

  if (sessions.length === 0) {
    doc.fontSize(10).fillColor("#64748B").text("Aucune séance planifiée.");
  }

  doc.moveDown(1.2);
  doc
    .fontSize(8)
    .fillColor("#94A3B8")
    .text(
      "Document généré automatiquement par la plateforme PUI — R2. Toute modification doit passer par une demande de rattrapage (E-06).",
      { width: 500 },
    );
  doc.end();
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
