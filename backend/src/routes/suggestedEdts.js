import express from "express";
import { find, insert, list, update } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import { createNotification, frTimestamp, sameDepartment, slotRangeLabel, teacherMatriculeByName } from "../helpers.js";

/**
 * EDT suggérés (W1) : l'enseignant (A2) propose des créneaux, le chef de
 * département (N1) accuse réception puis les déclare réalisables (séances
 * créées via /api/sessions) ou en conflit. Stockés côté serveur pour que la
 * proposition faite sur un appareil soit vue par le chef sur le sien.
 */
const router = express.Router();
const STATUSES = ["sent", "received", "feasible", "conflict"];
const ID_PATTERN = /^sedt-[A-Za-z0-9_-]{1,60}$/;

function visibleTo(user) {
  const all = list("suggestedEdts");
  if (user.role === "A2") return all.filter((item) => item.teacherMatricule === user.matricule);
  if (user.role === "N1") return all.filter((item) => sameDepartment(item.department, user.department));
  return all;
}

router.get("/suggested-edts", requireAuth, requireRole("A2", "N1", "N2", "N3"), (req, res) => {
  res.json(visibleTo(req.user));
});

router.post("/suggested-edts", requireAuth, requireRole("A2"), (req, res) => {
  const { id, slots, note } = req.body ?? {};
  if (!Array.isArray(slots) || slots.length === 0 || slots.length > 30) {
    return res.status(400).json({ error: "Proposez entre 1 et 30 créneaux." });
  }
  const cleanSlots = slots.map((item, index) => ({
    id: String(item.id ?? `slot-${index}`).slice(0, 80),
    promo: String(item.promo ?? ""),
    group: String(item.group ?? ""),
    module: String(item.module ?? ""),
    type: String(item.type ?? ""),
    day: String(item.day ?? ""),
    slot: String(item.slot ?? ""),
    slotLabel: slotRangeLabel(String(item.slot ?? "")),
    preferredRoom: String(item.preferredRoom || "Automatique"),
  }));
  if (cleanSlots.some((item) => !item.module || !item.day || !item.slot)) {
    return res.status(400).json({ error: "Chaque créneau doit préciser le module, le jour et l'horaire." });
  }
  // L'identifiant généré par le client est conservé (mise à jour optimiste sans remappage).
  const clientId = typeof id === "string" && ID_PATTERN.test(id) && !find("suggestedEdts", (item) => item.id === id) ? id : undefined;
  const suggestion = insert("suggestedEdts", {
    ...(clientId ? { id: clientId } : {}),
    teacher: req.user.name,
    teacherMatricule: req.user.matricule,
    department: req.user.department ?? "Département Informatique",
    slots: cleanSlots,
    note: String(note ?? "").trim().slice(0, 1000),
    status: "sent",
    createdAt: frTimestamp(),
    receivedAt: null,
    reviewedAt: null,
    n1Feedback: "",
  });
  createNotification({
    targetRoles: ["N1"],
    targetDepartment: suggestion.department,
    targetTab: "demandes",
    targetId: suggestion.id,
    title: `Nouvel EDT suggéré (${suggestion.teacher})`,
    message: `${suggestion.teacher} a envoyé un EDT suggéré (${cleanSlots.length} séance${cleanSlots.length > 1 ? "s" : ""}).`,
  });
  recordAudit({ req, action: "suggested_edt.create", target: suggestion.id, detail: `${cleanSlots.length} créneau(x)` });
  res.status(201).json(suggestion);
});

router.patch("/suggested-edts/:id", requireAuth, requireRole("N1"), (req, res) => {
  const target = find("suggestedEdts", (item) => item.id === req.params.id);
  if (!target) return res.status(404).json({ error: "EDT suggéré introuvable." });
  if (!sameDepartment(target.department, req.user.department)) {
    return res.status(403).json({ error: "Accès refusé : cette proposition relève d'un autre département." });
  }
  const { status, n1Feedback, assignedRooms } = req.body ?? {};
  if (!STATUSES.includes(status) || status === "sent") {
    return res.status(400).json({ error: "Statut invalide (received, feasible ou conflict)." });
  }
  const ts = frTimestamp();
  const patch = {
    status,
    receivedAt: target.receivedAt ?? ts,
    ...(status === "received" ? {} : { reviewedAt: ts, n1Feedback: String(n1Feedback ?? "").trim().slice(0, 1000) }),
  };
  if (Array.isArray(assignedRooms)) {
    patch.slots = target.slots.map((slot, index) => ({ ...slot, assignedRoom: assignedRooms[index] ?? slot.assignedRoom ?? null }));
  }
  const updated = update("suggestedEdts", target.id, patch);
  const teacherMatricule = target.teacherMatricule ?? teacherMatriculeByName(target.teacher);
  const message =
    status === "received"
      ? "Le chef de département (N1) a accusé réception de votre proposition d'emploi du temps et vérifie sa faisabilité."
      : status === "feasible"
        ? `${patch.n1Feedback || "EDT suggéré validé et intégré."} Consultez votre onglet Emploi du temps.`
        : patch.n1Feedback || "Les créneaux proposés entrent en conflit avec l'EDT ou les salles disponibles.";
  createNotification({
    targetRoles: ["A2"],
    targetTeacher: teacherMatricule,
    targetTab: "schedule",
    targetId: target.id,
    title:
      status === "received"
        ? "Réception d'EDT suggéré confirmée"
        : status === "feasible"
          ? "EDT suggéré validé et intégré"
          : "EDT suggéré non réalisable",
    message,
  });
  recordAudit({ req, action: `suggested_edt.${status}`, target: target.id, detail: target.teacher });
  res.json(updated);
});

export default router;
