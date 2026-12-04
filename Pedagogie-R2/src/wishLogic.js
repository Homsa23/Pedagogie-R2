/**
 * Vœux enseignants (M0 / V-02 – V-07) : catalogue par année, validation des
 * propositions et algorithme d'attribution automatique des modules.
 *
 * Fichier sans dépendance, dupliqué à l'identique côté frontend
 * (Pedagogie-R2/src/wishLogic.js) pour le mode hors ligne.
 */

export const YEAR_ORDER = ["Licence 1", "Licence 2", "Licence 3", "Master 1", "Master 2"];

export const YEAR_CODES = {
  "Licence 1": "L1",
  "Licence 2": "L2",
  "Licence 3": "L3",
  "Master 1": "M1",
  "Master 2": "M2",
};

export const WISH_DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi"];
export const WISH_SLOTS = ["08:00", "09:30", "11:00", "13:00", "14:30", "16:00"];
export const SESSION_TYPES = ["CM", "TD", "TP"];
export const MIN_WISH_MODULES = 3;

export const WISH_MESSAGES = {
  minModules: "Vous devez sélectionner au moins 3 modules.",
  minSlots: "Veuillez choisir au moins un créneau horaire qui vous convient.",
  unknownModule: "Module inconnu dans le catalogue du département.",
  invalidType: "Type de séance invalide (CM, TD ou TP).",
  invalidSlot: "Créneau horaire invalide.",
  prerequisite:
    "Veuillez d'abord soumettre votre proposition d'au moins 3 modules et créneaux au chef de département.",
};

/** « L1 » ou « Licence 1 » → « Licence 1 » ; null si inconnu. */
export function normalizeYear(value) {
  if (!value) return null;
  const text = String(value).trim();
  if (YEAR_ORDER.includes(text)) return text;
  const fromCode = Object.entries(YEAR_CODES).find(
    ([, code]) => code.toLowerCase() === text.toLowerCase(),
  );
  return fromCode ? fromCode[0] : null;
}

export function moduleYear(module) {
  return normalizeYear(module?.promo ?? module?.year) ?? module?.promo ?? "";
}

export function slotKey(item) {
  return `${item.day}:${item.slot}`;
}

function cleanSlots(raw) {
  if (!Array.isArray(raw)) return { ok: true, value: [] };
  const seen = new Set();
  const value = [];
  for (const item of raw) {
    const day = String(item?.day ?? "").trim().toLowerCase();
    const slot = String(item?.slot ?? "").trim();
    if (!WISH_DAYS.includes(day) || !WISH_SLOTS.includes(slot)) {
      return { ok: false, error: WISH_MESSAGES.invalidSlot };
    }
    const key = `${day}:${slot}`;
    if (seen.has(key)) continue;
    seen.add(key);
    value.push({ day, slot });
  }
  return { ok: true, value };
}

/**
 * Valide et normalise une proposition de vœux.
 * @returns {{ok: true, value: object} | {ok: false, error: string}}
 */
