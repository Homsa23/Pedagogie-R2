import { OUT_OF_DEPARTMENT, departmentOfPromo, ownsPromo, scopeByPromo } from "../scope.js";
import { ROOM_NOT_ALLOCATED, canUseRoom, roomAvailability, roomDepartments, visibleRooms } from "../rooms.js";
import { departmentSlots, resolveSlot } from "../settings.js";
import express from "express";
import {
  find,
  filter,
  insert,
  list,
  remove,
  update,
} from "../db.js";
import { ALL_ROLES, requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import {
  createNotification,
  dayLabel,
  frTimestamp,
  slotRangeLabel,
  teacherMatriculeByName,
  validateSessionCandidate,
} from "../helpers.js";
import { WEEK_DAYS, allowedSlotIds, dayOfIso, frShortDate } from "../analytics.js";

const router = express.Router();

function metaValue(key, fallback = null) {
  const entry = find("meta", (item) => item.key === key);
  return entry ? entry.value : fallback;
}

function setMeta(key, value) {
  const entry = find("meta", (item) => item.key === key);
  if (entry) update("meta", entry.id, { value });
  else insert("meta", { key, value });
}

function levelOf(promo) {
  return find("levels", (item) => item.name === promo) ?? null;
}

function isLevelPublished(promo) {
  // Verrou par niveau : publier la L3 ne verrouille pas l'EDT des autres niveaux.
  const level = levelOf(promo);
  if (level) return level.status === "publie";
  return metaValue("edtStatus") === "publie";
}

function visibleSessions(user, query) {
  let items = list("sessions");
  if (user.role === "A1") {
    items = items.filter(
      (item) =>
        item.promo === user.promo &&
        (item.group === user.group || item.group === "Tous les groupes"),
    );
  }
  items = scopeByPromo(user, items);
  if (query.promo) items = items.filter((item) => item.promo === query.promo);
  if (query.group) items = items.filter((item) => item.group === query.group);
  if (query.teacher) {
    items = items.filter((item) => item.teacher === query.teacher);
  }
  if (query.day) items = items.filter((item) => item.day === query.day);
  return items;
}

const SLOT_ERROR = "Créneau hors de la grille horaire du département (RG-02).";

const LOCK_ERROR =
  "EDT publié et verrouillé (E-06). Toute modification doit passer par une demande de rattrapage ou être motivée (champ « reason », au moins 4 caractères).";

function changeReason(req) {
  const reason = String(req.body?.reason ?? "").trim();
  return reason.length >= 4 ? reason : null;
}

/** Séance ajoutée / déplacée / modifiée / annulée après publication → A1 du groupe + A2. */
function notifySessionChange(kind, before, after, reason) {
  const ref = after ?? before;
  const where = (item) => `${dayLabel(item.day)} ${slotRangeLabel(item.slot)} (${item.room})`;
  const titles = {
    create: `Nouvelle séance — ${ref.module}`,
    update: `Séance modifiée — ${ref.module}`,
    delete: `Séance annulée — ${ref.module}`,
  };
  // Construits à la demande : « before » est nul pour une création, « after » pour une suppression.
  const messages = {
    create: () => `${ref.module} (${ref.type} · ${ref.group}) ajoutée le ${where(ref)}. Motif : ${reason}`,
    update: () => `${ref.module} (${ref.type} · ${ref.group}) : ${where(before)} → ${where(after)}. Motif : ${reason}`,
    delete: () => `${ref.module} (${ref.type} · ${ref.group}) du ${where(ref)} est annulée. Motif : ${reason}`,
  };
  createNotification({
    targetRoles: ["A1"],
    targetPromo: ref.promo,
    targetGroup: ref.group,
    targetTab: "edt",
    targetId: ref.id,
    title: titles[kind],
    message: messages[kind](),
  });
  const teachers = new Set([before?.teacher, after?.teacher].filter(Boolean));
  teachers.forEach((name) => {
    const matricule = teacherMatriculeByName(name);
    if (!matricule) return;
    createNotification({
      targetRoles: ["A2"],
      targetTeacher: matricule,
      targetTab: "edt",
      targetId: ref.id,
      title: titles[kind],
      message: messages[kind](),
    });
  });
}

router.get("/sessions", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  res.json(visibleSessions(req.user, req.query));
});

