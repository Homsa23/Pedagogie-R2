import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import { frDate } from "./helpers.js";

/**
 * Mise en page PDF commune (charte UBMA) : en-tête université / département,
 * tableaux vectoriels avec répétition de l'en-tête, pied de page numéroté.
 */
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const LOGO_CANDIDATES = [
  process.env.PUI_LOGO_PATH,
  path.join(ROOT, "..", "..", "Pedagogie-R2", "public", "ubma-logo.png"),
  path.join(ROOT, "..", "assets", "ubma-logo.png"),
].filter(Boolean);
const LOGO = LOGO_CANDIDATES.find((candidate) => fs.existsSync(candidate)) ?? null;

export const BRAND = { green: "#006633", red: "#C8102E", ink: "#0F172A", muted: "#64748B", line: "#E2E8F0", tint: "#EAF4EE" };

export function startPdf(res, filename, { landscape = false } = {}) {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  const doc = new PDFDocument({ margin: 40, size: "A4", layout: landscape ? "landscape" : "portrait", bufferPages: true });
  doc.pipe(res);
  return doc;
}

export function pdfHeader(doc, { title, subtitle = "", scope = "", department = "Département Informatique" }) {
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const top = doc.page.margins.top;
  let textLeft = left;
  if (LOGO) {
    try {
      doc.image(LOGO, left, top - 4, { fit: [46, 46] });
      textLeft = left + 56;
    } catch {
      textLeft = left;
    }
  }
  doc.fillColor(BRAND.ink).font("Helvetica-Bold").fontSize(12).text("Université Badji Mokhtar — Annaba", textLeft, top, { width: width - (textLeft - left) });
  doc.font("Helvetica").fontSize(9).fillColor(BRAND.muted).text(`Faculté des Sciences · ${department}`, textLeft, doc.y + 1);
  doc.text("Portail Universitaire Interactif — R2 Pédagogie", textLeft, doc.y + 1);
  const ruleY = Math.max(doc.y + 8, top + 52);
  doc.moveTo(left, ruleY).lineTo(left + width, ruleY).lineWidth(1.5).strokeColor(BRAND.green).stroke();
  doc.moveTo(left, ruleY + 2.5).lineTo(left + 90, ruleY + 2.5).lineWidth(1.5).strokeColor(BRAND.red).stroke();
  doc.y = ruleY + 14;
  doc.x = left;
  doc.font("Helvetica-Bold").fontSize(15).fillColor(BRAND.green).text(title, left, doc.y, { width });
  if (subtitle) doc.font("Helvetica").fontSize(10).fillColor(BRAND.ink).text(subtitle, { width });
  doc.font("Helvetica").fontSize(8.5).fillColor(BRAND.muted)
    .text(`${scope ? `${scope} · ` : ""}Année universitaire 2026 — 2027 · Édité le ${frDate()}`, { width });
  doc.moveDown(0.8);
}

export function pdfSection(doc, title) {
  ensureSpace(doc, 40);
  doc.moveDown(0.4);
  doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.ink).text(title, doc.page.margins.left);
  doc.moveDown(0.3);
}

export function pdfParagraph(doc, text) {
  doc.font("Helvetica").fontSize(9).fillColor(BRAND.muted).text(text, doc.page.margins.left, doc.y, {
    width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
  });
  doc.moveDown(0.4);
}

function ensureSpace(doc, needed) {
  if (doc.y + needed > doc.page.height - doc.page.margins.bottom - 20) {
    doc.addPage();
    doc.y = doc.page.margins.top;
  }
}

/** Cartes indicateurs (KPI) sur une ligne. */
export function pdfKpis(doc, items) {
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const gap = 8;
  const cardWidth = (width - gap * (items.length - 1)) / items.length;
  ensureSpace(doc, 50);
  const y = doc.y;
  items.forEach(([label, value], index) => {
    const x = left + index * (cardWidth + gap);
    doc.lineWidth(0.8).strokeColor(BRAND.line).rect(x, y, cardWidth, 42).stroke();
    doc.font("Helvetica").fontSize(7.5).fillColor(BRAND.muted).text(String(label).toUpperCase(), x + 7, y + 7, { width: cardWidth - 14 });
    doc.font("Helvetica-Bold").fontSize(13).fillColor(BRAND.green).text(String(value), x + 7, y + 21, { width: cardWidth - 14 });
  });
  doc.y = y + 52;
  doc.x = left;
}

/**
 * Tableau vectoriel. columns : [{ label, width (fraction), align }], rows : tableaux de cellules.
 * Les lignes `{ cells, bold, fill }` permettent les totaux.
 */
export function pdfTable(doc, columns, rows, { fontSize = 8.5, empty = "Aucune donnée." } = {}) {
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const total = columns.reduce((sum, column) => sum + (column.width ?? 1), 0);
  const widths = columns.map((column) => ((column.width ?? 1) / total) * width);
  const pad = 4;

  const rowHeight = (cells, bold) => {
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(fontSize);
    return Math.max(...cells.map((cell, index) => doc.heightOfString(String(cell ?? ""), { width: widths[index] - pad * 2 }))) + pad * 2;
  };
  const drawRow = (cells, { bold = false, fill = null, color = BRAND.ink } = {}) => {
    const height = rowHeight(cells, bold);
    if (doc.y + height > doc.page.height - doc.page.margins.bottom - 20) {
      doc.addPage();
      doc.y = doc.page.margins.top;
      drawHeader();
    }
    const y = doc.y;
    if (fill) doc.rect(left, y, width, height).fill(fill);
    let x = left;
    cells.forEach((cell, index) => {
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(fontSize).fillColor(color)
        .text(String(cell ?? ""), x + pad, y + pad, { width: widths[index] - pad * 2, align: columns[index].align ?? "left" });
      x += widths[index];
    });
    doc.moveTo(left, y + height).lineTo(left + width, y + height).lineWidth(0.6).strokeColor(BRAND.line).stroke();
    doc.y = y + height;
  };
  const drawHeader = () => drawRow(columns.map((column) => column.label), { bold: true, fill: BRAND.tint, color: BRAND.green });

  ensureSpace(doc, 40);
  drawHeader();
  if (rows.length === 0) {
    drawRow([empty, ...columns.slice(1).map(() => "")], { color: BRAND.muted });
  }
  rows.forEach((row) => {
    if (Array.isArray(row)) drawRow(row);
    else drawRow(row.cells, { bold: row.bold, fill: row.fill ?? null });
  });
  doc.x = left;
  doc.moveDown(0.6);
}

export function endPdf(doc, note = "Document généré automatiquement par la plateforme PUI — R2 Pédagogie (UBMA).") {
  const range = doc.bufferedPageRange();
  for (let index = range.start; index < range.start + range.count; index += 1) {
    doc.switchToPage(index);
    const margin = doc.page.margins.bottom;
    const bottom = doc.page.height - margin + 12;
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    doc.page.margins.bottom = 0; // évite l'ajout d'une page en écrivant dans la marge
    doc.font("Helvetica").fontSize(7.5).fillColor("#94A3B8");
    doc.text(note, left, bottom, { width: width - 60, lineBreak: false });
    doc.text(`Page ${index + 1} / ${range.count}`, left + width - 60, bottom, { width: 60, align: "right", lineBreak: false });
    doc.page.margins.bottom = margin;
  }
  doc.end();
}
