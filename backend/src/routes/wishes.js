import { departmentOfPromo, userDepartments } from "../scope.js";
import express from "express";
import { filter, find, insert, list, update } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import { createNotification, dayLabel, frTimestamp, sameDepartment, slotRangeLabel } from "../helpers.js";
import {
  SESSION_TYPES,
  WISH_MESSAGES,
  buildModulesByYear,
  computeAutoAssignments,
  moduleYear,
  normalizeYear,
  validateWishPayload,
} from "../wishLogic.js";

/**
 * Vœux enseignants & attribution des modules (M0 / V-02 – V-07).
 *  - A2 propose ≥ 3 modules classés + créneaux souhaités ;
 *  - N1 approuve, réaffecte (autre module + motif) ou refuse ;
 *  - N1 attribue les modules année par année (automatique ou manuel).
 */
const router = express.Router();

const STATUS_LABELS = {
  pending: "En attente",
  approved: "Approuvée",
  reassigned: "Réaffectée",
  rejected: "Refusée",
};

function slotsLabel(slots) {
  return (slots ?? [])
    .map((slot) => `${dayLabel(slot.day)} ${slotRangeLabel(slot.slot)}`)
    .join(", ");
}

/** N1 ne voit que son département ; N2 / N3 voient l'ensemble. */
function scopedWishes(user) {
  const all = list("wishes");
  if (user.role === "A2") return all.filter((item) => item.teacherMatricule === user.matricule);
  if (user.role === "N1" && user.department) {
    return all.filter((item) => !item.department || sameDepartment(item.department, user.department));
  }
  return all;
}

function resolveModules(raw) {
  const modules = list("modules");
  const resolved = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const module = modules.find(
      (entry) =>
        (item?.moduleId && entry.id === item.moduleId) ||
        (item?.moduleName && entry.name === item.moduleName),
    );
    if (!module) return null;
    const type = String(item?.type ?? module.types?.[0] ?? "CM").toUpperCase();
    if (!SESSION_TYPES.includes(type)) return null;
    resolved.push({ moduleId: module.id, moduleName: module.name, year: moduleYear(module), type });
  }
  return resolved;
}

function teacherByMatricule(matricule) {
  return find("users", (item) => item.matricule === matricule && item.role === "A2");
}

/** Enregistre (ou remplace) l'attribution d'un module. */
function upsertAssignment(module, data) {
  const existing = find("moduleAssignments", (item) => item.moduleName === module.moduleName);
  const record = {
    moduleId: module.moduleId ?? null,
    moduleName: module.moduleName,
    year: module.year,
    type: module.type ?? data.type ?? "CM",
    assignedAt: new Date().toISOString(),
    ...data,
  };
  return existing ? update("moduleAssignments", existing.id, record) : insert("moduleAssignments", record);
}

function notifyTeacher(matricule, title, message, targetId = null) {
  createNotification({ targetRoles: ["A2"], recipientMatricule: matricule, targetTab: "wishes", targetId, title, message });
}

/* -------------------------------------------------------------------------- */
/*  Propositions (A2) et consultation                                         */
/* -------------------------------------------------------------------------- */

router.get("/wishes", requireAuth, requireRole("A2", "N1", "N2", "N3"), (req, res) => {
  const items = [...scopedWishes(req.user)].sort((a, b) =>
    String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")),
  );
  res.json(items);
});

router.get(
  "/wishes/modules-by-year",
  requireAuth,
  requireRole("N1", "N2", "N3", "A2"),
  (req, res) => {
    // A2 consulte le catalogue (pour composer ses vœux) sans voir les vœux des collègues.
    const wishes = req.user.role === "A2" ? [] : scopedWishes(req.user);
    // Catalogue du département : N1 le sien, A2 ceux où il intervient.
    const departments = req.user.role === "N1" ? [req.user.department] : req.user.role === "A2" ? userDepartments(req.user) : null;
    const modules = departments
      ? list("modules").filter((mod) => !mod.promo || departments.some((dep) => sameDepartment(dep, departmentOfPromo(mod.promo))))
      : list("modules");
    const years = buildModulesByYear(
      modules,
      wishes,
      list("moduleAssignments"),
      { year: req.query.year },
    );
    res.json({ years });
  },
);

