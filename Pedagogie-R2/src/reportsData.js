/**
 * Données hors ligne des rapports hebdomadaires et des EMD — miroir du jeu
 * de démonstration du backend (backend/src/seed.js).
 */

const absence = (id, sessionId, teacherName, teacherMatricule, module, type, group, room, day, slot, date, source, status, reason) => ({
  id,
  sessionId,
  teacherName,
  teacherMatricule,
  module,
  type,
  promo: "Licence 3",
  group,
  room,
  day,
  slot,
  date,
  source,
  status,
  reason,
  makeUpStatus: status === "levee" ? "sans_objet" : "a_rattraper",
  regularization: null,
  decidedBy: null,
});

export const INITIAL_TEACHER_ABSENCES = [
  absence("tabs-seed-1", "ses-18", "Dr. Amine Benali", "ENS-2026-01", "Réseaux", "TD", "Groupe 1", "Salle B-04", "jeudi", "16:00", "2026-11-26", "declared", "confirmee", "Jury de soutenance à l'extérieur."),
  absence("tabs-seed-2", "ses-10", "Mme Lila Zerrouki", "ENS-2026-04", "Génie Logiciel", "CM", "Groupe 1", "Amphi B", "mardi", "11:00", "2026-11-24", "auto", "presumee", "Appel non ouvert 15 min après le début de la séance."),
  absence("tabs-seed-3", "ses-6", "M. Sofiane Amrani", "ENS-2026-06", "Réseaux", "TP", "Groupe 1", "Labo C-05", "lundi", "09:30", "2026-11-23", "auto", "levee", "Appel non ouvert 15 min après le début de la séance."),
  absence("tabs-seed-4", "ses-3", "Pr. Nadia Mansouri", "ENS-2026-03", "Bases de Données", "CM", "Groupe 1", "Amphi B", "dimanche", "13:00", "2026-11-29", "declared", "confirmee", "Mission scientifique (colloque)."),
];

export const INITIAL_EXAMS = [
  ["emd-seed-1", "Algorithmique", "Tous les groupes", "2027-01-10", "08:00", "Amphi A", ["Dr. Amine Benali", "Mme Salima Cherif"]],
  ["emd-seed-2", "Bases de Données", "Tous les groupes", "2027-01-11", "08:00", "Amphi A", ["Pr. Nadia Mansouri", "Mme Lila Zerrouki"]],
  ["emd-seed-3", "Réseaux", "Tous les groupes", "2027-01-12", "09:30", "Amphi B", ["Dr. Amine Benali", "M. Sofiane Amrani"]],
  ["emd-seed-4", "Génie Logiciel", "Tous les groupes", "2027-01-13", "08:00", "Amphi A", ["Mme Lila Zerrouki", "M. Mehdi Khelifi"]],
  ["emd-seed-5", "Anglais technique", "Groupe 1", "2027-01-14", "11:00", "Salle A-05", ["Mme Sarah Ouali"]],
  ["emd-seed-6", "Communication professionnelle", "Tous les groupes", "2027-01-14", "13:00", "Amphi B", ["Mme Sarah Ouali", "Pr. Yacine Boudjema"]],
].map(([id, module, group, date, slot, room, proctors]) => ({
  id,
  module,
  promo: "Licence 3",
  group,
  date,
  slot,
  room,
  proctors,
  kind: "EMD",
  status: "brouillon",
}));
