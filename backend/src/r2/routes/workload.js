import express from "express";
import { find, insert, list, remove, replaceCollection, update } from "../../db.js";
import { requireAuth, requireRole } from "../../auth.js";
import { coverage, expandNeeds, proposeAssignments, unitKey } from "../assign.js";
import { WEEK_DAYS, isoDate, now, ref, targetLabel, teacherLoad } from "../engine.js";
import {
  canSeeDepartment,
  headOf,
  lateTeachers,
  notify,
  ownDepartment,
  permanentTeachers,
  regenerateDated,
  remindLateTeachers,
  trace,
} from "../services.js";

const router = express.Router();
router.use(requireAuth);

function campaignOr404(req, res) {
  const campaign = find("campaigns", (c) => c.id === req.params.id);
  if (!campaign) {
    res.status(404).json({ error: "Campagne introuvable." });
    return null;
  }
  return campaign;
}

function canReadCampaign(user, campaign) {
  if (["N1", "N2", "N3"].includes(user.role)) return canSeeDepartment(user, campaign.departmentId);
  if (user.role === "A2") return ref.teacher(user.teacherId)?.departmentIds.includes(campaign.departmentId);
  return false;
}

function isLocked(campaign) {
  return campaign.status !== "ouverte" || isoDate(now()) > campaign.closeAt;
}

function teacherSummary(campaign) {
  const teachers = list("teachers").filter((t) => t.departmentIds.includes(campaign.departmentId));
  return teachers.map((t) => ({
    id: t.id,
    name: t.name,
    grade: t.grade,
    type: t.type,
    ...teacherLoad(t.id, campaign.departmentId),
  }));
}

function campaignView(campaign) {
  const permanents = permanentTeachers(campaign.departmentId);
  const late = lateTeachers(campaign);
  const units = coverage(campaign);
  return {
    ...campaign,
    locked: isLocked(campaign),
    tracking: {
      submitted: permanents.length - late.length,
      total: permanents.length,
      rate: permanents.length ? Math.round(((permanents.length - late.length) / permanents.length) * 100) : 0,
      late: late.map((t) => ({ id: t.id, name: t.name, grade: t.grade })),
    },
    coverageStats: {
      units: units.length,
      covered: units.filter((u) => u.covered).length,
      uncovered: units.filter((u) => !u.covered).length,
    },
  };
}

/* ------------------------------ V-01 Campagne ------------------------------ */

router.get("/campaigns", requireRole("A2", "N1", "N2", "N3"), (req, res) => {
  const items = list("campaigns").filter((c) => canReadCampaign(req.user, c));
  res.json(items.map(campaignView));
});

router.get("/campaigns/:id", requireRole("A2", "N1", "N2", "N3"), (req, res) => {
  const campaign = campaignOr404(req, res);
  if (!campaign) return;
  if (!canReadCampaign(req.user, campaign)) return res.status(403).json({ error: "Accès refusé (RG-03)." });
  res.json(campaignView(campaign));
});

function validNeeds(departmentId, needs) {
  if (!Array.isArray(needs) || needs.length === 0) return "Saisissez au moins un besoin.";
  for (const need of needs) {
    const course = ref.course(need.courseId);
    if (!course || course.departmentId !== departmentId) return `Matière hors département : ${need.courseId}.`;
    if (!["CM", "TD", "TP"].includes(need.type) || !course.types.includes(need.type)) return `Type ${need.type} non prévu pour ${course.name}.`;
    if (!(Number.isInteger(Number(need.count)) && Number(need.count) >= 0 && Number(need.count) <= 12)) return "Nombre de sections/groupes invalide.";
  }
  return null;
}