router.get("/sessions/conflicts", requireAuth, requireRole("N1", "N2", "N3"), (req, res) => {
  if (req.query.promo && !ownsPromo(req.user, String(req.query.promo))) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  const conflicts = scopeByPromo(
    req.user,
    conflictReport(req.query.promo ? String(req.query.promo) : null).map((item) => ({ ...item, promo: find("sessions", (one) => one.id === item.sessionId)?.promo })),
  );
  res.json({ promo: req.query.promo ?? null, blocking: conflicts.length, conflicts });
});

router.get("/sessions/:id", requireAuth, requireRole(...ALL_ROLES), (req, res, next) => {
  const target = find("sessions", (item) => item.id === req.params.id);
  if (target && !ownsPromo(req.user, target.promo)) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  next();
}, (req, res) => {
  const session = find("sessions", (item) => item.id === req.params.id);
  if (!session) return res.status(404).json({ error: "Séance introuvable." });
  if (
    req.user.role === "A1" &&
    (session.promo !== req.user.promo ||
      (session.group !== req.user.group && session.group !== "Tous les groupes"))
  ) {
    return res.status(403).json({ error: "Accès refusé à cette séance." });
  }
  res.json(session);
});

router.post("/sessions", requireAuth, requireRole("N1"), (req, res) => {
  const candidate = req.body ?? {};
  if (!ownsPromo(req.user, candidate.promo ?? "Licence 3")) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  if (
    !candidate.day ||
    !candidate.slot ||
    !candidate.module ||
    !candidate.group ||
    !candidate.room ||
    !candidate.teacher
  ) {
    return res.status(400).json({ error: "Champs de séance incomplets." });
  }
  const slotId = resolveSlot(departmentOfPromo(candidate.promo ?? "Licence 3"), candidate.slot);
  if (!slotId) return res.status(400).json({ error: SLOT_ERROR });
  candidate.slot = slotId;
  if (!canUseRoom(req.user, candidate.room)) return res.status(403).json({ error: ROOM_NOT_ALLOCATED });
  const published = isLevelPublished(candidate.promo);
  const reason = changeReason(req);
  if (published && !reason) return res.status(409).json({ error: LOCK_ERROR });
  const check = validateSessionCandidate(
    { ...candidate, promo: candidate.promo ?? "Licence 3", type: candidate.type ?? "CM" },
    list("sessions"),
    list("rooms"),
  );
  if (!check.ok) return res.status(409).json({ error: check.error });

  const { reason: _reason, ...fields } = candidate;
  const session = insert("sessions", {
    ...fields,
    promo: candidate.promo ?? "Licence 3",
    type: candidate.type ?? "CM",
    status: published ? "publiee" : "brouillon",
  });
  if (published) notifySessionChange("create", null, session, reason);
  else setMeta("edtStatus", "brouillon");
  recordAudit({
    req,
    action: "EDT_CREATE",
    target: session.id,
    detail: `Création de séance ${session.module} (${session.group}) le ${session.day} ${session.slot}.`,
  });
  res.status(201).json(session);
});

router.put("/sessions/:id", requireAuth, requireRole("N1"), (req, res) => {
  const existing = find("sessions", (item) => item.id === req.params.id);
  if (!existing) return res.status(404).json({ error: "Séance introuvable." });
  if (!ownsPromo(req.user, existing.promo) || (req.body?.promo && !ownsPromo(req.user, req.body.promo))) {
    return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  }
  const published = isLevelPublished(existing.promo);
  const reason = changeReason(req);
  if (published && !reason) return res.status(409).json({ error: LOCK_ERROR });
  const { reason: _reason, id: _id, status: _status, ...patch } = req.body ?? {};
  if (patch.slot !== undefined) {
    const slotId = resolveSlot(departmentOfPromo(patch.promo ?? existing.promo), patch.slot);
    if (!slotId) return res.status(400).json({ error: SLOT_ERROR });
    patch.slot = slotId;
  }
  // Une salle déjà utilisée par la séance reste acceptée ; tout nouveau choix doit être attribué au département.
  if (patch.room && patch.room !== existing.room && !canUseRoom(req.user, patch.room)) {
    return res.status(403).json({ error: ROOM_NOT_ALLOCATED });
  }
  const candidate = { ...existing, ...patch, id: existing.id };
  const check = validateSessionCandidate(
    candidate,
    list("sessions"),
    list("rooms"),
  );
  if (!check.ok) return res.status(409).json({ error: check.error });
  const updated = update("sessions", existing.id, patch);
  if (published) notifySessionChange("update", existing, updated, reason);
  recordAudit({
    req,
    action: "EDT_UPDATE",
    target: existing.id,
    detail: `Mise à jour de ${updated.module} (${updated.group})${published ? ` après publication — ${reason}` : ""}.`,
  });
  res.json(updated);
});