export function validateWishPayload(body, modules) {
  const rawChoices = Array.isArray(body?.choices) ? body.choices : [];
  const choices = [];
  const seen = new Set();
  for (const raw of rawChoices) {
    const module = modules.find(
      (item) =>
        (raw?.moduleId && item.id === raw.moduleId) ||
        (raw?.moduleName && item.name === raw.moduleName),
    );
    if (!module) {
      if (!raw?.moduleId && !raw?.moduleName) continue;
      return { ok: false, error: WISH_MESSAGES.unknownModule };
    }
    if (seen.has(module.name)) continue;
    const type = raw?.type ? String(raw.type).toUpperCase() : (module.types?.[0] ?? "CM");
    if (!SESSION_TYPES.includes(type)) {
      return { ok: false, error: WISH_MESSAGES.invalidType };
    }
    seen.add(module.name);
    choices.push({
      moduleId: module.id ?? null,
      moduleName: module.name,
      year: moduleYear(module),
      type,
      rank: Number(raw?.rank) || choices.length + 1,
    });
  }
  if (choices.length < MIN_WISH_MODULES) {
    return { ok: false, error: WISH_MESSAGES.minModules };
  }
  // Rangs consécutifs 1, 2, 3… dans l'ordre demandé.
  choices.sort((a, b) => a.rank - b.rank).forEach((item, index) => {
    item.rank = index + 1;
  });

  const preferred = cleanSlots(body?.preferredSlots);
  if (!preferred.ok) return preferred;
  if (preferred.value.length === 0) {
    return { ok: false, error: WISH_MESSAGES.minSlots };
  }
  const unavailable = cleanSlots(body?.unavailableSlots);
  if (!unavailable.ok) return unavailable;
  const preferredKeys = new Set(preferred.value.map(slotKey));

  return {
    ok: true,
    value: {
      choices,
      preferredSlots: preferred.value,
      unavailableSlots: unavailable.value.filter((item) => !preferredKeys.has(slotKey(item))),
      note: String(body?.note ?? "").trim().slice(0, 500),
    },
  };
}

/** Proposition exploitable : ≥ 3 modules distincts et non refusée. */
export function isValidWish(wish) {
  if (!wish || wish.status === "rejected") return false;
  const names = new Set((wish.choices ?? []).map((item) => item.moduleName));
  return names.size >= MIN_WISH_MODULES && (wish.preferredSlots ?? []).length > 0;
}

export function hasValidWish(wishes, teacherMatricule) {
  return wishes.some(
    (item) => item.teacherMatricule === teacherMatricule && isValidWish(item),
  );
}

function statusTier(status) {
  if (status === "approved" || status === "reassigned") return 0;
  if (status === "pending") return 1;
  return 9;
}

function candidatesFor(module, wishes) {
  return wishes
    .filter((wish) => statusTier(wish.status) < 9)
    .flatMap((wish) => {
      const choice = (wish.choices ?? []).find(
        (item) =>
          (module.id && item.moduleId === module.id) || item.moduleName === module.name,
      );
      if (!choice) return [];
      return [
        {
          wishId: wish.id,
          teacherMatricule: wish.teacherMatricule,
          teacherName: wish.teacherName,
          rank: choice.rank,
          type: choice.type,
          status: wish.status,
          preferredSlots: wish.preferredSlots ?? [],
          unavailableSlots: wish.unavailableSlots ?? [],
        },
      ];
    })
    .sort((a, b) => statusTier(a.status) - statusTier(b.status) || a.rank - b.rank);
}

/** Modules groupés par année, avec l'enseignant affecté et les candidats. */
export function buildModulesByYear(modules, wishes, assignments, options = {}) {
  const onlyYear = normalizeYear(options.year);
  const years = [...new Set([...YEAR_ORDER, ...modules.map(moduleYear)])].filter(
    (year) => year && (!onlyYear || year === onlyYear),
  );
  return years
    .map((year) => {
      const items = modules
        .filter((module) => moduleYear(module) === year)
        .map((module) => {
          const assignment =
            assignments.find(
              (item) =>
                (module.id && item.moduleId === module.id) || item.moduleName === module.name,
            ) ?? null;
          return {
            id: module.id ?? module.name,
            code: module.code ?? "",
            name: module.name,
            year,
            types: module.types ?? SESSION_TYPES,
            hours: module.hours ?? null,
            assignment,
            candidates: candidatesFor(module, wishes),
          };
        });
      return { year, code: YEAR_CODES[year] ?? year, modules: items };
    })
    .filter((group) => group.modules.length > 0);
}

/**
 * Attribution automatique : pour chaque module visé, choisit le meilleur
 * candidat selon (1) proposition approuvée avant en attente, (2) rang du
 * vœu, (3) créneaux souhaités encore libres, (4) équilibrage de la charge.
 *
 * - Les attributions manuelles ne sont jamais écrasées.
 * - Les modules déjà attribués automatiquement sont conservés, sauf si le
 *   module est explicitement visé (`moduleName`).
 * - Les modules les plus « rares » (moins de candidats) passent en premier.
 *
 * @param {object} [context.busySlots] Map matricule → Set("jour:créneau") déjà occupés.
 * @returns {Array} nouvelles attributions (non persistées).
 */