router.post("/campaigns", requireRole("N1"), (req, res) => {
  const departmentId = ownDepartment(req, res, req.body?.departmentId);
  if (!departmentId) return;
  const { semester = "S1", openAt, closeAt, needs } = req.body ?? {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(openAt ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(closeAt ?? "") || closeAt < openAt) {
    return res.status(400).json({ error: "Dates d'ouverture et de clôture invalides." });
  }
  const error = validNeeds(departmentId, needs);
  if (error) return res.status(400).json({ error });
  if (list("campaigns").some((c) => c.departmentId === departmentId && c.semester === semester && c.status !== "archivee")) {
    return res.status(409).json({ error: `Une campagne ${semester} existe déjà pour ce département.` });
  }
  const campaign = insert("campaigns", {
    departmentId,
    semester,
    openAt,
    closeAt,
    needs: needs.map((n) => ({ courseId: n.courseId, type: n.type, count: Number(n.count) })),
    status: "ouverte",
    reminderSentAt: null,
    validatedAt: null,
    createdBy: req.user.matricule,
    createdAt: new Date().toISOString(),
  });
  notify({
    kind: "campagne_ouverte",
    title: "Campagne de vœux ouverte",
    message: `La campagne de vœux ${semester} est ouverte jusqu'au ${closeAt}. Remplissez votre fiche (au moins 3 choix classés).`,
    audience: { teacherIds: permanentTeachers(departmentId).map((t) => t.id) },
    link: { tab: "voeux", campaignId: campaign.id },
  });
  trace(req, { action: "CAMPAIGN_OPEN", target: campaign.id, after: campaign, detail: `Ouverture de la campagne de vœux ${semester}.` });
  res.status(201).json(campaignView(campaign));
});

router.put("/campaigns/:id", requireRole("N1"), (req, res) => {
  const campaign = campaignOr404(req, res);
  if (!campaign || !ownDepartment(req, res, campaign.departmentId)) return;
  if (campaign.validatedAt) return res.status(409).json({ error: "Affectation validée : la campagne n'est plus modifiable." });
  const patch = {};
  if (req.body?.closeAt) patch.closeAt = req.body.closeAt;
  if (req.body?.openAt) patch.openAt = req.body.openAt;
  if (req.body?.needs) {
    const error = validNeeds(campaign.departmentId, req.body.needs);
    if (error) return res.status(400).json({ error });
    patch.needs = req.body.needs.map((n) => ({ courseId: n.courseId, type: n.type, count: Number(n.count) }));
  }
  const updated = update("campaigns", campaign.id, patch);
  trace(req, { action: "CAMPAIGN_UPDATE", target: campaign.id, before: campaign, after: updated, reason: req.body?.reason ?? null });
  res.json(campaignView(updated));
});

router.post("/campaigns/:id/close", requireRole("N1"), (req, res) => {
  const campaign = campaignOr404(req, res);
  if (!campaign || !ownDepartment(req, res, campaign.departmentId)) return;
  if (campaign.status !== "ouverte") return res.status(409).json({ error: "Campagne déjà clôturée." });
  const updated = update("campaigns", campaign.id, { status: "cloturee", closedAt: new Date().toISOString() });
  trace(req, { action: "CAMPAIGN_CLOSE", target: campaign.id, before: { status: campaign.status }, after: { status: "cloturee" }, detail: "Clôture de la campagne : fiches verrouillées." });
  res.json(campaignView(updated));
});

/* ------------------------------ V-03 Suivi / relance ----------------------- */

router.get("/campaigns/:id/tracking", requireRole("N1", "N2", "N3"), (req, res) => {
  const campaign = campaignOr404(req, res);
  if (!campaign) return;
  if (!canReadCampaign(req.user, campaign)) return res.status(403).json({ error: "Accès refusé (RG-03)." });
  const permanents = permanentTeachers(campaign.departmentId);
  const sheets = list("wishes").filter((w) => w.campaignId === campaign.id);
  res.json({
    ...campaignView(campaign).tracking,
    reminderSentAt: campaign.reminderSentAt,
    remindedTeacherIds: campaign.remindedTeacherIds ?? [],
    teachers: permanents.map((t) => {
      const sheet = sheets.find((w) => w.teacherId === t.id);
      return { id: t.id, name: t.name, grade: t.grade, submittedAt: sheet?.submittedAt ?? null, choices: sheet?.choices?.length ?? 0 };
    }),
  });
});

router.post("/campaigns/:id/remind", requireRole("N1"), (req, res) => {
  const campaign = campaignOr404(req, res);
  if (!campaign || !ownDepartment(req, res, campaign.departmentId)) return;
  if (campaign.status !== "ouverte") return res.status(409).json({ error: "La campagne est clôturée." });
  const late = remindLateTeachers(campaign, { manual: true });
  trace(req, { action: "CAMPAIGN_REMIND", target: campaign.id, after: late.map((t) => t.id), detail: `Relance de ${late.length} retardataire(s).` });
  res.json({ reminded: late.map((t) => ({ id: t.id, name: t.name })) });
});

/* ------------------------------ V-02 Fiche de vœux ------------------------- */

router.get("/campaigns/:id/wishes", requireRole("N1", "N2", "N3"), (req, res) => {
  const campaign = campaignOr404(req, res);
  if (!campaign) return;
  if (!canReadCampaign(req.user, campaign)) return res.status(403).json({ error: "Accès refusé (RG-03)." });
  res.json(list("wishes").filter((w) => w.campaignId === campaign.id));
});

router.get("/wishes/mine", requireRole("A2"), (req, res) => {
  const teacher = ref.teacher(req.user.teacherId);
  if (!teacher) return res.status(404).json({ error: "Profil enseignant introuvable." });
  const campaigns = list("campaigns").filter((c) => teacher.departmentIds.includes(c.departmentId));
  res.json(
    campaigns.map((campaign) => ({
      campaign: { ...campaign, locked: isLocked(campaign), departmentName: ref.department(campaign.departmentId)?.name },
      wish: list("wishes").find((w) => w.campaignId === campaign.id && w.teacherId === teacher.id) ?? null,
      courses: list("courses").filter((c) => c.departmentId === campaign.departmentId),
      permanent: teacher.type === "permanent",
    })),
  );
});

function validSlots(slots) {
  return (slots ?? []).every((s) => WEEK_DAYS.includes(s.day) && Number.isInteger(Number(s.slot)) && Number(s.slot) >= 1 && Number(s.slot) <= 8);
}

router.put("/wishes/:campaignId", requireRole("A2"), (req, res) => {
  const teacher = ref.teacher(req.user.teacherId);
  const campaign = find("campaigns", (c) => c.id === req.params.campaignId);
  if (!teacher || !campaign) return res.status(404).json({ error: "Campagne introuvable." });
  if (!teacher.departmentIds.includes(campaign.departmentId)) return res.status(403).json({ error: "Campagne d'un autre département." });
  if (teacher.type !== "permanent") return res.status(403).json({ error: "RG-22 : les vacataires n'ont pas de fiche de vœux." });
  if (isLocked(campaign)) return res.status(423).json({ error: "Campagne clôturée : la fiche de vœux est verrouillée (RG-17)." });
  const { choices, preferredSlots = [], unavailableSlots = [], remarks = "" } = req.body ?? {};
  if (!Array.isArray(choices) || choices.length < 3) {
    return res.status(400).json({ error: "RG-17 : au moins 3 choix classés sont requis." });
  }
  const seen = new Set();
  const cleaned = [];
  for (const [index, choice] of choices.entries()) {
    const course = ref.course(choice.courseId);
    if (!course || course.departmentId !== campaign.departmentId) return res.status(400).json({ error: `Choix ${index + 1} : matière invalide.` });
    if (!course.types.includes(choice.type)) return res.status(400).json({ error: `Choix ${index + 1} : type ${choice.type} non prévu pour ${course.name}.` });
    const key = `${choice.courseId}|${choice.type}`;
    if (seen.has(key)) return res.status(400).json({ error: `Choix ${index + 1} : doublon (${course.name} ${choice.type}).` });
    seen.add(key);
    const spec = ref.specialty(course.specialtyId);
    cleaned.push({ rank: index + 1, courseId: course.id, type: choice.type, specialtyId: spec?.id, level: spec?.level });
  }
  if (!validSlots(preferredSlots) || !validSlots(unavailableSlots)) return res.status(400).json({ error: "Créneaux invalides." });
  const existing = list("wishes").find((w) => w.campaignId === campaign.id && w.teacherId === teacher.id);
  const payload = {
    campaignId: campaign.id,
    teacherId: teacher.id,
    choices: cleaned,
    preferredSlots: preferredSlots.map((s) => ({ day: s.day, slot: Number(s.slot) })),
    unavailableSlots: unavailableSlots.map((s) => ({ day: s.day, slot: Number(s.slot) })),
    remarks: String(remarks).slice(0, 1000),
    submittedAt: existing?.submittedAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const saved = existing ? update("wishes", existing.id, payload) : insert("wishes", payload);
  notify({
    kind: "voeux_soumis",
    title: "Fiche de vœux soumise",
    message: `${teacher.name} a ${existing ? "modifié" : "soumis"} sa fiche de vœux (${cleaned.length} choix).`,
    audience: { deptRoles: [headOf(campaign.departmentId)] },
    link: { tab: "voeux", campaignId: campaign.id },
  });
  res.json(saved);
});

/* ------------------------------ V-04 à V-06 Affectation -------------------- */

function assignmentsView(campaign) {
  const units = coverage(campaign).map((unit) => ({
    ...unit,
    courseName: ref.course(unit.courseId)?.name,
    targetLabel: targetLabel(unit.targetKind === "section" ? { sectionId: unit.targetId } : { groupId: unit.targetId }),
    teacherName: unit.assignment ? ref.teacher(unit.assignment.teacherId)?.name : null,
    candidates: list("wishes")
      .filter((w) => w.campaignId === campaign.id && w.submittedAt)
      .map((w) => ({ teacherId: w.teacherId, name: ref.teacher(w.teacherId)?.name, rank: w.choices.find((c) => c.courseId === unit.courseId && c.type === unit.type)?.rank }))
      .filter((c) => c.rank),
  }));
  return { campaign: campaignView(campaign), units, teachers: teacherSummary(campaign) };
}

router.get("/campaigns/:id/assignments", requireRole("A2", "N1", "N2", "N3"), (req, res) => {
  const campaign = campaignOr404(req, res);
  if (!campaign) return;
  if (!canReadCampaign(req.user, campaign)) return res.status(403).json({ error: "Accès refusé (RG-03)." });
  const view = assignmentsView(campaign);
  if (req.user.role === "A2") {
    // L'enseignant ne voit que sa propre charge.
    return res.json({
      campaign: view.campaign,
      units: view.units.filter((u) => u.assignment?.teacherId === req.user.teacherId),
      teachers: view.teachers.filter((t) => t.id === req.user.teacherId),
    });
  }
  res.json(view);
});

router.post("/campaigns/:id/propose", requireRole("N1"), (req, res) => {
  const campaign = campaignOr404(req, res);
  if (!campaign || !ownDepartment(req, res, campaign.departmentId)) return;
  if (campaign.validatedAt) return res.status(409).json({ error: "Affectation déjà validée : ajustez-la manuellement avec un motif." });
  const { assignments, uncovered } = proposeAssignments(campaign, list("wishes"));
  const others = list("assignments").filter((a) => a.campaignId !== campaign.id);
  const created = assignments.map((a) => ({
    id: `asg-${campaign.id}-${unitKey(a).replaceAll("|", "-")}`,
    campaignId: campaign.id,
    departmentId: campaign.departmentId,
    teacherId: a.teacherId,
    courseId: a.courseId,
    type: a.type,
    targetId: a.targetId,
    targetKind: a.targetKind,
    weekly: a.weekly,
    origin: "voeu",
    rank: a.rank,
    status: "proposee",
    createdAt: new Date().toISOString(),
  }));
  replaceCollection("assignments", [...others, ...created]);
  trace(req, { action: "ASSIGNMENT_PROPOSE", target: campaign.id, after: { assigned: created.length, uncovered: uncovered.length }, detail: `Proposition automatique : ${created.length} unité(s) affectée(s), ${uncovered.length} non couverte(s).` });
  res.json(assignmentsView(campaign));
});

function syncTemplatesForUnit(req, campaign, unit, teacherId) {
  // V-07 : l'affectation alimente l'EDT — les séances de l'unité suivent l'enseignant affecté.
  const target = unit.targetId;
  const sessions = list("templateSessions").filter(
    (s) => s.departmentId === campaign.departmentId && s.courseId === unit.courseId && s.type === unit.type && (s.groupId ?? s.sectionId) === target,
  );
  for (const session of sessions) {
    if (session.teacherId === teacherId) continue;
    const updated = update("templateSessions", session.id, { teacherId, updatedAt: new Date().toISOString() });
    if (updated.status === "publiee") regenerateDated(updated);
  }
  return sessions.length;
}

/** Affectation manuelle ou vacataire (V-04 ajustement, V-05, V-06 après validation). */
router.post("/assignments", requireRole("N1"), (req, res) => {
  const { campaignId, courseId, type, targetId, teacherId, reason } = req.body ?? {};
  const campaign = find("campaigns", (c) => c.id === campaignId);
  if (!campaign) return res.status(404).json({ error: "Campagne introuvable." });
  if (!ownDepartment(req, res, campaign.departmentId)) return;
  const unit = expandNeeds(campaign).find((u) => u.courseId === courseId && u.type === type && u.targetId === targetId);
  if (!unit) return res.status(400).json({ error: "Ce besoin n'existe pas dans la campagne." });
  const teacher = ref.teacher(teacherId);
  if (!teacher || !teacher.departmentIds.includes(campaign.departmentId)) return res.status(400).json({ error: "Enseignant hors département." });
  if (campaign.validatedAt && !String(reason ?? "").trim()) {
    return res.status(400).json({ error: "RG-16 : un motif est obligatoire pour modifier une affectation validée." });
  }
  const previous = list("assignments").find((a) => a.campaignId === campaign.id && unitKey(a) === unitKey(unit) && a.status !== "annulee");
  const record = {
    id: previous?.id ?? `asg-${campaign.id}-${unitKey(unit).replaceAll("|", "-")}`,
    campaignId: campaign.id,
    departmentId: campaign.departmentId,
    teacherId,
    courseId,
    type,
    targetId,
    targetKind: unit.targetKind,
    weekly: unit.weekly,
    origin: teacher.type === "vacataire" ? "vacataire" : previous ? "manuel" : "manuel",
    status: campaign.validatedAt ? "validee" : "proposee",
    updatedAt: new Date().toISOString(),
  };
  const saved = previous ? update("assignments", previous.id, record) : insert("assignments", record);
  const synced = syncTemplatesForUnit(req, campaign, unit, teacherId);
  if (campaign.validatedAt) {
    trace(req, { action: "ASSIGNMENT_UPDATE", target: saved.id, before: previous ?? null, after: saved, reason, detail: `${ref.course(courseId)?.name} ${type} (${targetLabel(unit.targetKind === "section" ? { sectionId: targetId } : { groupId: targetId })}) → ${teacher.name}.` });
    const touched = [teacherId, previous?.teacherId].filter((id, i, arr) => id && arr.indexOf(id) === i);
    notify({
      kind: "charge_modifiee",
      title: "Charge définitive modifiée",
      message: `${ref.course(courseId)?.name} ${type} (${targetLabel(unit.targetKind === "section" ? { sectionId: targetId } : { groupId: targetId })}) affecté à ${teacher.name}. Motif : ${reason}.`,
      audience: { teacherIds: touched },
      link: { tab: "charge" },
    });
  }
  res.json({ assignment: saved, templatesUpdated: synced });
});

router.delete("/assignments/:id", requireRole("N1"), (req, res) => {
  const assignment = find("assignments", (a) => a.id === req.params.id);
  if (!assignment) return res.status(404).json({ error: "Affectation introuvable." });
  const campaign = find("campaigns", (c) => c.id === assignment.campaignId);
  if (!ownDepartment(req, res, assignment.departmentId)) return;
  const reason = req.body?.reason ?? req.query.reason;
  if (campaign?.validatedAt && !String(reason ?? "").trim()) {
    return res.status(400).json({ error: "RG-16 : un motif est obligatoire après validation." });
  }
  remove("assignments", assignment.id);
  if (campaign?.validatedAt) {
    trace(req, { action: "ASSIGNMENT_DELETE", target: assignment.id, before: assignment, reason });
    notify({ kind: "charge_modifiee", title: "Charge définitive modifiée", message: `${ref.course(assignment.courseId)?.name} ${assignment.type} vous a été retiré. Motif : ${reason}.`, audience: { teacherIds: [assignment.teacherId] } });
  }
  res.json({ ok: true });
});

router.post("/campaigns/:id/validate", requireRole("N1"), (req, res) => {
  const campaign = campaignOr404(req, res);
  if (!campaign || !ownDepartment(req, res, campaign.departmentId)) return;
  if (campaign.validatedAt) return res.status(409).json({ error: "Affectation déjà validée." });
  const mine = list("assignments").filter((a) => a.campaignId === campaign.id);
  if (mine.length === 0) return res.status(409).json({ error: "Aucune affectation à valider : lancez d'abord la proposition." });
  mine.forEach((a) => update("assignments", a.id, { status: "validee" }));
  const updated = update("campaigns", campaign.id, { validatedAt: new Date().toISOString(), validatedBy: req.user.matricule, status: campaign.status === "ouverte" ? "cloturee" : campaign.status });
  // Synchronise l'EDT sur l'affectation validée.
  for (const a of mine) syncTemplatesForUnit(req, campaign, a, a.teacherId);
  const byTeacher = new Map();
  mine.forEach((a) => byTeacher.set(a.teacherId, [...(byTeacher.get(a.teacherId) ?? []), a]));
  for (const [teacherId, items] of byTeacher) {
    const load = teacherLoad(teacherId, campaign.departmentId);
    notify({
      kind: "charge_affectee",
      title: "Charge définitive affectée",
      message: `${ref.department(campaign.departmentId)?.short} — ${items.length} unité(s) : ${load.counts.CM} CM, ${load.counts.TD} TD, ${load.counts.TP} TP, soit ${load.hours} h hebdomadaires (RG-15).`,
      audience: { teacherIds: [teacherId] },
      link: { tab: "charge" },
    });
  }
  trace(req, { action: "ASSIGNMENT_VALIDATE", target: campaign.id, after: { assignments: mine.length }, detail: "Validation de l'affectation des charges (V-06)." });
  res.json(assignmentsView(updated));
});

/** Charge de l'enseignant connecté (tous départements). */
router.get("/workload/mine", requireRole("A2"), (req, res) => {
  const teacher = ref.teacher(req.user.teacherId);
  if (!teacher) return res.status(404).json({ error: "Profil enseignant introuvable." });
  res.json(
    teacher.departmentIds.map((departmentId) => ({
      departmentId,
      departmentName: ref.department(departmentId)?.name,
      load: teacherLoad(teacher.id, departmentId),
      assignments: list("assignments")
        .filter((a) => a.teacherId === teacher.id && a.departmentId === departmentId)
        .map((a) => ({ ...a, courseName: ref.course(a.courseId)?.name, targetLabel: targetLabel(a.targetKind === "section" ? { sectionId: a.targetId } : { groupId: a.targetId }) })),
    })),
  );
});

export default router;
