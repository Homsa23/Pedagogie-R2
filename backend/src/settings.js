import { filter, find, insert, list, update } from "./db.js";
import { sameDepartment } from "./helpers.js";
import { DEFAULT_DEPARTMENT, departmentOfPromo } from "./scope.js";
import { DEFAULT_TIME_GRID, allowedSlotIds, canonicalSlotId, generateTimeSlots, normalizeTimeGrid, validateTimeGrid } from "./analytics.js";

/* -------------------------------------------------------------------------- */
/*  Paramètres du département (P-00 / RG-11 / RG-12 / RG-15 / RG-18)          */
/*  Stockés par département dans `meta` (clé `settings::<Département>`) avec  */
/*  fallback sur les clés globales historiques (`absenceThreshold`, pondTD…).  */
/* -------------------------------------------------------------------------- */

export const DEFAULT_REFERENCE_LOAD = 9;
export const DEFAULT_REFERENCE_LOADS = {
  Professeur: 9,
  MCA: 9,
  MCB: 9,
  MAA: 10.5,
  MAB: 10.5,
};

export const DEFAULT_DEPARTMENT_SETTINGS = {
  absenceThreshold: 5,
  countCmAbsences: false,
  pondTD: 0.75,
  pondTP: 0.5,
  referenceLoad: DEFAULT_REFERENCE_LOAD,
  referenceLoads: { ...DEFAULT_REFERENCE_LOADS },
  timeGrid: normalizeTimeGrid(DEFAULT_TIME_GRID),
};

const settingsKey = (department) =>
  `settings::${String(department || DEFAULT_DEPARTMENT).trim()}`;

function readMeta(key, fallback = null) {
  return find("meta", (item) => item.key === key)?.value ?? fallback;
}

function writeMeta(key, value) {
  const existing = find("meta", (item) => item.key === key);
  if (existing) update("meta", existing.id, { value });
  else insert("meta", { key, value });
}

export function resolveDepartment(user, requested = null) {
  if (user?.role === "N1" && user.department) return user.department;
  if (requested && String(requested).trim()) return String(requested).trim();
  if (user?.promo) return departmentOfPromo(user.promo);
  if (user?.department && user.department !== "Faculté des Sciences" && user.department !== "Rectorat de l'Université") {
    return user.department;
  }
  return DEFAULT_DEPARTMENT;
}

/** Retourne les modules rattachés à un département (d'après leur promo). */
export function modulesForDepartment(department) {
  const promos = new Set(
    filter("levels", (lvl) => sameDepartment(lvl.department ?? DEFAULT_DEPARTMENT, department)).map((lvl) => lvl.name),
  );
  return list("modules").filter((mod) => {
    if (mod.promo && promos.size > 0 && promos.has(mod.promo)) return true;
    const inferred = departmentOfPromo(mod.promo);
    return sameDepartment(inferred, department);
  });
}

/** Paramètres effectifs d'un département. */
export function getDepartmentSettings(department = DEFAULT_DEPARTMENT) {
  const dept = String(department || DEFAULT_DEPARTMENT).trim();
  const stored = readMeta(settingsKey(dept), null);
  const legacyThreshold = Number(readMeta("absenceThreshold", DEFAULT_DEPARTMENT_SETTINGS.absenceThreshold));
  const legacyTd = Number(readMeta("pondTD", DEFAULT_DEPARTMENT_SETTINGS.pondTD));
  const legacyTp = Number(readMeta("pondTP", DEFAULT_DEPARTMENT_SETTINGS.pondTP));

  const threshold = Number(stored?.absenceThreshold);
  const td = Number(stored?.pondTD);
  const tp = Number(stored?.pondTP);
  const refLoad = Number(stored?.referenceLoad);

  return {
    department: dept,
    absenceThreshold:
      Number.isInteger(threshold) && threshold >= 1
        ? threshold
        : Number.isInteger(legacyThreshold) && legacyThreshold >= 1
          ? legacyThreshold
          : DEFAULT_DEPARTMENT_SETTINGS.absenceThreshold,
    countCmAbsences: Boolean(stored?.countCmAbsences ?? false),
    pondTD: Number.isFinite(td) && td > 0 ? td : Number.isFinite(legacyTd) && legacyTd > 0 ? legacyTd : DEFAULT_DEPARTMENT_SETTINGS.pondTD,
    pondTP: Number.isFinite(tp) && tp > 0 ? tp : Number.isFinite(legacyTp) && legacyTp > 0 ? legacyTp : DEFAULT_DEPARTMENT_SETTINGS.pondTP,
    referenceLoad:
      Number.isFinite(refLoad) && refLoad > 0
        ? refLoad
        : DEFAULT_DEPARTMENT_SETTINGS.referenceLoad,
    referenceLoads: {
      ...DEFAULT_REFERENCE_LOADS,
      ...(stored?.referenceLoads ?? {}),
    },
    timeGrid: stored?.timeGrid && !validateTimeGrid(stored.timeGrid) ? normalizeTimeGrid(stored.timeGrid) : normalizeTimeGrid(DEFAULT_TIME_GRID),
    updatedAt: stored?.updatedAt ?? null,
    updatedBy: stored?.updatedBy ?? null,
  };
}

