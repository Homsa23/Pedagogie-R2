import express from "express";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { find, insert, list, UPLOAD_DIR } from "../db.js";
import { requireAuth } from "../auth.js";
import { recordAudit } from "../audit.js";
import { createNotification, frTimestamp, normalizeSize } from "../helpers.js";

const router = express.Router();

/* -------------------------------------------------------------------------- */
/*  Messagerie hiérarchique N3 → N2 → N1 → A2                                  */
/*  - Descendant (N3→N2, N2→N1, N1→A2) : envoi libre.                          */
/*  - Ascendant (N2→N3, N1→N2, A2→N1) : uniquement en réponse à un message     */
/*    reçu de ce niveau.                                                       */
/*  Tout autre couple de rôles est refusé (403).                               */
/* -------------------------------------------------------------------------- */

export const DOWNWARD = { N3: "N2", N2: "N1", N1: "A2" };
export const UPWARD = { N2: "N3", N1: "N2", A2: "N1" };

const ROLE_LABELS = {
  N3: "Recteur",
  N2: "Doyen",
  N1: "Chef de département",
  A2: "Enseignant",
};

const MESSAGE_MIME = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "image/jpeg",
  "image/png",
]);
const MESSAGE_EXT = new Set([
  ".pdf",
  ".doc",
  ".docx",
  ".ppt",
  ".pptx",
  ".jpg",
  ".jpeg",
  ".png",
]);
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

const attachmentUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const base = path
        .basename(file.originalname, ext)
        .replace(/[^a-zA-Z0-9-_]/g, "-")
        .slice(0, 60);
      cb(null, `msg-${Date.now()}-${base}${ext}`);
    },
  }),
  limits: { fileSize: MAX_ATTACHMENT_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!MESSAGE_EXT.has(ext) || !MESSAGE_MIME.has(file.mimetype)) {
      const error = new Error(
        "Format non autorisé. Formats acceptés : PDF, DOC/DOCX, PPT/PPTX, JPG, PNG.",
      );
      error.code = "UNSUPPORTED_FORMAT";
      return cb(error);
    }
    return cb(null, true);
  },
});

function parseAttachment(req, res, next) {
  attachmentUpload.single("attachment")(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") {
      return res
        .status(413)
        .json({ error: "Pièce jointe trop volumineuse : 20 Mo maximum." });
    }
    return res.status(400).json({ error: error.message });
  });
}

function discardUpload(req) {
  if (req.file?.path) {
    fs.promises.unlink(req.file.path).catch(() => {});
  }
}

function isRecipient(message, user) {
  return (
    message.recipientRole === user.role &&
    (!message.recipientMatricule || message.recipientMatricule === user.matricule)
  );
}

function canSee(message, user) {
  return message.senderMatricule === user.matricule || isRecipient(message, user);
}

function serialize(message, user) {
  const { attachment, ...rest } = message;
  return {
    ...rest,
    direction: message.senderMatricule === user.matricule ? "sent" : "received",
    attachment: attachment
      ? {
          fileName: attachment.fileName,
          mimeType: attachment.mimeType,
          size: attachment.size,
          available: Boolean(attachment.storedFileName),
        }
      : null,
  };
}

function userLabel(user) {
  return `${user.name} (${ROLE_LABELS[user.role] ?? user.role})`;
}

router.get("/messages", requireAuth, (req, res) => {
  if (!ROLE_LABELS[req.user.role]) {
    return res
      .status(403)
      .json({ error: "Messagerie hiérarchique réservée aux rôles N3, N2, N1 et A2." });
  }
  const items = list("messages")
    .filter((message) => canSee(message, req.user))
    .sort((a, b) => String(b.createdAtIso).localeCompare(String(a.createdAtIso)))
    .map((message) => serialize(message, req.user));
  res.set("Cache-Control", "no-store");
  res.json(items);
});

