import path from "node:path";
import multer from "multer";
import { UPLOAD_DIR } from "./db.js";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export const ALLOWED_MIME = new Set([
  "application/pdf",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "video/mp4",
  "image/jpeg",
  "image/png",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

export const ALLOWED_EXT = new Set([
  ".pdf",
  ".ppt",
  ".pptx",
  ".mp4",
  ".jpg",
  ".jpeg",
  ".png",
  ".doc",
  ".docx",
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const base = path
      .basename(file.originalname, ext)
      .replace(/[^a-zA-Z0-9-_]/g, "-")
      .slice(0, 60);
    cb(null, `${Date.now()}-${base}${ext}`);
  },
});

function fileFilter(_req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_EXT.has(ext) || !ALLOWED_MIME.has(file.mimetype)) {
    return cb(
      new Error(
        "Format non autorisé. Formats acceptés : PDF, PPT/PPTX, MP4, JPG, PNG, DOC/DOCX.",
      ),
    );
  }
  return cb(null, true);
}

export const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_FILE_BYTES },
});

export function multerErrorHandler(error, _req, res, next) {
  if (!error) return next();
  if (error.code === "LIMIT_FILE_SIZE") {
    return res
      .status(413)
      .json({ error: "Fichier trop volumineux : 20 Mo maximum." });
  }
  return res.status(400).json({ error: error.message });
}
