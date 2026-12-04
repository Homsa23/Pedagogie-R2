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
  validateSessionCandidate,
} from "../helpers.js";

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
  const level = levelOf(promo);
  return level?.status === "publie" || metaValue("edtStatus") === "publie";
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
  if (query.promo) items = items.filter((item) => item.promo === query.promo);
  if (query.group) items = items.filter((item) => item.group === query.group);
  if (query.teacher) {
    items = items.filter((item) => item.teacher === query.teacher);
  }
  if (query.day) items = items.filter((item) => item.day === query.day);
  return items;
}

router.get("/sessions", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  res.json(visibleSessions(req.user, req.query));
});

router.get("/sessions/:id", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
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
  if (isLevelPublished(candidate.promo)) {
    return res.status(409).json({
      error:
        "EDT publié et verrouillé (E-06). Toute modification doit passer par une demande de rattrapage.",
    });
  }
  const check = validateSessionCandidate(
    { ...candidate, promo: candidate.promo ?? "Licence 3" },
    list("sessions"),
    list("rooms"),
  );
  if (!check.ok) return res.status(409).json({ error: check.error });

  const session = insert("sessions", {
    ...candidate,
    promo: candidate.promo ?? "Licence 3",
    type: candidate.type ?? "CM",
    status: "brouillon",
  });
  setMeta("edtStatus", "brouillon");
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
  if (isLevelPublished(existing.promo)) {
    return res.status(409).json({
      error:
        "EDT publié et verrouillé (E-06). Toute modification doit passer par une demande de rattrapage.",
    });
  }
  const candidate = { ...existing, ...req.body, id: existing.id };
  const check = validateSessionCandidate(
    candidate,
    list("sessions"),
    list("rooms"),
  );
  if (!check.ok) return res.status(409).json({ error: check.error });
  const updated = update("sessions", existing.id, req.body);
  recordAudit({
    req,
    action: "EDT_UPDATE",
    target: existing.id,
    detail: `Mise à jour de ${updated.module} (${updated.group}).`,
  });
  res.json(updated);
});

router.delete("/sessions/:id", requireAuth, requireRole("N1"), (req, res) => {
  const existing = find("sessions", (item) => item.id === req.params.id);
  if (!existing) return res.status(404).json({ error: "Séance introuvable." });
  if (isLevelPublished(existing.promo)) {
    return res.status(409).json({
      error:
        "EDT publié et verrouillé (E-06). Toute modification doit passer par une demande de rattrapage.",
    });
  }
  remove("sessions", existing.id);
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
  if (level.status === "publie") {
    return res.status(409).json({
      error:
        "EDT publié et verrouillé (E-06). Toute modification doit passer par une demande de rattrapage.",
    });
  }
  const normalized = sessions.map((item) => ({
    ...item,
    promo: levelName ?? level.name,
    status: "brouillon",
  }));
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

router.post("/sessions/publish", requireAuth, requireRole("N1"), (req, res) => {
  const { levelId, levelName } = req.body ?? {};
  const level = find("levels", (item) => item.id === levelId);
  if (!level) return res.status(404).json({ error: "Niveau introuvable." });
  if (level.status === "publie") {
    return res
      .status(409)
      .json({ error: "Cet EDT est déjà publié et verrouillé." });
  }
  const promo = levelName ?? level.name;
  const levelSessions = filter("sessions", (item) => item.promo === promo);
  if (levelSessions.length === 0) {
    return res
      .status(409)
      .json({ error: "Aucune séance à publier pour ce niveau." });
  }
  levelSessions.forEach((item) =>
    update("sessions", item.id, { status: "publiee" }),
  );
  update("levels", level.id, { status: "publie" });
  setMeta("edtStatus", "publie");
  setMeta("edtPublishedAt", new Date().toISOString());

  createNotification({
    targetRoles: ["A1", "A2"],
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

router.get("/levels", requireAuth, requireRole(...ALL_ROLES), (_req, res) => {
  res.json(list("levels"));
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

router.get("/rooms", requireAuth, requireRole(...ALL_ROLES), (_req, res) => {
  res.json(list("rooms"));
});

router.patch("/rooms/:code", requireAuth, requireRole("N1"), (req, res) => {
  const room = find("rooms", (item) => item.code === req.params.code);
  if (!room) return res.status(404).json({ error: "Salle introuvable." });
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
  res.json(updated);
});

router.get("/modules", requireAuth, requireRole(...ALL_ROLES), (_req, res) => {
  res.json(list("modules"));
});

export default router;