/** RG-02 : créneaux actifs (grille normale ou Ramadan) d'un département. */
export function departmentSlots(department = DEFAULT_DEPARTMENT) {
  return generateTimeSlots(getDepartmentSettings(department).timeGrid);
}

/** Créneau saisi → identifiant de position, ou null s'il n'appartient pas à la grille. */
export function resolveSlot(department, value) {
  const slots = departmentSlots(department);
  const id = canonicalSlotId(value, slots);
  return id && allowedSlotIds(slots).includes(id) ? id : null;
}

/** Liste complète avec modules du département et leur indicateur RG-11. */
export function buildSettingsPayload(department = DEFAULT_DEPARTMENT) {
  const settings = getDepartmentSettings(department);
  const modules = modulesForDepartment(settings.department).map((mod) => ({
    id: mod.id,
    code: mod.code,
    name: mod.name,
    promo: mod.promo,
    countsAbsences: mod.countsAbsences !== false,
  }));
  return { ...settings, modules, activeSlots: generateTimeSlots(settings.timeGrid) };
}

export function saveDepartmentSettings(department, nextValues, actorName = null) {
  const current = getDepartmentSettings(department);
  const payload = {
    absenceThreshold: nextValues.absenceThreshold ?? current.absenceThreshold,
    countCmAbsences:
      nextValues.countCmAbsences !== undefined
        ? Boolean(nextValues.countCmAbsences)
        : current.countCmAbsences,
    pondTD: nextValues.pondTD ?? current.pondTD,
    pondTP: nextValues.pondTP ?? current.pondTP,
    referenceLoad: nextValues.referenceLoad ?? current.referenceLoad,
    referenceLoads: nextValues.referenceLoads
      ? { ...current.referenceLoads, ...nextValues.referenceLoads }
      : current.referenceLoads,
    timeGrid: nextValues.timeGrid ? normalizeTimeGrid(nextValues.timeGrid) : current.timeGrid,
    updatedAt: new Date().toISOString(),
    updatedBy: actorName ?? current.updatedBy ?? null,
  };
  writeMeta(settingsKey(current.department), payload);
  // Maintient la compatibilité des lectures globales si le département par défaut change.
  if (sameDepartment(current.department, DEFAULT_DEPARTMENT)) {
    writeMeta("absenceThreshold", payload.absenceThreshold);
    writeMeta("pondTD", payload.pondTD);
    writeMeta("pondTP", payload.pondTP);
  }
  return buildSettingsPayload(current.department);
}

/**
 * RG-11 : indique si une absence (module + type CM/TD/TP) entre dans le
 * compteur d'absentéisme et le déclenchement des préavis / alertes.
 */
export function absenceCountsForThreshold(absence, { settings = null, modules = null, sessions = null } = {}) {
  const modList = modules ?? list("modules");
  const mod = modList.find((item) => item.name === absence.module);
  if (mod && mod.countsAbsences === false) return false;

  const dept = departmentOfPromo(absence.promo);
  const activeSettings = settings ?? getDepartmentSettings(dept);
  if (!activeSettings.countCmAbsences) {
    let type = absence.type;
    if (!type && absence.sessionId) {
      const sesList = sessions ?? list("sessions");
      type = sesList.find((item) => item.id === absence.sessionId)?.type;
    }
    if (type === "CM") return false;
  }
  return true;
}