router.delete("/sessions/:id", requireAuth, requireRole("N1"), (req, res) => {
  const existing = find("sessions", (item) => item.id === req.params.id);
  if (!existing) return res.status(404).json({ error: "Séance introuvable." });
  if (!ownsPromo(req.user, existing.promo)) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  const published = isLevelPublished(existing.promo);
  const reason = changeReason(req);
  if (published && !reason) return res.status(409).json({ error: LOCK_ERROR });
  remove("sessions", existing.id);
  if (published) notifySessionChange("delete", existing, null, reason);
  recordAudit({
    req,
    action: "EDT_DELETE",
    target: existing.id,
    detail: `Suppression de ${existing.module} (${existing.group}).`,
  });
  res.json({ ok: true });
});

router.post(
  "/sessions/validate",
  requireAuth,
  requireRole("N1"),
  (req, res) => {
    const { promo, sessions = [] } = req.body ?? {};
    if (promo && !ownsPromo(req.user, promo)) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
    const others = list("sessions").filter(
      (item) => item.promo !== (promo ?? item.promo),
    );
    const all = [...others, ...sessions];
    for (const candidate of sessions) {
      const check = validateSessionCandidate(candidate, all, list("rooms"));
      if (!check.ok) return res.status(409).json({ ok: false, error: check.error });
    }
    recordAudit({
      req,
      action: "EDT_VALIDATE",
      target: promo,
      detail: `Validation automatique de ${sessions.length} séances (${promo}).`,
    });
    res.json({ ok: true, checked: sessions.length });
  },
);

router.post("/sessions/bulk", requireAuth, requireRole("N1"), (req, res) => {
  const { levelId, levelName, sessions = [] } = req.body ?? {};
  const level = find("levels", (item) => item.id === levelId);
  if (!level) return res.status(404).json({ error: "Niveau introuvable." });
  if (!ownsPromo(req.user, level.name)) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  if (level.status === "publie") {
    return res.status(409).json({
      error:
        "EDT publié et verrouillé (E-06). Toute modification doit passer par une demande de rattrapage.",
    });
  }
  const levelDepartment = departmentOfPromo(level.name);
  const normalized = sessions.map((item) => ({
    ...item,
    slot: resolveSlot(levelDepartment, item.slot) ?? item.slot,
    promo: levelName ?? level.name,
    status: "brouillon",
  }));
  const offGrid = normalized.find((item) => !resolveSlot(levelDepartment, item.slot));
  if (offGrid) return res.status(400).json({ error: `${SLOT_ERROR} (${offGrid.module} : ${offGrid.slot})` });
  const previous = list("sessions");
  const unallocated = normalized.find(
    (item) => !canUseRoom(req.user, item.room) && !previous.some((old) => String(old.id) === String(item.id) && old.room === item.room),
  );
  if (unallocated) return res.status(403).json({ error: `${ROOM_NOT_ALLOCATED} (${unallocated.room})` });
  const others = list("sessions").filter(
    (item) => item.promo !== (levelName ?? level.name),
  );
  const all = [...others, ...normalized];
  for (const candidate of normalized) {
    const check = validateSessionCandidate(candidate, all, list("rooms"));
    if (!check.ok) return res.status(409).json({ error: check.error });
  }
  const promoName = levelName ?? level.name;
  const oldLevelSessions = list("sessions").filter(
    (item) => item.promo === promoName,
  );
  oldLevelSessions.forEach((item) => remove("sessions", item.id));
  const saved = normalized.map((item) =>
    insert("sessions", { ...item, promo: promoName }),
  );
  recordAudit({
    req,
    action: "EDT_SAVE",
    target: level.id,
    detail: `Enregistrement de ${saved.length} séances pour ${level.name}.`,
  });
  res.json({ ok: true, sessions: saved });
});

/** E-05 : rapport des conflits bloquants (RG-04 à RG-07, R13) des séances d'un niveau. */
function conflictReport(promo) {
  const all = list("sessions");
  const rooms = list("rooms");
  return all
    .filter((item) => !item.date && (!promo || item.promo === promo))
    .map((item) => ({ session: item, check: validateSessionCandidate(item, all, rooms) }))
    .filter(({ check }) => !check.ok)
    .map(({ session, check }) => ({
      sessionId: session.id,
      module: session.module,
      type: session.type,
      group: session.group,
      day: session.day,
      slot: session.slot,
      room: session.room,
      teacher: session.teacher,
      rule: check.rule,
      error: check.error,
    }));
}

