/**
 * Données hors ligne des vœux enseignants (M0) — miroir du jeu de
 * démonstration du backend (backend/src/seed.js).
 */

const RAW_MODULES = [
  ["mod-1", "INF 301", "Algorithmique", "Licence 3", ["CM", "TD", "TP"], 54],
  ["mod-2", "INF 302", "Bases de Données", "Licence 3", ["CM", "TD", "TP"], 45],
  ["mod-3", "INF 303", "Réseaux", "Licence 3", ["CM", "TD", "TP"], 45],
  ["mod-4", "INF 304", "Génie Logiciel", "Licence 3", ["CM", "TD", "TP"], 45],
  ["mod-5", "LNG 201", "Anglais technique", "Licence 3", ["TD"], 18],
  ["mod-6", "HUM 202", "Communication professionnelle", "Licence 3", ["TD"], 18],
  ["mod-7", "INF 101", "Algorithmique 1", "Licence 1", ["CM", "TD", "TP"], 54],
  ["mod-8", "MAT 101", "Analyse 1", "Licence 1", ["CM", "TD"], 54],
  ["mod-9", "INF 102", "Architecture des ordinateurs", "Licence 1", ["CM", "TD", "TP"], 45],
  ["mod-10", "INF 201", "Structures de données", "Licence 2", ["CM", "TD", "TP"], 54],
  ["mod-11", "INF 202", "Systèmes d'information", "Licence 2", ["CM", "TD"], 45],
  ["mod-12", "MAT 201", "Logique mathématique", "Licence 2", ["CM", "TD"], 36],
  ["mod-13", "INF 401", "Compilation avancée", "Master 1", ["CM", "TD", "TP"], 45],
  ["mod-14", "INF 402", "Systèmes distribués", "Master 1", ["CM", "TD", "TP"], 45],
  ["mod-15", "INF 403", "Sécurité informatique", "Master 1", ["CM", "TD", "TP"], 45],
  ["mod-16", "INF 501", "Cloud Computing", "Master 2", ["CM", "TP"], 45],
  ["mod-17", "INF 502", "Projet de fin d'études", "Master 2", ["TD"], 30],
];

export const WISH_MODULES = RAW_MODULES.map(([id, code, name, promo, types, hours]) => ({
  id,
  code,
  name,
  promo,
  types,
  hours,
}));

/** Annuaire des enseignants du département (sélecteur manuel de N1). */
export const WISH_TEACHERS = [
  ["ENS-2026-01", "Dr. Amine Benali"],
  ["ENS-2026-02", "Mme Salima Cherif"],
  ["ENS-2026-03", "Pr. Nadia Mansouri"],
  ["ENS-2026-04", "Mme Lila Zerrouki"],
  ["ENS-2026-05", "Pr. Yacine Boudjema"],
  ["ENS-2026-06", "M. Sofiane Amrani"],
  ["ENS-2026-07", "M. Mehdi Khelifi"],
  ["ENS-2026-08", "Mme Sarah Ouali"],
  ["ENS-2026-09", "Dr. Nadia Khelifi"],
  ["ENS-2026-10", "Pr. Rachid Meziane"],
].map(([matricule, name]) => ({ matricule, name }));

function choice(name, type, rank) {
  const module = WISH_MODULES.find((item) => item.name === name);
  return { moduleId: module.id, moduleName: name, year: module.promo, type, rank };
}

const slot = (day, time) => ({ day, slot: time });

function seedWish(wish) {
  return {
    department: "Département Informatique",
    approvedModules:
      wish.status === "approved"
        ? wish.choices.map(({ moduleId, moduleName, year, type }) => ({ moduleId, moduleName, year, type }))
        : [],
    assignedModules: [],
    decisionNote: "",
    decidedBy: null,
    decidedAt: null,
    createdAt: "2026-12-01T09:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
    unavailableSlots: [],
    note: "",
    ...wish,
  };
}

export const INITIAL_WISHES = [
  seedWish({
    id: "wish-seed-khelifi",
    teacherMatricule: "ENS-2026-09",
    teacherName: "Dr. Nadia Khelifi",
    choices: [
      choice("Bases de Données", "CM", 1),
      choice("Systèmes d'information", "TD", 2),
      choice("Cloud Computing", "CM", 3),
      choice("Sécurité informatique", "TD", 4),
    ],
    preferredSlots: [slot("dimanche", "08:00"), slot("mardi", "09:30"), slot("mercredi", "11:00")],
    unavailableSlots: [slot("jeudi", "16:00")],
    note: "Disponible de préférence en matinée.",
    status: "pending",
  }),
  seedWish({
    id: "wish-seed-meziane",
    teacherMatricule: "ENS-2026-10",
    teacherName: "Pr. Rachid Meziane",
    choices: [
      choice("Algorithmique 1", "CM", 1),
      choice("Structures de données", "CM", 2),
      choice("Algorithmique", "CM", 3),
      choice("Compilation avancée", "CM", 4),
    ],
    preferredSlots: [slot("lundi", "08:00"), slot("mercredi", "08:00"), slot("jeudi", "09:30")],
    status: "pending",
  }),
  seedWish({
    id: "wish-seed-cherif",
    teacherMatricule: "ENS-2026-02",
    teacherName: "Mme Salima Cherif",
    choices: [
      choice("Algorithmique", "TD", 1),
      choice("Analyse 1", "TD", 2),
      choice("Logique mathématique", "TD", 3),
    ],
    preferredSlots: [slot("dimanche", "09:30"), slot("mercredi", "14:30")],
    status: "approved",
    decidedBy: "Pr. Karim Mansouri",
    decidedAt: "02 déc. 2026 · 10:00",
  }),
];
