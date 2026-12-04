import express from "express";
import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import {
  find,
  insert,
  list,
  replaceCollection,
  update,
} from "../db.js";
import { ALL_ROLES, requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import {
  canAccessResource,
  createNotification,
  frDate,
  normalizeSize,
} from "../helpers.js";
import { resourceUpload } from "../upload.js";
import { UPLOAD_DIR } from "../db.js";

const router = express.Router();

function visibleResources(user, query) {
  let items = list("resources");
  if (user.role === "A1") {
    items = items.filter((item) => canAccessResource(item, user));
  }
  if (query.module) items = items.filter((item) => item.module === query.module);
  if (query.group) items = items.filter((item) => item.group === query.group);
  if (query.type) items = items.filter((item) => item.type === query.type);
  return items;
}

const DENIED_MESSAGE = "Accès refusé : vous n'êtes pas inscrit à ce module";

function denyResource(req, res, resource) {
  recordAudit({
    req,
    action: "RESOURCE_DENIED",
    target: resource.id,
    detail: `Accès direct refusé pour ${req.user.matricule} (${req.user.promo ?? "—"} · ${req.user.group ?? "—"}) sur une ressource ${resource.promo} · ${resource.group}.`,
  });
  return res.status(403).json({ error: DENIED_MESSAGE });
}

/** Seul l'auteur (A2) ou le chef de département (N1) peut modifier une ressource. */
function canManageResource(resource, user) {
  return user.role === "N1" || resource.author === user.name;
}

router.get("/resources", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  res.json(visibleResources(req.user, req.query));
});

router.get("/resources/:id", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  const resource = find("resources", (item) => item.id === req.params.id);
  if (!resource) return res.status(404).json({ error: "Ressource introuvable." });
  if (!canAccessResource(resource, req.user)) return denyResource(req, res, resource);
  res.json(resource);
});

router.post(
  "/resources",
  requireAuth,
  requireRole("A2", "N1"),
  resourceUpload.single("file"),
  (req, res) => {
    const body = req.body ?? {};
    if (!body.title || !body.module) {
      return res.status(400).json({ error: "Titre et module requis." });
    }
    const now = new Date();
    const resource = insert("resources", {
      title: String(body.title).trim(),
      module: String(body.module).trim(),
      specialty: body.specialty ?? "Informatique",
      promo: body.promo ?? "Licence 3",
      group: body.group ?? "Tous les groupes",
      type: body.type ?? "PDF",
      size: req.file ? normalizeSize(req.file.size) : body.size ?? "—",
      fileName: req.file ? req.file.originalname : body.fileName ?? "document.pdf",
      storedFileName: req.file?.filename ?? null,
      mimeType: req.file?.mimetype ?? "application/pdf",
      // L'auteur est toujours l'utilisateur authentifié (pas de valeur client).
      author: req.user.name,
      version: 1,
      createdAt: frDate(now),
      history: [{ version: 1, date: frDate(now) }],
    });
    createNotification({
      targetRoles: ["A1"],
      targetPromo: resource.promo === "Toutes les promos" ? null : resource.promo,
      targetGroup: resource.group,
      targetTab: "resources",
      targetId: resource.id,
      title: `Nouvelle ressource — ${resource.module}`,
      message: `${req.user.name} a publié « ${resource.title} » (${resource.module}).`,
    });
    recordAudit({
      req,
      action: "RESOURCE_PUBLISH",
      target: resource.id,
      detail: `Publication de la ressource « ${resource.title} » (${resource.module}).`,
    });
    res.status(201).json(resource);
  },
);