router.post("/sessions/publish", requireAuth, requireRole("N1"), (req, res) => {
  const { levelId, levelName } = req.body ?? {};
  const level = find("levels", (item) => item.id === levelId);
  if (!level) return res.status(404).json({ error: "Niveau introuvable." });
  if (!ownsPromo(req.user, level.name)) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  if (level.status === "publie") {
    return res
      .status(409)
      .json({ error: "Cet EDT est déjà publié et verrouillé." });
  }
  const promo = levelName ?? level.name;
  // Semaine type uniquement : les rattrapages datés gardent leur statut.
  const levelSessions = filter("sessions", (item) => item.promo === promo && !item.date && item.status !== "rattrapage");
  if (levelSessions.length === 0) {
    return res
      .status(409)
      .json({ error: "Aucune séance à publier pour ce niveau." });
  }
  // E-05 : publication impossible tant qu'un conflit bloquant subsiste.
  const conflicts = conflictReport(promo);
  if (conflicts.length > 0) {
    return res.status(409).json({
      code: "BLOCKING_CONFLICTS",
      error: `Publication impossible (E-05) : ${conflicts.length} conflit(s) bloquant(s) à résoudre.`,
      conflicts,
    });
  }
  levelSessions.forEach((item) =>
    update("sessions", item.id, { status: "publiee" }),
  );
  update("levels", level.id, { status: "publie" });
  setMeta("edtStatus", "publie");
  setMeta("edtPublishedAt", new Date().toISOString());

  createNotification({
    targetRoles: ["A1", "A2"],
    targetPromo: promo,
    targetTab: "edt",
    targetId: level.id,
    title: `Emploi du temps publié — ${promo}`,
    message: `L'emploi du temps du niveau ${promo} a été validé, verrouillé et publié par le département (N1).`,
  });
  recordAudit({
    req,
    action: "EDT_PUBLISH",
    target: level.id,
    detail: `Publication et verrouillage de l'EDT ${promo} (${levelSessions.length} séances).`,
  });
  res.json({ ok: true, level: { ...level, status: "publie" } });
});

router.get("/sessions/meta/status", requireAuth, requireRole(...ALL_ROLES), (_req, res) => {
  res.json({
    edtStatus: metaValue("edtStatus", "brouillon"),
    publishedAt: metaValue("edtPublishedAt", null),
    levels: list("levels").map((item) => ({
      id: item.id,
      name: item.name,
      status: item.status ?? "brouillon",
    })),
  });
});

router.get("/levels", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  res.json(scopeByPromo(req.user, list("levels"), (item) => item.name));
});

router.post("/levels", requireAuth, requireRole("N1"), (req, res) => {
  const { name, group } = req.body ?? {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: "Nom du niveau requis." });
  }
  const exists = find(
    "levels",
    (item) => item.name.toLowerCase() === String(name).trim().toLowerCase(),
  );
  if (exists) return res.status(409).json({ error: "Ce niveau existe déjà." });
  const level = insert("levels", {
    name: String(name).trim(),
    department: req.user.department,
    groups: [String(group || "Groupe 1").trim()],
    modules: ["Tronc commun"],
    status: "brouillon",
  });
  recordAudit({
    req,
    action: "LEVEL_CREATE",
    target: level.id,
    detail: `Création du niveau ${level.name}.`,
  });
  res.status(201).json(level);
});

router.post(
  "/levels/:id/groups",
  requireAuth,
  requireRole("N1"),
  (req, res) => {
    const level = find("levels", (item) => item.id === req.params.id);
    if (!level) return res.status(404).json({ error: "Niveau introuvable." });
    if (!ownsPromo(req.user, level.name)) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
    const group = String(req.body?.group ?? "").trim();
    if (!group) return res.status(400).json({ error: "Nom du groupe requis." });
    if (!level.groups.includes(group)) {
      update("levels", level.id, { groups: [...level.groups, group] });
    }
    recordAudit({
      req,
      action: "LEVEL_ADD_GROUP",
      target: level.id,
      detail: `Ajout du groupe ${group} à ${level.name}.`,
    });
    res.json(update("levels", level.id, {}));
  },
);