router.post("/wishes", requireAuth, requireRole("A2"), (req, res) => {
  const check = validateWishPayload(req.body ?? {}, list("modules"));
  if (!check.ok) return res.status(400).json({ error: check.error });

  const now = new Date().toISOString();
  const existing = find(
    "wishes",
    (item) => item.teacherMatricule === req.user.matricule,
  );
  const base = {
    ...check.value,
    teacherMatricule: req.user.matricule,
    teacherName: req.user.name,
    department: req.user.department ?? null,
    status: "pending",
    approvedModules: [],
    assignedModules: [],
    decisionNote: "",
    decidedBy: null,
    decidedAt: null,
    updatedAt: now,
  };
  const wish = existing
    ? update("wishes", existing.id, { ...base, resubmittedAt: now })
    : insert("wishes", { ...base, createdAt: now });

  const modulesText = wish.choices.map((item) => `${item.rank}. ${item.moduleName} (${item.type})`).join(" · ");
  createNotification({
    targetRoles: ["N1"],
    targetDepartment: req.user.department,
    targetTab: "demandes",
    targetId: wish.id,
    title: "Nouvelle proposition de modules (vœux)",
    message: `${req.user.name} propose : ${modulesText} — créneaux souhaités : ${slotsLabel(wish.preferredSlots)}.`,
  });
  recordAudit({
    req,
    action: "WISH_SUBMIT",
    target: wish.id,
    detail: `Proposition de ${wish.choices.length} modules et ${wish.preferredSlots.length} créneaux souhaités${existing ? " (nouvelle version)" : ""}.`,
    meta: { modules: wish.choices.map((item) => item.moduleName) },
  });
  res.status(existing ? 200 : 201).json(wish);
});

/* -------------------------------------------------------------------------- */
/*  Décision du chef de département (N1)                                      */
/* -------------------------------------------------------------------------- */

router.post("/wishes/:id/decision", requireAuth, requireRole("N1"), (req, res) => {
  const wish = scopedWishes(req.user).find((item) => item.id === req.params.id);
  if (!wish) return res.status(404).json({ error: "Proposition introuvable." });

  const raw = String(req.body?.decision ?? "");
  const decision = raw === "modify" ? "reassign" : raw;
  if (!["approve", "reassign", "reject"].includes(decision)) {
    return res.status(400).json({ error: "Décision invalide (approve, reassign ou reject)." });
  }
  const reason = String(req.body?.reason ?? req.body?.decisionNote ?? "").trim();
  const decidedAt = frTimestamp();
  let patch;

  if (decision === "approve") {
    const approvedModules = req.body?.approvedModules
      ? resolveModules(req.body.approvedModules)
      : wish.choices.map(({ moduleId, moduleName, year, type }) => ({ moduleId, moduleName, year, type }));
    if (!approvedModules) return res.status(400).json({ error: WISH_MESSAGES.unknownModule });
    patch = { status: "approved", approvedModules, assignedModules: [], decisionNote: reason };
  } else if (decision === "reassign") {
    const assignedModules = resolveModules(req.body?.assignedModules);
    if (!assignedModules) return res.status(400).json({ error: WISH_MESSAGES.unknownModule });
    if (assignedModules.length === 0) {
      return res.status(400).json({ error: "Sélectionnez au moins un module à attribuer." });
    }
    if (reason.length < 4) {
      return res.status(400).json({
        error: "Un motif d'au moins 4 caractères est obligatoire pour attribuer un autre module.",
      });
    }
    patch = { status: "reassigned", assignedModules, approvedModules: [], decisionNote: reason };
  } else {
    if (reason.length < 4) {
      return res.status(400).json({ error: "Le motif de refus (au moins 4 caractères) est obligatoire." });
    }
    patch = { status: "rejected", approvedModules: [], assignedModules: [], decisionNote: reason };
  }

  const updated = update("wishes", wish.id, {
    ...patch,
    decidedBy: req.user.name,
    decidedAt,
    updatedAt: new Date().toISOString(),
  });

  // La réaffectation attribue immédiatement le(s) module(s) imposé(s).
  if (decision === "reassign") {
    updated.assignedModules.forEach((module) =>
      upsertAssignment(module, {
        teacherMatricule: wish.teacherMatricule,
        teacherName: wish.teacherName,
        assignedBy: "manual",
        assignedByName: req.user.name,
        sourceRank: null,
        matchedSlots: [],
        wishId: wish.id,
      }),
    );
  }

  const moduleList = (items) => items.map((item) => `${item.moduleName} (${item.year} · ${item.type})`).join(", ");
  const messages = {
    approve: [
      "Proposition de modules approuvée",
      `Le chef de département a approuvé vos vœux : ${moduleList(updated.approvedModules)} — créneaux : ${slotsLabel(wish.preferredSlots)}.`,
    ],
    reassign: [
      "Module réaffecté par le chef de département",
      `Nouveau module attribué : ${moduleList(updated.assignedModules)}. Motif : ${reason}`,
    ],
    reject: [
      "Proposition de modules refusée",
      `Votre proposition a été refusée (motif : ${reason}). Vous pouvez soumettre une nouvelle proposition.`,
    ],
  };
  notifyTeacher(wish.teacherMatricule, ...messages[decision], wish.id);
  recordAudit({
    req,
    action: { approve: "WISH_APPROVE", reassign: "WISH_REASSIGN", reject: "WISH_REJECT" }[decision],
    target: wish.id,
    detail: `Vœux de ${wish.teacherName} : ${STATUS_LABELS[updated.status]}${reason ? ` — ${reason}` : ""}.`,
    meta: {
      decision,
      teacherMatricule: wish.teacherMatricule,
      assignedModules: updated.assignedModules.map((item) => item.moduleName),
    },
  });
  res.json(updated);
});

