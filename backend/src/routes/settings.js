import express from "express";
import { filter, find, insert, list, replaceCollection, update } from "../db.js";
import { ALL_ROLES, requireAuth, requireRole } from "../auth.js";
import { recordAudit } from "../audit.js";
import { createNotification, sameDepartment } from "../helpers.js";
import { OUT_OF_DEPARTMENT, departmentOfPromo } from "../scope.js";
import { generateTimeSlots, normalizeTimeGrid, validateTimeGrid } from "../analytics.js";
import {
  absenceCountsForThreshold,
  buildSettingsPayload,
  getDepartmentSettings,
  resolveDepartment,
  saveDepartmentSettings,
} from "../settings.js";

const router = express.Router();

/**
 * Recalcule les préavis / alertes (RG-12) pour tous les étudiants d'un
 * département après une modification de P-00 (seuil, case CM, matières comptées).
 */
function reconcileDepartmentNotices(department) {
  const settings = getDepartmentSettings(department);
  const modules = list("modules");
  const sessions = list("sessions");
  const students = filter(
    "users",
    (item) => item.role === "A1" && sameDepartment(departmentOfPromo(item.promo), department),
  );
  const studentSet = new Set(students.map((s) => s.matricule));

  // Comptage effectif (RG-11) par (étudiant, module).
  const counts = new Map();
  filter(
    "absences",
    (item) => studentSet.has(item.studentMatricule) && item.status !== "justifiee",
  ).forEach((absence) => {
    if (!absenceCountsForThreshold(absence, { settings, modules, sessions })) return;
    const key = `${absence.studentMatricule}::${absence.module}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });

  // Retire les notifications de seuil obsolètes du département.
  const kept = list("absenceNotices").filter((notice) => {
    if (!studentSet.has(notice.matricule)) return true;
    const count = counts.get(`${notice.matricule}::${notice.module}`) ?? 0;
    if (notice.kind === "alerte") return count > settings.absenceThreshold;
    if (notice.kind === "preavis") return count >= settings.absenceThreshold;
    return true;
  });
  if (kept.length !== list("absenceNotices").length) {
    replaceCollection("absenceNotices", kept);
  }

  // Émet les nouveaux préavis / alertes si un abaissement du seuil ou l'activation CM les déclenche.
  const newAlerts = [];
  const newWarnings = [];
  counts.forEach((count, key) => {
    const [matricule, moduleName] = key.split("::");
    const student = students.find((s) => s.matricule === matricule);
    if (!student) return;
    if (count >= settings.absenceThreshold) {
      const hasPreavis = find(
        "absenceNotices",
        (n) => n.matricule === matricule && n.module === moduleName && n.kind === "preavis",
      );
      if (!hasPreavis) {
        insert("absenceNotices", {
          matricule,
          module: moduleName,
          kind: "preavis",
          count,
          createdAt: new Date().toISOString(),
        });
        if (count === settings.absenceThreshold) {
          createNotification({
            targetRoles: ["A1"],
            targetMatricule: matricule,
            targetTab: "absences",
            targetId: matricule,
            title: `Préavis : seuil d'absences atteint (${moduleName})`,
            message: `Vous avez ${count} absences non justifiées en ${moduleName}, soit le maximum autorisé (${settings.absenceThreshold}).`,
          });
          newWarnings.push({ matricule, module: moduleName, count });
        }
      }
    }
    if (count > settings.absenceThreshold) {
      const hasAlert = find(
        "absenceNotices",
        (n) => n.matricule === matricule && n.module === moduleName && n.kind === "alerte",
      );
      if (!hasAlert) {
        insert("absenceNotices", {
          matricule,
          module: moduleName,
          kind: "alerte",
          count,
          createdAt: new Date().toISOString(),
        });
        createNotification({
          targetRoles: ["A1", "N1"],
          targetDepartment: department,
          targetMatricule: matricule,
          targetTab: "absences",
          targetId: matricule,
          title: `Seuil d'absences dépassé (${moduleName})`,
          message: `${student.name} a ${count} absences non justifiées en ${moduleName} (seuil : ${settings.absenceThreshold}).`,
        });
        newAlerts.push({ matricule, module: moduleName, count });
      }
    }
  });

  return { threshold: settings.absenceThreshold, newWarnings, newAlerts };
}

router.get("/settings", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  if (
    req.user.role === "N1" &&
    req.query.department &&
    !sameDepartment(String(req.query.department), req.user.department)
  ) {
    return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  }
  const department = resolveDepartment(req.user, req.query.department);
  return res.json(buildSettingsPayload(department));
});