const withDepartments = (room) => ({ ...room, departments: roomDepartments(room), shared: roomDepartments(room).length > 1 });

router.get("/rooms", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  res.json(visibleRooms(req.user).map(withDepartments));
});

/** État en direct des salles sur (jour, créneau), conflits évalués sur toute la faculté (RG-05). */
router.get("/rooms/availability", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  const day = String(req.query.day ?? "");
  if (!WEEK_DAYS.includes(day)) return res.status(400).json({ error: "Jour invalide (dimanche au jeudi)." });
  const department = req.user.role === "N1" ? req.user.department : departmentOfPromo(req.query.promo ?? req.user.promo ?? "Licence 3");
  const slot = resolveSlot(department, req.query.slot);
  if (!slot) return res.status(400).json({ error: SLOT_ERROR });
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date ?? "")) ? String(req.query.date) : null;
  res.json(
    roomAvailability({
      rooms: visibleRooms(req.user),
      sessions: list("sessions"),
      day,
      slot,
      date,
      excludeId: req.query.exclude ? String(req.query.exclude) : null,
    }),
  );
});

const ROOM_TYPES = ["Amphi", "TD", "TP"];
const ROOM_STATUSES = ["available", "maintenance"];

/** Départements valides (référentiel) ; null si la liste est invalide. */
function cleanDepartments(value) {
  if (!Array.isArray(value)) return null;
  const known = list("departments").map((item) => item.name);
  const cleaned = [];
  for (const raw of value) {
    const match = known.find((name) => name === String(raw).trim());
    if (!match) return null;
    if (!cleaned.includes(match)) cleaned.push(match);
  }
  return cleaned;
}

/** C-02 : le doyen (N2) ajoute une salle au parc de la faculté. */
router.post("/rooms", requireAuth, requireRole("N2"), (req, res) => {
  const body = req.body ?? {};
  const code = String(body.code ?? "").trim().replace(/\s+/g, " ");
  const building = String(body.building ?? "").trim();
  const capacity = Number(body.capacity);
  const status = body.status ?? "available";
  if (code.length < 2 || code.length > 40) return res.status(400).json({ error: "Code de salle requis (2 à 40 caractères)." });
  if (!ROOM_TYPES.includes(body.type)) return res.status(400).json({ error: "Type de salle invalide (Amphi, TD ou TP)." });
  if (!building || building.length > 40) return res.status(400).json({ error: "Bâtiment requis (40 caractères au plus)." });
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000) return res.status(400).json({ error: "Capacité : entier entre 1 et 1000 places." });
  if (!ROOM_STATUSES.includes(status)) return res.status(400).json({ error: "Statut invalide (available ou maintenance)." });
  const departments = cleanDepartments(body.departments ?? []);
  if (!departments) return res.status(400).json({ error: "Département inconnu dans l'attribution de la salle." });
  if (find("rooms", (item) => item.code.toLowerCase() === code.toLowerCase())) {
    return res.status(409).json({ error: `La salle ${code} existe déjà.` });
  }
  const room = insert("rooms", {
    code,
    type: body.type,
    building,
    capacity,
    status,
    note: status === "maintenance" ? "Maintenance R13 activée" : "",
    departments,
  });
  departments.forEach((department) =>
    createNotification({
      targetRoles: ["N1"],
      targetDepartment: department,
      targetTab: "salles",
      targetId: room.code,
      title: `Nouvelle salle attribuée — ${room.code}`,
      message: `Le Doyen a attribué ${room.code} (${room.type} · ${room.capacity} places · ${room.building}) à votre département${departments.length > 1 ? ` (partagée : ${departments.join(", ")})` : ""}.`,
    }),
  );
  recordAudit({
    req,
    action: "ROOM_CREATE",
    target: room.code,
    detail: `Création de la salle ${room.code} (${room.type}, ${room.capacity} places, ${room.building}) — ${departments.join(", ") || "aucun département"}.`,
    meta: { departments, status },
  });
  res.status(201).json(withDepartments(room));
});