router.post(
  "/resources/:id/versions",
  requireAuth,
  requireRole("A2", "N1"),
  (req, res, next) => {
    const resource = find("resources", (item) => item.id === req.params.id);
    if (!resource) return res.status(404).json({ error: "Ressource introuvable." });
    if (!canManageResource(resource, req.user)) {
      return res.status(403).json({
        error: "Accès refusé : seul l'auteur ou le chef de département peut versionner cette ressource.",
      });
    }
    req.resource = resource;
    return next();
  },
  resourceUpload.single("file", { required: true }),
  (req, res) => {
    const resource = req.resource;
    const version = (resource.version ?? 1) + 1;
    const date = frDate();
    const updated = update("resources", resource.id, {
      version,
      createdAt: date,
      fileName: req.file?.originalname ?? resource.fileName,
      storedFileName: req.file?.filename ?? resource.storedFileName,
      mimeType: req.file?.mimetype ?? resource.mimeType,
      size: req.file ? normalizeSize(req.file.size) : resource.size,
      history: [...(resource.history ?? []), { version, date }],
    });
    recordAudit({
      req,
      action: "RESOURCE_VERSION",
      target: resource.id,
      detail: `Nouvelle version v${version} pour « ${resource.title} ».`,
    });
    res.status(201).json(updated);
  },
);

router.get("/resources/:id/download", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  const resource = find("resources", (item) => item.id === req.params.id);
  if (!resource) return res.status(404).json({ error: "Ressource introuvable." });

  if (!canAccessResource(resource, req.user)) return denyResource(req, res, resource);

  res.set("Cache-Control", "private, no-store");
  if (resource.storedFileName) {
    const filePath = path.join(UPLOAD_DIR, path.basename(resource.storedFileName));
    if (fs.existsSync(filePath)) {
      recordAudit({
        req,
        action: "RESOURCE_DOWNLOAD",
        target: resource.id,
        detail: `Téléchargement autorisé de « ${resource.title} ».`,
      });
      return res.download(filePath, resource.fileName);
    }
  }

  // Les ressources de démonstration n'ont pas de fichier physique : on génère
  // un PDF lisible afin de matérialiser le téléchargement protégé.
  recordAudit({
    req,
    action: "RESOURCE_DOWNLOAD",
    target: resource.id,
    detail: `Téléchargement autorisé (PDF généré) de « ${resource.title} ».`,
  });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="pui-r2-${resource.id}.pdf"`,
  );
  const doc = new PDFDocument({ margin: 56 });
  doc.pipe(res);
  doc.fontSize(20).text("PUI — R2 Pédagogie", { align: "left" });
  doc.moveDown(0.4);
  doc.fontSize(14).fillColor("#2563EB").text("Ressource pédagogique protégée");
  doc.moveDown(1);
  doc.fillColor("#0F172A").fontSize(16).text(resource.title);
  doc.moveDown(0.5);
  doc
    .fontSize(11)
    .fillColor("#475569")
    .text(`Module : ${resource.module}`)
    .text(`Niveau : ${resource.promo} · ${resource.group}`)
    .text(`Auteur : ${resource.author}`)
    .text(`Version : v${resource.version}`)
    .text(`Téléchargé par : ${req.user.name} (${req.user.matricule})`)
    .text(`Date : ${frDate()}`);
  doc.moveDown(1.5);
  doc
    .fontSize(10)
    .fillColor("#64748B")
    .text(
      "Document de démonstration généré par l'API. Le contrôle d'accès M3 a autorisé ce téléchargement.",
      { width: 460 },
    );
  doc.end();
});

router.delete("/resources/:id", requireAuth, requireRole("N1"), (req, res) => {
  const resource = find("resources", (item) => item.id === req.params.id);
  if (!resource) return res.status(404).json({ error: "Ressource introuvable." });
  const remaining = list("resources").filter((item) => item.id !== resource.id);
  replaceCollection("resources", remaining);
  if (resource.storedFileName) {
    fs.promises
      .unlink(path.join(UPLOAD_DIR, path.basename(resource.storedFileName)))
      .catch(() => {});
  }
  recordAudit({
    req,
    action: "RESOURCE_DELETE",
    target: resource.id,
    detail: `Suppression de « ${resource.title} ».`,
  });
  res.json({ ok: true });
});

export default router;