/* -------------------------------------------------------------------------- */
/*  Attribution des modules année par année (N1)                              */
/* -------------------------------------------------------------------------- */

/** Créneaux déjà occupés dans l'EDT, par enseignant (matricule). */
function busySlotsByTeacher() {
  const teachers = filter("users", (item) => item.role === "A2");
  const byName = new Map(teachers.map((item) => [item.name, item.matricule]));
  const busy = {};
  list("sessions").forEach((session) => {
    const matricule = byName.get(session.teacher);
    if (!matricule) return;
    (busy[matricule] ??= new Set()).add(`${session.day}:${session.slot}`);
  });
  return busy;
}

router.post("/wishes/auto-assign", requireAuth, requireRole("N1"), (req, res) => {
  const year = req.body?.year ? normalizeYear(req.body.year) : null;
  if (req.body?.year && !year) return res.status(400).json({ error: "Année inconnue." });
  const moduleName = req.body?.moduleName ? String(req.body.moduleName) : null;
  if (moduleName && !find("modules", (item) => item.name === moduleName)) {
    return res.status(400).json({ error: WISH_MESSAGES.unknownModule });
  }

  const proposals = computeAutoAssignments(
    list("modules"),
    scopedWishes(req.user),
    list("moduleAssignments"),
    { year, moduleName },
    { busySlots: busySlotsByTeacher() },
  );

  const assignments = proposals.map((proposal) => {
    const record = upsertAssignment(proposal, {
      teacherMatricule: proposal.teacherMatricule,
      teacherName: proposal.teacherName,
      type: proposal.type,
      assignedBy: "auto",
      assignedByName: req.user.name,
      sourceRank: proposal.sourceRank,
      matchedSlots: proposal.matchedSlots,
      wishId: proposal.wishId,
    });
    recordAudit({
      req,
      action: "MODULE_AUTO_ASSIGN",
      target: record.id,
      detail: `${proposal.moduleName} (${proposal.year}) → ${proposal.teacherName} (choix #${proposal.sourceRank}, score ${proposal.score}).`,
      meta: {
        moduleName: proposal.moduleName,
        year: proposal.year,
        teacherMatricule: proposal.teacherMatricule,
        sourceRank: proposal.sourceRank,
        matchedSlots: proposal.matchedSlots,
      },
    });
    return record;
  });

  // Une notification par enseignant, récapitulant ses modules.
  const byTeacher = new Map();
  assignments.forEach((item) => {
    byTeacher.set(item.teacherMatricule, [...(byTeacher.get(item.teacherMatricule) ?? []), item]);
  });
  byTeacher.forEach((items, matricule) =>
    notifyTeacher(
      matricule,
      "Modules attribués (sélection automatique)",
      `Selon vos vœux : ${items.map((item) => `${item.moduleName} (${item.year} · ${item.type}, choix #${item.sourceRank})`).join(", ")}.`,
    ),
  );

  res.json({
    assigned: assignments,
    count: assignments.length,
    years: buildModulesByYear(list("modules"), scopedWishes(req.user), list("moduleAssignments")),
  });
});

router.post("/wishes/assign", requireAuth, requireRole("N1"), (req, res) => {
  const [module] = resolveModules([{ moduleName: req.body?.moduleName, moduleId: req.body?.moduleId, type: req.body?.type }]) ?? [];
  if (!module) return res.status(400).json({ error: WISH_MESSAGES.unknownModule });
  const teacher = teacherByMatricule(String(req.body?.teacherMatricule ?? ""));
  if (!teacher) return res.status(400).json({ error: "Enseignant introuvable." });

  const wish = find("wishes", (item) => item.teacherMatricule === teacher.matricule);
  const choice = wish?.choices?.find((item) => item.moduleName === module.moduleName);
  const record = upsertAssignment(
    { ...module, type: req.body?.type ? module.type : (choice?.type ?? module.type) },
    {
      teacherMatricule: teacher.matricule,
      teacherName: teacher.name,
      assignedBy: "manual",
      assignedByName: req.user.name,
      sourceRank: choice?.rank ?? null,
      matchedSlots: [],
      wishId: wish?.id ?? null,
    },
  );
  notifyTeacher(
    teacher.matricule,
    "Module attribué par le chef de département",
    `${record.moduleName} (${record.year} · ${record.type}) vous a été attribué.`,
  );
  recordAudit({
    req,
    action: "MODULE_MANUAL_ASSIGN",
    target: record.id,
    detail: `${record.moduleName} (${record.year}) attribué manuellement à ${teacher.name}.`,
    meta: { moduleName: record.moduleName, year: record.year, teacherMatricule: teacher.matricule },
  });
  res.json(record);
});

export default router;