/** C-02 / RG-05 : le doyen attribue une salle à un ou plusieurs départements (salle partagée). */
router.patch("/rooms/:code/departments", requireAuth, requireRole("N2"), (req, res) => {
  const room = find("rooms", (item) => item.code === req.params.code);
  if (!room) return res.status(404).json({ error: "Salle introuvable." });
  const departments = cleanDepartments(req.body?.departments);
  if (!departments) return res.status(400).json({ error: "Liste de départements invalide." });
  const before = roomDepartments(room);
  const added = departments.filter((dep) => !before.includes(dep));
  const removed = before.filter((dep) => !departments.includes(dep));
  const updated = update("rooms", room.id, { departments });
  added.forEach((department) =>
    createNotification({
      targetRoles: ["N1"],
      targetDepartment: department,
      targetTab: "salles",
      targetId: room.code,
      title: `Salle attribuée — ${room.code}`,
      message: `Le Doyen a attribué ${room.code} à votre département${departments.length > 1 ? ` (partagée : ${departments.join(", ")})` : ""}.`,
    }),
  );
  removed.forEach((department) =>
    createNotification({
      targetRoles: ["N1"],
      targetDepartment: department,
      targetTab: "salles",
      targetId: room.code,
      title: `Salle retirée — ${room.code}`,
      message: `Le Doyen a retiré ${room.code} des salles de votre département. Les séances déjà programmées restent en place ; choisissez une autre salle pour les nouvelles séances.`,
    }),
  );
  recordAudit({
    req,
    action: "ROOM_ALLOCATION_UPDATE",
    target: room.code,
    detail: `Attribution de ${room.code} : ${before.join(", ") || "aucun"} → ${departments.join(", ") || "aucun"}.`,
    meta: { before, after: departments, added, removed },
  });
  res.json(withDepartments(updated));
});

router.patch("/rooms/:code", requireAuth, requireRole("N1", "N2"), (req, res) => {
  const room = find("rooms", (item) => item.code === req.params.code);
  if (!room) return res.status(404).json({ error: "Salle introuvable." });
  if (!canUseRoom(req.user, room.code)) return res.status(403).json({ error: ROOM_NOT_ALLOCATED });
  if (req.body?.status !== undefined && !ROOM_STATUSES.includes(req.body.status)) {
    return res.status(400).json({ error: "Statut invalide (available ou maintenance)." });
  }
  const nextStatus =
    req.body?.status ??
    (room.status === "maintenance" ? "available" : "maintenance");
  const updated = update("rooms", room.id, {
    status: nextStatus,
    note:
      nextStatus === "maintenance"
        ? "Maintenance R13 activée"
        : "",
  });
  recordAudit({
    req,
    action: "R13_ROOM_STATUS",
    target: room.code,
    detail: `Salle ${room.code} passée en ${nextStatus}.`,
  });
  res.json(withDepartments(updated));
});

router.get("/modules", requireAuth, requireRole(...ALL_ROLES), (_req, res) => {
  res.json(list("modules"));
});

/* -------------------------------------------------------------------------- */
/*  Examens (EMD) — planning, conflits salle / surveillant / section          */
/* -------------------------------------------------------------------------- */

const EXAM_GROUP_ALL = "Tous les groupes";

function sameSection(a, b) {
  return a.promo === b.promo && (a.group === b.group || a.group === EXAM_GROUP_ALL || b.group === EXAM_GROUP_ALL);
}

/** Contrôles E-02 / R13 d'un examen candidat. */
function validateExam(candidate, exams) {
  if (!candidate.module || !candidate.promo || !candidate.date || !candidate.slot || !candidate.room) {
    return "Module, promo, date, créneau et salle sont obligatoires.";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate.date) || ["vendredi", "samedi"].includes(dayOfIso(candidate.date))) {
    return "Date d'examen invalide (dimanche au jeudi).";
  }
  if (!allowedSlotIds(departmentSlots(departmentOfPromo(candidate.promo))).includes(candidate.slot)) return "Créneau d'examen invalide.";
  if (!find("modules", (item) => item.name === candidate.module)) return "Module inconnu.";
  const room = find("rooms", (item) => item.code === candidate.room);
  if (!room) return "Salle introuvable dans le référentiel R13.";
  if (room.status === "maintenance") return `Refus R13 : ${room.code} est marquée « Maintenance ».`;
  const proctors = candidate.proctors ?? [];
  if (proctors.length === 0) return "Désignez au moins un enseignant surveillant.";
  const teacherNames = new Set(filter("users", (item) => item.role === "A2").map((item) => item.name));
  const unknown = proctors.find((name) => !teacherNames.has(name));
  if (unknown) return `Surveillant inconnu : ${unknown}.`;
  const sameSlot = exams.filter(
    (item) => item.id !== candidate.id && item.date === candidate.date && item.slot === candidate.slot && item.status !== "annule",
  );
  const roomClash = sameSlot.find((item) => item.room === candidate.room);
  if (roomClash) return `Conflit salle (E-02) : ${candidate.room} accueille déjà l'examen de ${roomClash.module} sur ce créneau.`;
  for (const name of proctors) {
    const clash = sameSlot.find((item) => (item.proctors ?? []).includes(name));
    if (clash) return `Conflit surveillant (E-02) : ${name} surveille déjà ${clash.module} sur ce créneau.`;
  }
  const sectionClash = sameSlot.find((item) => sameSection(item, candidate));
  if (sectionClash) return `Conflit section (E-02) : ${candidate.promo} · ${candidate.group} passe déjà ${sectionClash.module} sur ce créneau.`;
  return null;
}