router.put("/settings", requireAuth, requireRole("N1"), (req, res) => {
  const body = req.body ?? {};
  const department = resolveDepartment(req.user);

  if (body.department && !sameDepartment(body.department, department)) {
    return res.status(403).json({ error: OUT_OF_DEPARTMENT });
  }

  const next = {};
  if (body.absenceThreshold !== undefined) {
    const val = Number(body.absenceThreshold);
    if (!Number.isInteger(val) || val < 1 || val > 20) {
      return res.status(400).json({
        error: "Le seuil d'absences doit être un entier entre 1 et 20.",
      });
    }
    next.absenceThreshold = val;
  }

  if (body.countCmAbsences !== undefined) {
    if (typeof body.countCmAbsences !== "boolean") {
      return res.status(400).json({
        error: "Le paramètre « compter les absences en CM » doit être un booléen.",
      });
    }
    next.countCmAbsences = body.countCmAbsences;
  }

  if (body.pondTD !== undefined) {
    const val = Number(body.pondTD);
    if (!Number.isFinite(val) || val <= 0 || val > 5) {
      return res.status(400).json({
        error: "La pondération TD doit être comprise entre 0,1 et 5.",
      });
    }
    next.pondTD = Math.round(val * 100) / 100;
  }

  if (body.pondTP !== undefined) {
    const val = Number(body.pondTP);
    if (!Number.isFinite(val) || val <= 0 || val > 5) {
      return res.status(400).json({
        error: "La pondération TP doit être comprise entre 0,1 et 5.",
      });
    }
    next.pondTP = Math.round(val * 100) / 100;
  }

  if (body.referenceLoad !== undefined) {
    const val = Number(body.referenceLoad);
    if (!Number.isFinite(val) || val <= 0 || val > 40) {
      return res.status(400).json({
        error: "La charge hebdomadaire de référence doit être comprise entre 1 et 40 h.",
      });
    }
    next.referenceLoad = Math.round(val * 10) / 10;
  }

  if (body.referenceLoads !== undefined) {
    if (typeof body.referenceLoads !== "object" || body.referenceLoads === null || Array.isArray(body.referenceLoads)) {
      return res.status(400).json({ error: "Format invalide pour referenceLoads." });
    }
    const sanitized = {};
    for (const [grade, rawVal] of Object.entries(body.referenceLoads)) {
      const val = Number(rawVal);
      if (!Number.isFinite(val) || val <= 0 || val > 40) {
        return res.status(400).json({
          error: `Charge de référence invalide pour le grade ${grade}.`,
        });
      }
      sanitized[grade] = Math.round(val * 10) / 10;
    }
    next.referenceLoads = sanitized;
  }

  const moduleChanges = [];
  if (body.modules !== undefined) {
    const entries = Array.isArray(body.modules)
      ? body.modules.map((item) => [item?.id ?? item?.name, Boolean(item?.countsAbsences)])
      : typeof body.modules === "object" && body.modules !== null
        ? Object.entries(body.modules).map(([k, v]) => [k, Boolean(v)])
        : null;
    if (!entries) {
      return res.status(400).json({ error: "Format invalide pour la liste des matières." });
    }
    for (const [key, countsAbsences] of entries) {
      const mod = find("modules", (item) => item.id === key || item.name === key);
      if (!mod) {
        return res.status(404).json({ error: `Matière introuvable : ${key}.` });
      }
      if (!sameDepartment(departmentOfPromo(mod.promo), department)) {
        return res.status(403).json({ error: OUT_OF_DEPARTMENT });
      }
      moduleChanges.push({ mod, countsAbsences });
    }
  }

  if (body.timeGrid !== undefined) {
    if (typeof body.timeGrid !== "object" || body.timeGrid === null || Array.isArray(body.timeGrid)) {
      return res.status(400).json({ error: "Format invalide pour la grille horaire (timeGrid)." });
    }
    const merged = normalizeTimeGrid({ ...getDepartmentSettings(department).timeGrid, ...body.timeGrid, lunchBreak: { ...getDepartmentSettings(department).timeGrid.lunchBreak, ...(body.timeGrid.lunchBreak ?? {}) } });
    const invalid = validateTimeGrid({ ...merged, mode: body.timeGrid.mode ?? merged.mode });
    if (invalid) return res.status(400).json({ error: invalid });
    // Les séances existantes gardent leur position : la nouvelle grille doit toutes les contenir.
    const ids = new Set(generateTimeSlots(merged).filter((slot) => !slot.isBreak).map((slot) => slot.id));
    const stranded = list("sessions").filter(
      (item) => !item.date && sameDepartment(departmentOfPromo(item.promo), department) && !ids.has(item.slot),
    );
    if (stranded.length > 0) {
      return res.status(409).json({
        error: `Grille trop courte : ${stranded.length} séance(s) de l'EDT occupent un créneau absent de cette grille (ex. ${stranded[0].module}, ${stranded[0].day}). Augmentez l'heure de fin ou réduisez la durée des séances.`,
      });
    }
    next.timeGrid = merged;
  }

  const before = buildSettingsPayload(department);
  moduleChanges.forEach(({ mod, countsAbsences }) => {
    update("modules", mod.id, { countsAbsences });
  });
  const after = saveDepartmentSettings(department, next, req.user.name);
  const reconciled = reconcileDepartmentNotices(department);

  recordAudit({
    req,
    action: "SETTINGS_UPDATE",
    target: department,
    detail: `Paramètres P-00 mis à jour (${department}) : seuil=${after.absenceThreshold}, CM=${after.countCmAbsences ? "oui" : "non"}, pondTD=${after.pondTD}, pondTP=${after.pondTP}, réf=${after.referenceLoad}h, grille=${after.timeGrid.mode === "ramadan" ? `Ramadan ${after.timeGrid.ramadanDurationMinutes} min` : `normale ${after.timeGrid.normalDurationMinutes} min`} (${after.timeGrid.dayStart}–${after.timeGrid.dayEnd}).`,
    meta: {
      before: {
        absenceThreshold: before.absenceThreshold,
        countCmAbsences: before.countCmAbsences,
        pondTD: before.pondTD,
        pondTP: before.pondTP,
        referenceLoad: before.referenceLoad,
        timeGrid: before.timeGrid,
      },
      after: {
        absenceThreshold: after.absenceThreshold,
        countCmAbsences: after.countCmAbsences,
        pondTD: after.pondTD,
        pondTP: after.pondTP,
        referenceLoad: after.referenceLoad,
        timeGrid: after.timeGrid,
      },
      reconciled,
    },
  });

  return res.json({ ...after, reconciled });
});

export default router;

