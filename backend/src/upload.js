import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { UPLOAD_DIR } from "./db.js";

/* -------------------------------------------------------------------------- */
/*  Validation des fichiers téléversés                                         */
/*  Chaque usage a son propre validateur : extension ET type MIME autorisés,  */
/*  taille maximale, refus des fichiers vides, contrôle de la signature       */
/*  binaire (« magic bytes ») pour écarter un script renommé en .pdf.         */
/* -------------------------------------------------------------------------- */

const MB = 1024 * 1024;

const SIGNATURES = {
  pdf: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-",
  png: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  zip: (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])),
  ole: (b) =>
    b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])),
  isoMedia: (b) =>
    ["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(
      b.subarray(4, 8).toString("latin1"),
    ),
};

/** Extension → types MIME acceptés + signature binaire attendue. */
const FORMATS = {
  ".pdf": { mimes: ["application/pdf"], signature: SIGNATURES.pdf },
  ".doc": { mimes: ["application/msword"], signature: SIGNATURES.ole },
  ".docx": {
    mimes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    signature: SIGNATURES.zip,
  },
  ".ppt": { mimes: ["application/vnd.ms-powerpoint"], signature: SIGNATURES.ole },
  ".pptx": {
    mimes: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    signature: SIGNATURES.zip,
  },
  ".mp4": { mimes: ["video/mp4"], signature: SIGNATURES.isoMedia },
  ".mov": { mimes: ["video/quicktime"], signature: SIGNATURES.isoMedia },
  ".jpg": { mimes: ["image/jpeg"], signature: SIGNATURES.jpeg },
  ".jpeg": { mimes: ["image/jpeg"], signature: SIGNATURES.jpeg },
  ".png": { mimes: ["image/png"], signature: SIGNATURES.png },
};

export class UploadValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "UploadValidationError";
    this.status = status;
  }
}

function storageWithPrefix(prefix) {
  return multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const base = path
        .basename(file.originalname, ext)
        .replace(/[^a-zA-Z0-9-_]/g, "-")
        .slice(0, 60);
      const random = Math.random().toString(36).slice(2, 8);
      cb(null, `${prefix}${Date.now()}-${random}-${base}${ext}`);
    },
  });
}

/**
 * Crée un middleware de téléversement validé.
 * @param {object} policy  { label, extensions, maxBytes, formatsLabel, prefix }
 */
export function createUploadPolicy(policy) {
  const allowed = new Set(policy.extensions);
  const maxLabel = `${Math.round(policy.maxBytes / MB)} Mo`;
  const formatError = `Format non autorisé pour ${policy.label}. Formats acceptés : ${policy.formatsLabel}.`;

  const uploader = multer({
    storage: storageWithPrefix(policy.prefix ?? ""),
    limits: { fileSize: policy.maxBytes, files: 1, fields: 20 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const format = FORMATS[ext];
      if (!allowed.has(ext) || !format || !format.mimes.includes(file.mimetype)) {
        return cb(new UploadValidationError(formatError, 400));
      }
      return cb(null, true);
    },
  });

  function discard(file) {
    if (file?.path) fs.promises.unlink(file.path).catch(() => {});
  }

  function inspect(file) {
    if (!file) return null;
    if (file.size === 0) {
      return new UploadValidationError("Fichier vide refusé (0 octet).", 400);
    }
    const ext = path.extname(file.originalname).toLowerCase();
    const head = Buffer.alloc(16);
    const fd = fs.openSync(file.path, "r");
    try {
      fs.readSync(fd, head, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (!FORMATS[ext]?.signature(head)) {
      return new UploadValidationError(
        `Contenu du fichier non conforme à son extension (${ext}). ${formatError}`,
        400,
      );
    }
    return null;
  }

  /** Middleware : `single(field, { required })`. */
  function single(field, { required = false } = {}) {
    return (req, res, next) => {
      uploader.single(field)(req, res, (error) => {
        if (error) {
          discard(req.file);
          if (error.code === "LIMIT_FILE_SIZE") {
            return res
              .status(413)
              .json({ error: `Fichier trop volumineux : ${maxLabel} maximum pour ${policy.label}.` });
          }
          if (error instanceof UploadValidationError) {
            return res.status(error.status).json({ error: error.message });
          }
          if (error instanceof multer.MulterError) {
            return res.status(400).json({ error: `Téléversement invalide (${error.code}).` });
          }
          return next(error);
        }
        if (!req.file && required) {
          return res.status(400).json({ error: `Fichier requis pour ${policy.label}.` });
        }
        const problem = inspect(req.file);
        if (problem) {
          discard(req.file);
          req.file = undefined;
          return res.status(problem.status).json({ error: problem.message });
        }
        return next();
      });
    };
  }

  return { single, discard, maxBytes: policy.maxBytes, extensions: [...allowed] };
}

/** M3 — Ressources pédagogiques : PDF, PPT/PPTX, DOC/DOCX, MP4, MOV · 20 Mo. */
export const resourceUpload = createUploadPolicy({
  label: "les ressources pédagogiques",
  extensions: [".pdf", ".ppt", ".pptx", ".doc", ".docx", ".mp4", ".mov"],
  formatsLabel: "PDF, PPT, PPTX, DOC, DOCX, MP4, MOV",
  maxBytes: 20 * MB,
  prefix: "res-",
});

/** W2 — Justificatifs d'absence : PDF, JPG, JPEG, PNG · 10 Mo. */
export const justificatifUpload = createUploadPolicy({
  label: "les justificatifs",
  extensions: [".pdf", ".jpg", ".jpeg", ".png"],
  formatsLabel: "PDF, JPG, JPEG, PNG",
  maxBytes: 10 * MB,
  prefix: "just-",
});

/** Messagerie hiérarchique : PDF, DOC/DOCX, PPT/PPTX, JPG, PNG · 20 Mo. */
export const messageUpload = createUploadPolicy({
  label: "les pièces jointes",
  extensions: [".pdf", ".doc", ".docx", ".ppt", ".pptx", ".jpg", ".jpeg", ".png"],
  formatsLabel: "PDF, DOC/DOCX, PPT/PPTX, JPG, PNG",
  maxBytes: 20 * MB,
  prefix: "msg-",
});

/**
 * Filet de sécurité global (monté dans server.js) : toute erreur Multer ou de
 * validation résiduelle est convertie en réponse JSON 400/413 en français.
 */
export function multerErrorHandler(error, _req, res, next) {
  if (!error) return next();
  if (error.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "Fichier trop volumineux." });
  }
  if (error instanceof UploadValidationError) {
    return res.status(error.status).json({ error: error.message });
  }
  if (error instanceof multer.MulterError) {
    return res.status(400).json({ error: `Téléversement invalide (${error.code}).` });
  }
  return next(error);
}