function normalizeExam(body, base = {}) {
  const merged = { ...base, ...body };
  return {
    module: String(merged.module ?? "").trim(),
    promo: String(merged.promo ?? "Licence 3").trim(),
    group: String(merged.group ?? EXAM_GROUP_ALL).trim() || EXAM_GROUP_ALL,
    date: String(merged.date ?? "").slice(0, 10),
    slot: String(merged.slot ?? "").trim(),
    room: String(merged.room ?? "").trim(),
    proctors: (Array.isArray(merged.proctors) ? merged.proctors : String(merged.proctors ?? "").split(","))
      .map((name) => String(name).trim())
      .filter(Boolean),
    kind: "EMD",
  };
}

function visibleExams(user) {
  const all = list("examSessions").filter((item) => item.status !== "annule");
  if (user.role === "A1") {
    return all.filter(
      (item) => item.status === "publie" && item.promo === user.promo && (item.group === EXAM_GROUP_ALL || item.group === user.group),
    );
  }
  if (user.role === "A2") {
    return all.filter((item) => item.status === "publie" || (item.proctors ?? []).includes(user.name));
  }
  return scopeByPromo(user, all);
}

export function sortExams(items) {
  return [...items].sort((a, b) => `${a.date}${a.slot}${a.module}`.localeCompare(`${b.date}${b.slot}${b.module}`));
}

function notifyExam(exam, title, message) {
  createNotification({
    targetRoles: ["A1"],
    targetPromo: exam.promo,
    targetGroup: exam.group,
    targetTab: "emd",
    targetId: exam.id,
    title,
    message,
  });
  (exam.proctors ?? []).forEach((name) => {
    const matricule = teacherMatriculeByName(name);
    if (matricule) {
      createNotification({ targetRoles: ["A2"], targetTeacher: matricule, targetTab: "emd", targetId: exam.id, title, message });
    }
  });
}

const examWhen = (exam) => `${dayLabel(dayOfIso(exam.date))} ${frShortDate(exam.date)} · ${slotRangeLabel(exam.slot)} (${exam.room})`;

router.get("/exams", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  let items = visibleExams(req.user);
  if (req.query.promo) items = items.filter((item) => item.promo === req.query.promo);
  res.json(sortExams(items));
});

router.post("/exams", requireAuth, requireRole("N1"), (req, res) => {
  const candidate = normalizeExam(req.body ?? {});
  if (!ownsPromo(req.user, candidate.promo)) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  candidate.slot = resolveSlot(departmentOfPromo(candidate.promo), candidate.slot) ?? candidate.slot;
  if (candidate.room && !canUseRoom(req.user, candidate.room)) return res.status(403).json({ error: ROOM_NOT_ALLOCATED });
  const error = validateExam(candidate, list("examSessions"));
  if (error) return res.status(error.startsWith("Conflit") || error.startsWith("Refus") ? 409 : 400).json({ error });
  const exam = insert("examSessions", {
    ...candidate,
    status: "brouillon",
    createdBy: req.user.name,
    createdAtIso: new Date().toISOString(),
  });
  recordAudit({ req, action: "EMD_CREATE", target: exam.id, detail: `Examen ${exam.module} (${exam.promo} · ${exam.group}) le ${exam.date} ${exam.slot} en ${exam.room}.` });
  res.status(201).json(exam);
});