router.post("/messages", requireAuth, parseAttachment, (req, res) => {
  const sender = req.user;
  const subject = String(req.body?.subject ?? "").trim();
  const body = String(req.body?.body ?? "").trim();
  const parentId = String(req.body?.parentId ?? "").trim() || null;
  const requestedRole = String(req.body?.recipientRole ?? "").trim();
  const requestedMatricule =
    String(req.body?.recipientMatricule ?? "").trim() || null;

  const reject = (status, error) => {
    discardUpload(req);
    return res.status(status).json({ error });
  };

  if (!ROLE_LABELS[sender.role]) {
    return reject(403, "Messagerie hiérarchique réservée aux rôles N3, N2, N1 et A2.");
  }
  if (!subject) return reject(400, "L'objet du message est obligatoire.");
  if (!body) return reject(400, "Le contenu du message est obligatoire.");
  if (subject.length > 160) return reject(400, "Objet trop long (160 caractères maximum).");
  if (body.length > 5000) return reject(400, "Message trop long (5 000 caractères maximum).");

  let recipientRole;
  let recipientMatricule;
  let recipient = null;

  if (parentId) {
    // Réponse : destinataire = auteur du message d'origine.
    const parent = find("messages", (item) => item.id === parentId);
    if (!parent || !canSee(parent, sender)) {
      return reject(404, "Message d'origine introuvable.");
    }
    if (parent.senderMatricule === sender.matricule) {
      return reject(400, "Vous ne pouvez pas répondre à votre propre message.");
    }
    recipientRole = parent.senderRole;
    recipientMatricule = parent.senderMatricule;
    const allowed =
      DOWNWARD[sender.role] === recipientRole || UPWARD[sender.role] === recipientRole;
    if (!allowed) {
      return reject(
        403,
        `Réponse refusée : un ${ROLE_LABELS[sender.role]} ne peut pas écrire à un ${ROLE_LABELS[recipientRole] ?? recipientRole}.`,
      );
    }
  } else {
    recipientRole = requestedRole;
    recipientMatricule = requestedMatricule;
    if (DOWNWARD[sender.role] !== recipientRole) {
      const upward = UPWARD[sender.role] === recipientRole;
      return reject(
        403,
        upward
          ? `Hors hiérarchie : un ${ROLE_LABELS[sender.role]} peut uniquement répondre aux messages reçus de son ${ROLE_LABELS[recipientRole]}.`
          : `Hors hiérarchie : un ${ROLE_LABELS[sender.role]} ne peut pas écrire à ce destinataire (${recipientRole || "non précisé"}).`,
      );
    }
  }

  if (recipientMatricule) {
    recipient = find(
      "users",
      (item) => item.matricule === recipientMatricule && item.role === recipientRole,
    );
    if (!recipient) return reject(404, "Destinataire introuvable pour ce rôle.");
  } else if (sender.role !== "N1") {
    // Seul le chef de département peut écrire à « tous les enseignants ».
    const candidates = list("users").filter((item) => item.role === recipientRole);
    if (candidates.length === 1) {
      recipient = candidates[0];
      recipientMatricule = recipient.matricule;
    } else if (candidates.length === 0) {
      return reject(404, "Aucun destinataire pour ce rôle.");
    }
  }

  const now = new Date();
  const message = insert("messages", {
    senderMatricule: sender.matricule,
    senderName: sender.name,
    senderRole: sender.role,
    recipientRole,
    recipientMatricule: recipientMatricule ?? null,
    recipientLabel: recipient
      ? userLabel(recipient)
      : `Tous les ${ROLE_LABELS[recipientRole].toLowerCase()}s`,
    subject,
    body,
    parentId,
    attachment: req.file
      ? {
          fileName: req.file.originalname,
          storedFileName: req.file.filename,
          mimeType: req.file.mimetype,
          size: normalizeSize(req.file.size),
        }
      : null,
    readBy: [],
    createdAt: frTimestamp(now),
    createdAtIso: now.toISOString(),
  });

  createNotification({
    targetRoles: [recipientRole],
    recipientMatricule: recipientMatricule ?? null,
    title: `Nouveau message — ${sender.name}`,
    message: `${subject}${req.file ? " (pièce jointe)" : ""}`,
  });

  recordAudit({
    req,
    action: "MESSAGE_SEND",
    target: message.id,
    detail: `Message ${sender.role} → ${recipientRole}${recipientMatricule ? ` (${recipientMatricule})` : " (tous)"}${req.file ? " avec pièce jointe" : ""}.`,
  });

  res.status(201).json(serialize(message, sender));
});

router.get("/messages/:id/attachment", requireAuth, (req, res) => {
  const message = find("messages", (item) => item.id === req.params.id);
  if (!message) return res.status(404).json({ error: "Message introuvable." });
  if (!canSee(message, req.user)) {
    return res
      .status(403)
      .json({ error: "Accès refusé : vous n'êtes ni l'expéditeur ni le destinataire." });
  }
  const stored = message.attachment?.storedFileName;
  if (!stored) {
    return res.status(404).json({ error: "Aucune pièce jointe disponible." });
  }
  const filePath = path.join(UPLOAD_DIR, path.basename(stored));
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Fichier introuvable sur le serveur." });
  }
  res.set("Cache-Control", "private, no-store");
  return res.download(filePath, message.attachment.fileName);
});

export default router;