export function computeAutoAssignments(modules, wishes, assignments, options = {}, context = {}) {
  const onlyYear = normalizeYear(options.year);
  const onlyModule = options.moduleName ? String(options.moduleName) : null;
  const busy = new Map();
  const load = new Map();
  const markBusy = (matricule, key) => {
    if (!busy.has(matricule)) busy.set(matricule, new Set());
    busy.get(matricule).add(key);
  };
  Object.entries(context.busySlots ?? {}).forEach(([matricule, keys]) =>
    [...keys].forEach((key) => markBusy(matricule, key)),
  );

  const targets = modules.filter((module) => {
    if (onlyYear && moduleYear(module) !== onlyYear) return false;
    if (onlyModule && module.name !== onlyModule) return false;
    return true;
  });
  const targetNames = new Set(targets.map((module) => module.name));

  // Charge actuelle (attributions conservées) et créneaux déjà réservés.
  const kept = assignments.filter(
    (item) => !onlyModule || !targetNames.has(item.moduleName) || item.assignedBy !== "auto",
  );
  kept.forEach((item) => {
    load.set(item.teacherMatricule, (load.get(item.teacherMatricule) ?? 0) + 1);
    (item.matchedSlots ?? []).forEach((slot) => markBusy(item.teacherMatricule, slotKey(slot)));
  });
  const keptNames = new Set(kept.map((item) => item.moduleName));

  const queue = targets
    .filter((module) => !keptNames.has(module.name))
    .map((module) => ({ module, candidates: candidatesFor(module, wishes) }))
    .filter((entry) => entry.candidates.length > 0)
    .sort(
      (a, b) =>
        a.candidates.length - b.candidates.length ||
        YEAR_ORDER.indexOf(moduleYear(a.module)) - YEAR_ORDER.indexOf(moduleYear(b.module)) ||
        a.module.name.localeCompare(b.module.name),
    );

  const results = [];
  for (const { module, candidates } of queue) {
    const scored = candidates.map((candidate) => {
      const taken = busy.get(candidate.teacherMatricule) ?? new Set();
      const blocked = new Set(candidate.unavailableSlots.map(slotKey));
      const free = candidate.preferredSlots.filter(
        (slot) => !taken.has(slotKey(slot)) && !blocked.has(slotKey(slot)),
      );
      const currentLoad = load.get(candidate.teacherMatricule) ?? 0;
      const score =
        (statusTier(candidate.status) === 0 ? 30 : 0) +
        (4 - Math.min(candidate.rank, 4)) * 10 +
        Math.min(free.length, 3) * 3 -
        currentLoad * 12;
      return { candidate, free, currentLoad, score };
    });
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        a.currentLoad - b.currentLoad ||
        a.candidate.rank - b.candidate.rank ||
        String(a.candidate.teacherName).localeCompare(String(b.candidate.teacherName)),
    );
    const best = scored[0];
    const matchedSlots = best.free.slice(0, 2);
    load.set(best.candidate.teacherMatricule, best.currentLoad + 1);
    matchedSlots.forEach((slot) => markBusy(best.candidate.teacherMatricule, slotKey(slot)));
    results.push({
      moduleId: module.id ?? null,
      moduleName: module.name,
      year: moduleYear(module),
      teacherMatricule: best.candidate.teacherMatricule,
      teacherName: best.candidate.teacherName,
      type: best.candidate.type,
      sourceRank: best.candidate.rank,
      sourceStatus: best.candidate.status,
      wishId: best.candidate.wishId,
      matchedSlots,
      score: best.score,
      candidateCount: candidates.length,
    });
  }
  return results;
}