router.put("/exams/:id", requireAuth, requireRole("N1"), (req, res) => {
  const existing = find("examSessions", (item) => item.id === req.params.id);
  if (!existing || existing.status === "annule") return res.status(404).json({ error: "Examen introuvable." });
  if (!ownsPromo(req.user, existing.promo) || (req.body?.promo && !ownsPromo(req.user, req.body.promo))) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  const reason = changeReason(req);
  if (existing.status === "publie" && !reason) {
    return res.status(409).json({ error: "Planning EMD publié : motif obligatoire (au moins 4 caractères) pour toute modification." });
  }
  const candidate = { ...normalizeExam(req.body ?? {}, existing), id: existing.id };
  candidate.slot = resolveSlot(departmentOfPromo(candidate.promo), candidate.slot) ?? candidate.slot;
  if (candidate.room !== existing.room && !canUseRoom(req.user, candidate.room)) return res.status(403).json({ error: ROOM_NOT_ALLOCATED });
  const error = validateExam(candidate, list("examSessions"));
  if (error) return res.status(error.startsWith("Conflit") || error.startsWith("Refus") ? 409 : 400).json({ error });
  const updated = update("examSessions", existing.id, { ...candidate, updatedAtIso: new Date().toISOString() });
  if (existing.status === "publie") {
    notifyExam(updated, `Examen modifié — ${updated.module}`, `${updated.module} : ${examWhen(existing)} → ${examWhen(updated)}. Motif : ${reason}`);
  }
  recordAudit({ req, action: "EMD_UPDATE", target: existing.id, detail: `Examen ${updated.module} mis à jour${reason ? ` — ${reason}` : ""}.` });
  res.json(updated);
});

router.delete("/exams/:id", requireAuth, requireRole("N1"), (req, res) => {
  const existing = find("examSessions", (item) => item.id === req.params.id);
  if (!existing || existing.status === "annule") return res.status(404).json({ error: "Examen introuvable." });
  if (!ownsPromo(req.user, existing.promo) || (req.body?.promo && !ownsPromo(req.user, req.body.promo))) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  const reason = changeReason(req);
  if (existing.status === "publie") {
    if (!reason) return res.status(409).json({ error: "Planning EMD publié : motif obligatoire (au moins 4 caractères) pour annuler un examen." });
    update("examSessions", existing.id, { status: "annule", cancelReason: reason });
    notifyExam(existing, `Examen annulé — ${existing.module}`, `L'examen de ${existing.module} du ${examWhen(existing)} est annulé. Motif : ${reason}`);
  } else {
    remove("examSessions", existing.id);
  }
  recordAudit({ req, action: "EMD_DELETE", target: existing.id, detail: `Examen ${existing.module} supprimé${reason ? ` — ${reason}` : ""}.` });
  res.json({ ok: true });
});

router.post("/exams/publish", requireAuth, requireRole("N1"), (req, res) => {
  const promo = req.body?.promo ? String(req.body.promo) : null;
  if (promo && !ownsPromo(req.user, promo)) return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  const drafts = filter("examSessions", (item) => item.status === "brouillon" && (!promo || item.promo === promo) && ownsPromo(req.user, item.promo));
  if (drafts.length === 0) return res.status(409).json({ error: "Aucun examen en brouillon à publier." });
  const publishedAt = frTimestamp();
  drafts.forEach((item) => update("examSessions", item.id, { status: "publie", publishedAt }));
  const promos = [...new Set(drafts.map((item) => item.promo))];
  promos.forEach((name) => {
    const count = drafts.filter((item) => item.promo === name).length;
    createNotification({
      targetRoles: ["A1"],
      targetPromo: name,
      targetTab: "emd",
      title: `Planning des examens (EMD) publié — ${name}`,
      message: `${count} examen(s) programmé(s) pour ${name}. Consultez dates, salles et horaires dans votre espace.`,
    });
  });
  const proctors = new Set(drafts.flatMap((item) => item.proctors ?? []));
  proctors.forEach((name) => {
    const matricule = teacherMatriculeByName(name);
    if (!matricule) return;
    const mine = drafts.filter((item) => (item.proctors ?? []).includes(name));
    createNotification({
      targetRoles: ["A2"],
      targetTeacher: matricule,
      targetTab: "emd",
      title: "Surveillances d'examens (EMD) publiées",
      message: `Vous surveillez : ${mine.map((item) => `${item.module} (${frShortDate(item.date)} ${item.slot}, ${item.room})`).join(" ; ")}.`,
    });
  });
  recordAudit({ req, action: "EMD_PUBLISH", target: promo ?? "all", detail: `Publication de ${drafts.length} examen(s) (${promos.join(", ")}).` });
  res.json({ ok: true, published: drafts.length });
});

export default router;
