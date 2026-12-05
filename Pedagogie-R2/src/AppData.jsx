import { createContext, useContext, useEffect, useState } from "react";
import { api, getCurrentUser, getToken, isBackendConnected, sync } from "./services/api";
import { INITIAL_WISHES, WISH_MODULES, WISH_TEACHERS } from "./wishData";
import { INITIAL_EXAMS, INITIAL_TEACHER_ABSENCES } from "./reportsData";
import {
  absenceStats,
  dayOfIso,
  elapsedWeeks,
  hoursDistribution,
  localIsoDate,
  roomOccupancy,
  teacherLoad,
  weekLabel,
  weekStart,
  weeklyTeacherReport,
  isSectionWide,
  sessionConflict,
  teachingWeekDays,
  teachingWeekRange,
  teachingWeekStart,
  DEFAULT_TIME_GRID,
  generateTimeSlots,
  normalizeTimeGrid,
  facultyCoverage,
} from "./analytics";
import {
  WISH_MESSAGES,
  buildModulesByYear,
  computeAutoAssignments,
  hasValidWish,
  moduleYear,
  normalizeYear,
  validateWishPayload,
} from "./wishLogic";
import { buildGrades } from "./progresGradeData";

// RG-01 : semaine de cours affichée (dimanche → jeudi ; la suivante le vendredi et le samedi).
export const TEACHING_WEEK_START = teachingWeekStart();
export const TEACHING_WEEK_RANGE = teachingWeekRange();
const TEACHING_DAYS = teachingWeekDays();
export const DAYS = [
  { id: "dimanche", short: "Dim", label: "Dimanche" },
  { id: "lundi", short: "Lun", label: "Lundi" },
  { id: "mardi", short: "Mar", label: "Mardi" },
  { id: "mercredi", short: "Mer", label: "Mercredi" },
  { id: "jeudi", short: "Jeu", label: "Jeudi" },
].map((day) => ({ ...TEACHING_DAYS.find((item) => item.id === day.id), ...day }));

export const JS_DAY_IDS = [
  "dimanche",
  "lundi",
  "mardi",
  "mercredi",
  "jeudi",
  "vendredi",
  "samedi",
];

export const TIME_SLOTS = [
  { id: "08:00", start: "08:00", end: "09:30" },
  { id: "09:30", start: "09:30", end: "11:00" },
  { id: "11:00", start: "11:00", end: "12:30" },
  { id: "pause", start: "12:30", end: "13:00", isBreak: true },
  { id: "13:00", start: "13:00", end: "14:30" },
  { id: "14:30", start: "14:30", end: "16:00" },
  { id: "16:00", start: "16:00", end: "17:30" },
];

export const SLOT_INDEX = new Map(
  TIME_SLOTS.map((slot, index) => [slot.id, index]),
);

/**
 * RG-02 : grille horaire active du département (horaire normal ou Ramadan).
 * TIME_SLOTS et SLOT_INDEX sont mis à jour EN PLACE : toutes les vues (EDT
 * étudiant, enseignant, chef) et slotRangeLabel() suivent la grille dès le
 * rendu suivant. Les identifiants restent ceux des positions (« 08:00 » = 1re
 * séance…), seules les heures affichées changent.
 */
let activeGridSignature = JSON.stringify(TIME_SLOTS);
export function applyTimeGrid(slots) {
  if (!Array.isArray(slots) || slots.filter((slot) => !slot.isBreak).length === 0) return false;
  const next = slots.map(({ id, start, end, isBreak }) => (isBreak ? { id, start, end, isBreak: true } : { id, start, end }));
  const signature = JSON.stringify(next);
  if (signature === activeGridSignature) return false;
  activeGridSignature = signature;
  TIME_SLOTS.splice(0, TIME_SLOTS.length, ...next);
  SLOT_INDEX.clear();
  TIME_SLOTS.forEach((slot, index) => SLOT_INDEX.set(slot.id, index));
  return true;
}

/** « Dimanche au jeudi, 08:00 – 17:30 (pause 12:30 – 13:00). » selon la grille active. */
export function timeGridSummary() {
  const teaching = TIME_SLOTS.filter((slot) => !slot.isBreak);
  const pause = TIME_SLOTS.find((slot) => slot.isBreak);
  const range = `${teaching[0]?.start ?? "08:00"} – ${teaching.at(-1)?.end ?? "17:30"}`;
  return pause ? `Dimanche au jeudi, ${range} (pause ${pause.start} – ${pause.end}).` : `Dimanche au jeudi, ${range} (sans pause déjeuner).`;
}

/** Départements autorisés par défaut pour chaque salle (attribution du doyen, C-02). */
export const DEFAULT_ROOM_DEPARTMENTS = {
  "Amphi A": ["Département Informatique", "Département Mathématiques"],
  "Amphi B": ["Département Informatique", "Département Mathématiques"],
  "Salle A-05": ["Département Informatique", "Département Mathématiques"],
  "Salle A-12": ["Département Informatique", "Département Mathématiques"],
  "Salle B-06": ["Département Informatique", "Département Mathématiques"],
  "Salle C-03": ["Département Informatique", "Département Mathématiques"],
  "Labo C-05": ["Département Informatique", "Département Mathématiques"],
};
export const roomDepartmentsOf = (room) =>
  Array.isArray(room?.departments) ? room.departments : DEFAULT_ROOM_DEPARTMENTS[room?.code] ?? ["Département Informatique"];

export const PROMOS = ["Licence 3", "Licence 2", "Master 1"];
export const GROUPS = ["Groupe 1", "Groupe 2", "Groupe 3"];

export const TEACHERS = [
  "Dr. Amine Benali",
  "Mme Salima Cherif",
  "Pr. Nadia Mansouri",
  "Mme Lila Zerrouki",
  "Pr. Yacine Boudjema",
  "M. Sofiane Amrani",
  "M. Mehdi Khelifi",
  "Mme Sarah Ouali",
];

export const MODULES = [
  {
    code: "INF 301",
    name: "Algorithmique",
    specialty: "Informatique",
    promo: "Licence 3",
    hours: 54,
    totalSessions: 18,
    types: ["CM", "TD", "TP"],
  },
  {
    code: "INF 302",
    name: "Bases de Données",
    specialty: "Informatique",
    promo: "Licence 3",
    hours: 45,
    totalSessions: 15,
    types: ["CM", "TD", "TP"],
  },
  {
    code: "INF 303",
    name: "Réseaux",
    specialty: "Informatique",
    promo: "Licence 3",
    hours: 45,
    totalSessions: 15,
    types: ["CM", "TD", "TP"],
  },
  {
    code: "INF 304",
    name: "Génie Logiciel",
    specialty: "Informatique",
    promo: "Licence 3",
    hours: 45,
    totalSessions: 15,
    types: ["CM", "TD", "TP"],
  },
  {
    code: "LNG 201",
    name: "Anglais technique",
    specialty: "Informatique",
    promo: "Licence 3",
    hours: 18,
    totalSessions: 12,
    types: ["TD"],
  },
  {
    code: "HUM 202",
    name: "Communication professionnelle",
    specialty: "Informatique",
    promo: "Licence 3",
    hours: 18,
    totalSessions: 12,
    types: ["TD"],
  },
];

// 10 salles dont 1 en maintenance (référentiel simulé R13)
export const INITIAL_R13_ROOMS = [
  { code: "Amphi A", type: "Amphi", building: "Bloc A", capacity: 180, status: "available" },
  { code: "Amphi B", type: "Amphi", building: "Bloc B", capacity: 160, status: "available" },
  { code: "Salle A-05", type: "TD", building: "Bloc A", capacity: 40, status: "available" },
  { code: "Salle A-12", type: "TD", building: "Bloc A", capacity: 40, status: "available" },
  { code: "Salle B-04", type: "TD", building: "Bloc B", capacity: 35, status: "available" },
  { code: "Salle B-06", type: "TD", building: "Bloc B", capacity: 35, status: "available" },
  {
    code: "Salle S-10",
    type: "TD",
    building: "Bloc S",
    capacity: 35,
    status: "maintenance",
    note: "Maintenance électrique R13 en cours",
  },
  { code: "Salle C-03", type: "TD", building: "Bloc C", capacity: 30, status: "available" },
  { code: "Labo C-05", type: "TP", building: "Bloc C", capacity: 25, status: "available" },
  { code: "Labo C-07", type: "TP", building: "Bloc C", capacity: 25, status: "available" },
];

export const INITIAL_ACADEMIC_LEVELS = [
  {
    id: "lvl-l1",
    name: "Licence 1",
    groups: ["Groupe 1", "Groupe 2"],
    modules: ["Algorithmique 1", "Analyse 1", "Architecture des ordinateurs"],
  },
  {
    id: "lvl-l2",
    name: "Licence 2",
    groups: ["Groupe 1", "Groupe 2"],
    modules: ["Structures de données", "Systèmes d'information", "Logique mathématique"],
  },
  {
    id: "lvl-l3",
    name: "Licence 3",
    groups: ["Groupe 1", "Groupe 2", "Groupe 3"],
    modules: [
      "Algorithmique",
      "Bases de Données",
      "Réseaux",
      "Génie Logiciel",
      "Anglais technique",
      "Communication professionnelle",
    ],
  },
  {
    id: "lvl-m1",
    name: "Master 1",
    groups: ["Groupe 1"],
    modules: ["Compilation avancée", "Systèmes distribués", "Sécurité informatique"],
  },
  {
    id: "lvl-m2",
    name: "Master 2",
    groups: ["Groupe 1"],
    modules: ["Cloud Computing", "Projet de fin d'études"],
  },
];

export const GROUP_ROSTERS = {
  "Groupe 1": [
    { id: "s1", name: "Sadaoui Mohamed Chafik", matricule: "202331045891" },
    { id: "s2", name: "Benali Amine", matricule: "202331045901" },
    { id: "s3", name: "Cherif Salima", matricule: "202331045912" },
    { id: "s4", name: "Khelifi Mehdi", matricule: "202331045923" },
    { id: "s5", name: "Mansouri Nadia", matricule: "202331045934" },
    { id: "s6", name: "Zerrouki Lila", matricule: "202331045945" },
  ],
  "Groupe 2": [
    { id: "s7", name: "Amrani Sofiane", matricule: "202331045892" },
    { id: "s8", name: "Boudjema Yacine", matricule: "202331045967" },
    { id: "s9", name: "Ouali Sarah", matricule: "202331045978" },
    { id: "s10", name: "Lounis Amina", matricule: "202331045989" },
    { id: "s11", name: "Ait Saadi Rachid", matricule: "202331045990" },
    { id: "s12", name: "Haddad Yasmine", matricule: "202331045991" },
  ],
  "Groupe 3": [
    { id: "s13", name: "Bouzid Karim", matricule: "202331046001" },
    { id: "s14", name: "Merzouki Lina", matricule: "202331046002" },
    { id: "s15", name: "Taleb Omar", matricule: "202331046003" },
    { id: "s16", name: "Saadi Ines", matricule: "202331046004" },
  ],
};

/** Effectif d'une séance (RG-07) : le groupe, ou toute la section pour un CM. */
function localHeadcount(session) {
  const students = ALL_STUDENTS.filter((item) => !session.promo || item.promo === session.promo);
  return (isSectionWide(session) ? students : students.filter((item) => item.group === session.group)).length || null;
}

const ALL_STUDENTS = Object.entries(GROUP_ROSTERS).flatMap(
  ([group, students]) =>
    students.map((student) => ({
      ...student,
      group,
      promo: "Licence 3",
    })),
);

/** Notes PROGRES simulées (hors ligne) — LECTURE SEULE, jamais modifiées. */
const LOCAL_GRADES = Object.freeze(
  buildGrades(
    ALL_STUDENTS.map((student) => ({
      ...student,
      department: "Département Informatique",
    })),
  ).map((grade) => Object.freeze(grade)),
);

/** Annuaire de la messagerie hiérarchique (miroir des comptes du backend). */
export const MESSAGING_DIRECTORY = [
  { matricule: "REC-2026-01", name: "Pr. Abdelkader Belkacem", role: "N3" },
  { matricule: "FAC-2026-01", name: "Pr. Samira Boudiaf", role: "N2" },
  { matricule: "DEPT-2026-01", name: "Pr. Karim Mansouri", role: "N1" },
  { matricule: "DEPT-2026-02", name: "Pr. Leila Hamdi", role: "N1" },
  ...TEACHERS.map((name, index) => ({
    matricule: `ENS-2026-0${index + 1}`,
    name,
    role: "A2",
  })),
];

const INITIAL_MESSAGES = [
  {
    id: "msg-seed-3",
    senderMatricule: "DEPT-2026-01",
    senderName: "Pr. Karim Mansouri",
    senderRole: "N1",
    recipientRole: "A2",
    recipientMatricule: null,
    recipientLabel: "Tous les enseignants",
    subject: "Rappel : clôture des appels avant le 15 décembre",
    body: "Chers collègues, merci de clôturer l'ensemble de vos appels de présence avant le 15 décembre afin de finaliser les statistiques d'assiduité du semestre.",
    parentId: null,
    attachment: null,
    createdAt: "03 déc. 2026 · 08:45",
    createdAtIso: "2026-12-03T08:45:00.000Z",
  },
  {
    id: "msg-seed-2",
    senderMatricule: "FAC-2026-01",
    senderName: "Pr. Samira Boudiaf",
    senderRole: "N2",
    recipientRole: "N1",
    recipientMatricule: "DEPT-2026-01",
    recipientLabel: "Pr. Karim Mansouri (Chef de département)",
    subject: "Consolidation des taux d'assiduité",
    body: "Suite à la circulaire du Rectorat, merci de consolider les taux d'assiduité par module et de me signaler les groupes au-delà du seuil d'alerte.",
    parentId: null,
    attachment: null,
    createdAt: "02 déc. 2026 · 14:10",
    createdAtIso: "2026-12-02T14:10:00.000Z",
  },
  {
    id: "msg-seed-1",
    senderMatricule: "REC-2026-01",
    senderName: "Pr. Abdelkader Belkacem",
    senderRole: "N3",
    recipientRole: "N2",
    recipientMatricule: "FAC-2026-01",
    recipientLabel: "Pr. Samira Boudiaf (Doyen)",
    subject: "Circulaire — Bilan pédagogique du semestre 1",
    body: "Madame la Doyenne, merci de me transmettre avant le 20 décembre le bilan consolidé d'assiduité et de réussite de la faculté (taux d'admission PROGRES, exclusions W3).",
    parentId: null,
    attachment: null,
    createdAt: "02 déc. 2026 · 09:30",
    createdAtIso: "2026-12-02T09:30:00.000Z",
  },
];

const INITIAL_SESSIONS = [
  {
    id: "ses-1",
    day: "dimanche",
    slot: "08:00",
    module: "Algorithmique",
    type: "CM",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Amphi A",
    teacher: "Dr. Amine Benali",
    status: "brouillon",
  },
  {
    id: "ses-2",
    day: "dimanche",
    slot: "09:30",
    module: "Algorithmique",
    type: "TD",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Salle B-04",
    teacher: "Mme Salima Cherif",
    status: "brouillon",
  },
  {
    id: "ses-3",
    day: "dimanche",
    slot: "13:00",
    module: "Bases de Données",
    type: "CM",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Amphi B",
    teacher: "Pr. Nadia Mansouri",
    status: "brouillon",
  },
  {
    id: "ses-4",
    day: "dimanche",
    slot: "16:00",
    module: "Génie Logiciel",
    type: "TP",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Labo C-07",
    teacher: "Mme Lila Zerrouki",
    status: "brouillon",
  },
  {
    id: "ses-5",
    day: "lundi",
    slot: "08:00",
    module: "Réseaux",
    type: "CM",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Amphi A",
    teacher: "Pr. Yacine Boudjema",
    status: "brouillon",
  },
  {
    id: "ses-6",
    day: "lundi",
    slot: "09:30",
    module: "Réseaux",
    type: "TP",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Labo C-05",
    teacher: "M. Sofiane Amrani",
    status: "brouillon",
  },
  {
    id: "ses-7",
    day: "lundi",
    slot: "13:00",
    module: "Bases de Données",
    type: "CM",
    promo: "Licence 3",
    group: "Groupe 2",
    room: "Amphi B",
    teacher: "Dr. Amine Benali",
    status: "brouillon",
  },
  {
    id: "ses-8",
    day: "lundi",
    slot: "14:30",
    module: "Réseaux",
    type: "TP",
    promo: "Licence 3",
    group: "Groupe 2",
    room: "Labo C-07",
    teacher: "Dr. Amine Benali",
    status: "brouillon",
  },
  {
    id: "ses-9",
    day: "mardi",
    slot: "08:00",
    module: "Bases de Données",
    type: "TD",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Salle B-06",
    teacher: "M. Mehdi Khelifi",
    status: "brouillon",
  },
  {
    id: "ses-10",
    day: "mardi",
    slot: "11:00",
    module: "Génie Logiciel",
    type: "CM",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Amphi B",
    teacher: "Mme Lila Zerrouki",
    status: "brouillon",
  },
  {
    id: "ses-11",
    day: "mardi",
    slot: "14:30",
    module: "Anglais technique",
    type: "TD",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Salle C-03",
    teacher: "Mme Sarah Ouali",
    status: "brouillon",
  },
  {
    id: "ses-12",
    day: "mercredi",
    slot: "08:00",
    module: "Réseaux",
    type: "TD",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Salle B-04",
    teacher: "Pr. Yacine Boudjema",
    status: "brouillon",
  },
  {
    id: "ses-13",
    day: "mercredi",
    slot: "11:00",
    module: "Réseaux",
    type: "CM",
    promo: "Licence 3",
    group: "Groupe 2",
    room: "Amphi A",
    teacher: "Dr. Amine Benali",
    status: "brouillon",
  },
  {
    id: "ses-14",
    day: "mercredi",
    slot: "14:30",
    module: "Algorithmique",
    type: "TP",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Labo C-05",
    teacher: "Mme Salima Cherif",
    status: "brouillon",
  },
  {
    id: "ses-15",
    day: "jeudi",
    slot: "08:00",
    module: "Génie Logiciel",
    type: "TP",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Labo C-07",
    teacher: "Mme Lila Zerrouki",
    status: "brouillon",
  },
  {
    id: "ses-16",
    day: "jeudi",
    slot: "09:30",
    module: "Algorithmique",
    type: "TD",
    promo: "Licence 3",
    group: "Groupe 2",
    room: "Salle B-04",
    teacher: "Dr. Amine Benali",
    status: "brouillon",
  },
  {
    id: "ses-17",
    day: "jeudi",
    slot: "13:00",
    module: "Communication professionnelle",
    type: "TD",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Salle A-05",
    teacher: "Mme Sarah Ouali",
    status: "brouillon",
  },
  {
    id: "ses-18",
    day: "jeudi",
    slot: "16:00",
    module: "Réseaux",
    type: "TD",
    promo: "Licence 3",
    group: "Groupe 1",
    room: "Salle B-04",
    teacher: "Dr. Amine Benali",
    status: "brouillon",
  },
];

const INITIAL_ABSENCE_RECORDS = [
  {
    id: "abs-1",
    studentMatricule: "202331045891",
    studentName: "Sadaoui Mohamed Chafik",
    group: "Groupe 1",
    promo: "Licence 3",
    module: "Algorithmique",
    sessionId: "ses-1",
    date: "01 déc. 2026",
    slot: "08:00 – 09:30",
    status: "non_justifiee",
    justificatif: null,
  },
  {
    id: "abs-2",
    studentMatricule: "202331045891",
    studentName: "Sadaoui Mohamed Chafik",
    group: "Groupe 1",
    promo: "Licence 3",
    module: "Réseaux",
    sessionId: "ses-5",
    date: "29 nov. 2026",
    slot: "08:00 – 09:30",
    status: "non_justifiee",
    justificatif: null,
  },
  {
    id: "abs-3",
    studentMatricule: "202331045891",
    studentName: "Sadaoui Mohamed Chafik",
    group: "Groupe 1",
    promo: "Licence 3",
    module: "Réseaux",
    sessionId: "ses-12",
    date: "25 nov. 2026",
    slot: "08:00 – 09:30",
    status: "non_justifiee",
    justificatif: null,
  },
  {
    id: "abs-4",
    studentMatricule: "202331045891",
    studentName: "Sadaoui Mohamed Chafik",
    group: "Groupe 1",
    promo: "Licence 3",
    module: "Génie Logiciel",
    sessionId: "ses-4",
    date: "24 nov. 2026",
    slot: "16:00 – 17:30",
    status: "non_justifiee",
    justificatif: null,
  },
  {
    id: "abs-5",
    studentMatricule: "202331045891",
    studentName: "Sadaoui Mohamed Chafik",
    group: "Groupe 1",
    promo: "Licence 3",
    module: "Génie Logiciel",
    sessionId: "ses-10",
    date: "20 nov. 2026",
    slot: "11:00 – 12:30",
    status: "non_justifiee",
    justificatif: null,
  },
  {
    id: "abs-6",
    studentMatricule: "202331045901",
    studentName: "Benali Amine",
    group: "Groupe 1",
    promo: "Licence 3",
    module: "Algorithmique",
    sessionId: "ses-1",
    date: "01 déc. 2026",
    slot: "08:00 – 09:30",
    status: "non_justifiee",
    justificatif: null,
  },
  {
    id: "abs-7",
    studentMatricule: "202331045901",
    studentName: "Benali Amine",
    group: "Groupe 1",
    promo: "Licence 3",
    module: "Algorithmique",
    sessionId: "ses-2",
    date: "27 nov. 2026",
    slot: "09:30 – 11:00",
    status: "non_justifiee",
    justificatif: null,
  },
  {
    id: "abs-8",
    studentMatricule: "202331045892",
    studentName: "Amrani Sofiane",
    group: "Groupe 2",
    promo: "Licence 3",
    module: "Réseaux",
    sessionId: "ses-8",
    date: "30 nov. 2026",
    slot: "14:30 – 16:00",
    status: "non_justifiee",
    justificatif: null,
  },
];

const INITIAL_ANNOUNCEMENTS = [
  {
    id: "ann-1",
    category: "Changement de salle",
    promo: "Licence 3",
    group: "Groupe 1",
    message:
      "Le TD d'algorithmique de jeudi est déplacé en salle B-04. Merci de prévenir votre groupe.",
    author: "Dr. Amine Benali",
    createdAt: "03 déc. 2026",
  },
];

const INITIAL_RESOURCES = [
  {
    id: "res-1",
    title: "Cours 1 — Complexité algorithmique",
    module: "Algorithmique",
    specialty: "Informatique",
    promo: "Licence 3",
    group: "Groupe 1",
    type: "PDF",
    size: "1,8 Mo",
    fileName: "algo-cours1.pdf",
    author: "Dr. Amine Benali",
    version: 2,
    createdAt: "03 déc. 2026",
    history: [
      { version: 1, date: "01 déc. 2026" },
      { version: 2, date: "03 déc. 2026" },
    ],
  },
  {
    id: "res-2",
    title: "TD 3 — Requêtes SQL avancées",
    module: "Bases de Données",
    specialty: "Informatique",
    promo: "Licence 3",
    group: "Tous les groupes",
    type: "TD",
    size: "640 Ko",
    fileName: "bd-td3.pdf",
    author: "Dr. Amine Benali",
    version: 1,
    createdAt: "01 déc. 2026",
    history: [{ version: 1, date: "01 déc. 2026" }],
  },
  {
    id: "res-3",
    title: "TP 2 — Routage OSPF (Réservé Groupe 2)",
    module: "Réseaux",
    specialty: "Informatique",
    promo: "Licence 3",
    group: "Groupe 2",
    type: "PDF",
    size: "920 Ko",
    fileName: "reseaux-tp2-g2.pdf",
    author: "Dr. Amine Benali",
    version: 1,
    createdAt: "02 déc. 2026",
    history: [{ version: 1, date: "02 déc. 2026" }],
  },
];

const INITIAL_MAKEUP_REQUESTS = [
  {
    id: "rat-1",
    module: "Algorithmique",
    type: "TD",
    promo: "Licence 3",
    group: "Groupe 1",
    teacher: "Dr. Amine Benali",
    room: null,
    assignedRoom: null,
    day: "mardi",
    date: "2026-12-08",
    slot: "13:00",
    slotLabel: "13:00 – 14:30",
    reason: "Séance manquée pour cause de participation à un jury de projet.",
    status: "pending",
    decisionNote: "",
    reviewedAt: null,
    createdAt: "01 déc. 2026",
  },
  {
    id: "rat-2",
    module: "Réseaux",
    type: "TP",
    promo: "Licence 3",
    group: "Groupe 2",
    teacher: "Dr. Amine Benali",
    room: "Labo C-07",
    assignedRoom: "Labo C-07",
    day: "mercredi",
    date: "2026-12-09",
    slot: "14:30",
    slotLabel: "14:30 – 16:00",
    reason: "Report de la séance suite à une indisponibilité du laboratoire.",
    status: "approved",
    decisionNote: "Salle Labo C-07 attribuée et créneau confirmé par N1.",
    reviewedAt: "29 nov. 2026 · 10:30",
    createdAt: "28 nov. 2026",
  },
];

const INITIAL_SUGGESTED_EDTS = [];

const INITIAL_NOTIFICATIONS = [
  {
    id: "notif-1",
    targetRoles: ["A1", "A2", "N1"],
    title: "Contrôle R13 actif",
    message: "La salle Salle S-10 est actuellement marquée en maintenance dans R13.",
    createdAt: "03 déc. 2026 · 08:15",
    readBy: [],
  },
  {
    id: "notif-2",
    targetRoles: ["N1"],
    title: "Demande de rattrapage",
    message: "Dr. Amine Benali a soumis une demande de rattrapage en Algorithmique (Groupe 1).",
    createdAt: "01 déc. 2026 · 14:20",
    readBy: [],
  },
];

const INITIAL_W1_TIMELINE = [
  {
    id: "w1-1",
    label: "Brouillon",
    step: "Saisie des séances par le département (N1)",
    status: "done",
    timestamp: "02 déc. 2026 · 09:00",
  },
  {
    id: "w1-2",
    label: "Validé",
    step: "Vérification automatique conflits & disponibilité R13",
    status: "current",
    timestamp: "En cours",
  },
  {
    id: "w1-3",
    label: "Publié",
    step: "Publication officielle et verrouillage de l'EDT",
    status: "pending",
    timestamp: "En attente",
  },
];

const INITIAL_EXCLUSIONS = [
  {
    id: "exc-1",
    studentMatricule: "202331045990",
    studentName: "Ait Saadi Rachid",
    group: "Groupe 2",
    module: "Réseaux",
    absenceCount: 3,
    absenceRate: 20,
    reason: "Seuil d'assiduité dépassé (3 absences non justifiées).",
    status: "confirmed",
    proposedAt: "30 nov. 2026 · 10:12",
    decidedAt: "02 déc. 2026 · 15:40",
    decisionNote: "Décision validée par la commission de faculté.",
    verificationCode: "PV-R2Q7K9M1",
    progresSynced: true,
  },
];

const AppDataContext = createContext(null);

let sequence = 0;

function nextId(prefix) {
  sequence += 1;
  return `${prefix}-${Date.now()}-${sequence}`;
}

export function shortDate() {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date());
}

export function nowTimestamp() {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());
}

/** RG-10 : QR renouvelé toutes les 20 s (aligné sur QR_TTL_SECONDS du backend). */
export const QR_TTL_MS = 20_000;
/** RG-09 : scan accepté jusqu'à 15 min après l'ouverture de l'appel. */
export const SCAN_WINDOW_MS = 15 * 60_000;
/** RG-12 : seuil d'absences par défaut. */
export const DEFAULT_ABSENCE_THRESHOLD = 5;

export function createQrToken() {
  return Math.random().toString(36).slice(2, 10).toUpperCase();
}

export function slotRangeLabel(slotId) {
  const slot = TIME_SLOTS.find((item) => item.id === slotId);
  return slot ? `${slot.start} – ${slot.end}` : slotId;
}

export function dayLabel(dayId) {
  return DAYS.find((item) => item.id === dayId)?.label ?? dayId;
}

export function canAccessResource(resource, user) {
  if (!user || user.role !== "A1") return true;
  const promoMatch =
    resource.promo === user.promo || resource.promo === "Toutes les promos";
  const groupMatch =
    resource.group === user.group || resource.group === "Tous les groupes";
  return promoMatch && groupMatch;
}

export function AppDataProvider({ children }) {
  const [sessions, setSessions] = useState(INITIAL_SESSIONS);
  const [rooms, setRooms] = useState(() => INITIAL_R13_ROOMS.map((room) => ({ ...room, departments: roomDepartmentsOf(room) })));
  const [academicLevels, setAcademicLevels] = useState(INITIAL_ACADEMIC_LEVELS);
  const [edtStatus, setEdtStatus] = useState("brouillon");
  const [edtLevelStatus, setEdtLevelStatus] = useState(() =>
    Object.fromEntries(
      INITIAL_ACADEMIC_LEVELS.map((lvl) => [lvl.id, "brouillon"]),
    ),
  );
  const [w1Timeline, setW1Timeline] = useState(INITIAL_W1_TIMELINE);
  const [absenceRecords, setAbsenceRecords] = useState(INITIAL_ABSENCE_RECORDS);
  const [absenceThreshold, setAbsenceThreshold] = useState(DEFAULT_ABSENCE_THRESHOLD);
  const [exclusions, setExclusions] = useState(INITIAL_EXCLUSIONS);
  const [announcements, setAnnouncements] = useState(INITIAL_ANNOUNCEMENTS);
  const [resources, setResources] = useState(INITIAL_RESOURCES);
  const [makeupRequests, setMakeupRequests] = useState(INITIAL_MAKEUP_REQUESTS);
  const [suggestedEdts, setSuggestedEdts] = useState(INITIAL_SUGGESTED_EDTS);
  const [notifications, setNotifications] = useState(INITIAL_NOTIFICATIONS);
  const [qrSessions, setQrSessions] = useState({});
  const [liveAttendance, setLiveAttendance] = useState({});
  const [closedSessions, setClosedSessions] = useState({});
  const [messages, setMessages] = useState(INITIAL_MESSAGES);
  // Vœux enseignants (M0) : propositions, attributions et catalogue serveur.
  const [wishes, setWishes] = useState(INITIAL_WISHES);
  const [moduleAssignments, setModuleAssignments] = useState([]);
  const [serverModuleYears, setServerModuleYears] = useState(null);
  // Rapports hebdomadaires, absences enseignants et EMD (repli hors ligne local).
  const [teacherAbsences, setTeacherAbsences] = useState(INITIAL_TEACHER_ABSENCES);
  const [exams, setExams] = useState(INITIAL_EXAMS);
  // Étudiants réels (comptes A1 du serveur) pour les profils de supervision.
  const [serverStudents, setServerStudents] = useState(null);
  const [localWeeklyReports, setLocalWeeklyReports] = useState([]);
  const [deptSettings, setDeptSettings] = useState(() => ({
    department: "Département Informatique",
    absenceThreshold: DEFAULT_ABSENCE_THRESHOLD,
    countCmAbsences: false,
    pondTD: 0.75,
    pondTP: 0.5,
    referenceLoad: 9,
    timeGrid: normalizeTimeGrid(DEFAULT_TIME_GRID),
    modules: MODULES.map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      promo: m.promo,
      countsAbsences: m.name !== "Communication professionnelle",
    })),
  }));

  // Les séances de l'EDT reviennent chaque semaine : à minuit, l'état des
  // appels du jour (QR, présences, clôtures) repart à zéro.
  useEffect(() => {
    let day = new Date().toDateString();
    const timer = window.setInterval(() => {
      const current = new Date().toDateString();
      if (current === day) return;
      day = current;
      setClosedSessions({});
      setLiveAttendance({});
      setQrSessions({});
    }, 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;

    async function refreshNotifications() {
      if (!getToken() || getToken() === "offline-demo") return;
      try {
        const data = await api.notifications.list();
        if (active && Array.isArray(data)) setNotifications(data);
      } catch {
        /* API indisponible : on conserve les notifications locales */
      }
      // Absences (W2) : source de vérité = serveur. Un appel clôturé sur le
      // téléphone de l'enseignant apparaît en ≤ 5 s dans le profil de
      // l'étudiant (compteurs, taux, seuil) et chez N1 (alertes, justificatifs).
      try {
        const records = await api.absences.list();
        if (active && Array.isArray(records)) setAbsenceRecords(records);
      } catch {
        /* hors ligne : on conserve les absences locales */
      }
      // Demandes de rattrapage (W4) : l'enseignant les dépose sur son appareil,
      // le chef de département les voit et attribue une salle sur le sien.
      try {
        const requests = await api.makeups.list();
        if (active && Array.isArray(requests)) {
          setMakeupRequests(
            requests
              .map((item) => ({
                ...item,
                room: item.room === "À attribuer" ? null : item.room ?? null,
                assignedRoom: item.status === "approved" ? item.room : null,
                decisionNote: item.reviewNote ?? item.decisionNote ?? "",
              }))
              .sort((a, b) => String(b.createdAtIso ?? "").localeCompare(String(a.createdAtIso ?? ""))),
          );
        }
      } catch {
        /* hors ligne : on conserve les demandes locales */
      }
      // EDT et niveaux : source de vérité = serveur, déjà filtrée par profil
      // (un chef de département ne reçoit que les niveaux et séances de son département).
      try {
        const [remoteSessions, remoteLevels] = await Promise.all([api.sessions.list(), api.levels.list()]);
        if (active && Array.isArray(remoteSessions)) setSessions(remoteSessions);
        if (active && Array.isArray(remoteLevels) && remoteLevels.length > 0) {
          setAcademicLevels(
            remoteLevels.map(({ id, name, groups, modules, department }) => ({ id, name, groups: groups ?? [], modules: modules ?? [], department })),
          );
          setEdtLevelStatus(Object.fromEntries(remoteLevels.map((level) => [level.id, level.status ?? "brouillon"])));
        }
      } catch {
        /* hors ligne : on conserve l'EDT local */
      }
      // Référentiels partagés : salles R13, annonces, ressources, exclusions,
      // EDT suggérés et étudiants — tous lus depuis la base (filtrés par profil).
      const role = getCurrentUser()?.role;
      const load = async (call, apply) => {
        try {
          const data = await call();
          if (active && Array.isArray(data)) apply(data);
        } catch {
          /* hors ligne ou profil non autorisé : on conserve les données locales */
        }
      };
      await Promise.all([
        load(api.rooms.list, (data) => data.length > 0 && setRooms(data)),
        load(api.announcements.list, setAnnouncements),
        load(api.resources.list, setResources),
        load(api.exclusions.list, setExclusions),
        role && role !== "A1" ? load(api.suggestedEdts.list, setSuggestedEdts) : null,
        ["N1", "N2", "N3"].includes(role)
          ? load(api.users.list, (data) =>
              setServerStudents(data.filter((item) => item.role === "A1").map(({ id, name, matricule, group, promo, department }) => ({ id, name, matricule, group, promo, department }))),
            )
          : null,
      ]);
      // AE-04 : absences d'enseignants (séances annulées) — l'étudiant voit celles de son groupe.
      try {
        const cancelled = await api.teacherAbsences.list();
        if (active && Array.isArray(cancelled)) setTeacherAbsences(cancelled);
      } catch {
        /* hors ligne : on conserve les absences locales */
      }
      // P-00 : paramètres du département (seuil, CM, matières comptées, pondérations).
      try {
        const remoteSettings = await api.settings.get();
        if (active && remoteSettings?.absenceThreshold) {
          // Mise à jour seulement si quelque chose a changé (évite de réinitialiser les formulaires P-00).
          setDeptSettings((current) => (JSON.stringify(current) === JSON.stringify(remoteSettings) ? current : remoteSettings));
          setAbsenceThreshold(remoteSettings.absenceThreshold);
        }
      } catch {
        /* hors ligne : on conserve les paramètres locaux */
      }
    }

    refreshNotifications();
    // Temps réel (N-02) : interrogation toutes les 5 s, badge et liste à jour sans rechargement.
    const timer = window.setInterval(refreshNotifications, 5000);
    const onAuth = () => {
      if (!getToken()) {
        setWishes(INITIAL_WISHES);
        setAbsenceRecords(INITIAL_ABSENCE_RECORDS);
        setMakeupRequests(INITIAL_MAKEUP_REQUESTS);
        setSessions(INITIAL_SESSIONS);
        setAcademicLevels(INITIAL_ACADEMIC_LEVELS);
        setRooms(INITIAL_R13_ROOMS.map((room) => ({ ...room, departments: roomDepartmentsOf(room) })));
        setAnnouncements(INITIAL_ANNOUNCEMENTS);
        setResources(INITIAL_RESOURCES);
        setExclusions(INITIAL_EXCLUSIONS);
        setSuggestedEdts(INITIAL_SUGGESTED_EDTS);
        setServerStudents(null);
        setEdtLevelStatus(Object.fromEntries(INITIAL_ACADEMIC_LEVELS.map((lvl) => [lvl.id, "brouillon"])));
        setTeacherAbsences(INITIAL_TEACHER_ABSENCES);
        setExams(INITIAL_EXAMS);
        setLocalWeeklyReports([]);
        setModuleAssignments([]);
        setServerModuleYears(null);
      }
      if (!getToken()) setNotifications(INITIAL_NOTIFICATIONS);
      else refreshNotifications();
    };
    window.addEventListener("pui:auth", onAuth);

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("pui:auth", onAuth);
    };
  }, []);

  function pushNotification({
    targetRoles,
    targetMatricule,
    recipientMatricule,
    targetPromo,
    targetGroup,
    targetTeacher,
    targetTab,
    targetId,
    title,
    message,
  }) {
    const item = {
      id: nextId("notif"),
      targetRoles,
      targetMatricule: targetMatricule ?? null,
      recipientMatricule: recipientMatricule ?? null,
      targetPromo: targetPromo ?? null,
      targetGroup: targetGroup && targetGroup !== "Tous les groupes" ? targetGroup : null,
      targetTeacher: targetTeacher ?? null,
      targetTab: targetTab ?? null,
      targetId: targetId ?? null,
      createdAtIso: new Date().toISOString(),
      title,
      message,
      createdAt: nowTimestamp(),
      readBy: [],
    };
    setNotifications((current) => [item, ...current]);
  }

  /**
   * Messagerie hors ligne : le message et sa pièce jointe (URL Blob locale)
   * restent dans l'état partagé, visibles par le destinataire dans ce navigateur.
   */
  function sendLocalMessage({
    sender,
    recipientRole,
    recipientMatricule,
    recipientLabel,
    subject,
    body,
    parentId,
    file,
  }) {
    const now = new Date();
    const message = {
      id: nextId("msg"),
      senderMatricule: sender.matricule,
      senderName: sender.name,
      senderRole: sender.role,
      recipientRole,
      recipientMatricule: recipientMatricule ?? null,
      recipientLabel,
      subject,
      body,
      parentId: parentId ?? null,
      attachment: file
        ? {
            fileName: file.name,
            mimeType: file.type,
            size:
              file.size >= 1024 * 1024
                ? `${(file.size / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`
                : `${Math.max(1, Math.round(file.size / 1024))} Ko`,
            available: true,
            localUrl: URL.createObjectURL(file),
          }
        : null,
      createdAt: nowTimestamp(),
      createdAtIso: now.toISOString(),
    };
    setMessages((current) => [message, ...current]);
    pushNotification({
      targetRoles: [recipientRole],
      recipientMatricule: recipientMatricule ?? null,
      title: `Nouveau message — ${sender.name}`,
      message: `${subject}${file ? " (pièce jointe)" : ""}`,
    });
    return message;
  }

  function markNotificationsRead(role) {
    setNotifications((current) =>
      current.map((notif) =>
        notif.readBy.includes(role)
          ? notif
          : { ...notif, readBy: [...notif.readBy, role] },
      ),
    );
    sync(() => api.notifications.readAll());
  }

  function toggleRoomStatus(roomCode) {
    setRooms((current) =>
      current.map((room) => {
        if (room.code !== roomCode) return room;
        const nextStatus =
          room.status === "maintenance" ? "available" : "maintenance";
        return {
          ...room,
          status: nextStatus,
          note:
            nextStatus === "maintenance"
              ? "Maintenance R13 activée"
              : undefined,
        };
      }),
    );
    const currentRoom = rooms.find((room) => room.code === roomCode);
    const nextStatus =
      currentRoom?.status === "maintenance" ? "available" : "maintenance";
    sync(() => api.rooms.toggle(roomCode, nextStatus));
  }

  function addGroupToLevel(levelId, groupName) {
    const clean = groupName.trim();
    if (!clean) return { ok: false, error: "Nom du groupe requis." };

    setAcademicLevels((current) =>
      current.map((lvl) =>
        lvl.id === levelId && !lvl.groups.includes(clean)
          ? { ...lvl, groups: [...lvl.groups, clean] }
          : lvl,
      ),
    );
    sync(() => api.levels.addGroup(levelId, clean));
    return { ok: true };
  }

  function addAcademicLevel(levelName, initialGroup) {
    const cleanLevel = levelName.trim();
    const cleanGroup = initialGroup.trim() || "Groupe 1";
    if (!cleanLevel) return { ok: false, error: "Nom du niveau requis." };
    if (academicLevels.some((lvl) => lvl.name.toLowerCase() === cleanLevel.toLowerCase())) {
      return { ok: false, error: "Ce niveau existe déjà." };
    }
    const newLevelId = nextId("lvl");
    setAcademicLevels((current) => [
      ...current,
      {
        id: newLevelId,
        name: cleanLevel,
        groups: [cleanGroup],
        modules: ["Tronc commun"],
      },
    ]);
    sync(() =>
      api.levels.create({ name: cleanLevel, group: cleanGroup }).then((created) => {
        if (!created?.id) return created;
        setAcademicLevels((current) =>
          current.map((lvl) =>
            lvl.id === newLevelId ? { ...lvl, id: created.id } : lvl,
          ),
        );
        return created;
      }),
    );
    return { ok: true };
  }

  // Contrôles bloquants RG-04 à RG-07 + R13 : mêmes règles que le serveur (analytics.js).
  function validateSessionDraft(candidate, existingList = sessions) {
    return sessionConflict({ promo: "Licence 3", ...candidate }, existingList, rooms, { headcountOf: localHeadcount });
  }

  function validateLevelSessions(levelName, drafts) {
    const otherSessions = sessions.filter((item) => item.promo !== levelName);
    const allCandidates = [...otherSessions, ...drafts];
    for (const candidate of drafts) {
      const check = sessionConflict({ promo: levelName, ...candidate }, allCandidates, rooms, { headcountOf: localHeadcount });
      if (!check.ok) return { ...check, error: `${candidate.module} — ${check.error}` };
    }
    return { ok: true };
  }

  /** E-05 : rapport des conflits bloquants d'un niveau (semaine type). */
  function levelConflictReport(levelName) {
    return sessions
      .filter((item) => item.promo === levelName && !item.date && item.status !== "rattrapage")
      .map((item) => ({ session: item, check: sessionConflict(item, sessions, rooms, { headcountOf: localHeadcount }) }))
      .filter(({ check }) => !check.ok)
      .map(({ session, check }) => ({ sessionId: session.id, module: session.module, group: session.group, rule: check.rule, error: check.error }));
  }

  function saveLevelSessions(levelId, levelName, drafts) {
    const level = academicLevels.find((item) => item.id === levelId);
    if (!level) {
      return { ok: false, error: "Niveau introuvable." };
    }
    if ((edtLevelStatus[levelId] ?? "brouillon") === "publie") {
      return {
        ok: false,
        error:
          "EDT publié et verrouillé (E-06). Toute modification doit passer par une demande de rattrapage.",
      };
    }

    const normalized = drafts.map((item) => ({
      ...item,
      promo: levelName,
      status: "brouillon",
    }));
    const check = validateLevelSessions(levelName, normalized);
    if (!check.ok) return check;

    setSessions((current) => [
      ...current.filter((item) => item.promo !== levelName),
      ...normalized,
    ]);
    sync(() =>
      api.sessions.saveLevel({
        levelId,
        levelName,
        sessions: normalized,
      }),
    );
    return { ok: true };
  }

  function publishLevelEdt(levelId, levelName) {
    if ((edtLevelStatus[levelId] ?? "brouillon") === "publie") {
      return { ok: false, error: "Cet EDT est déjà publié et verrouillé." };
    }
    // E-05 : publication impossible tant qu'un conflit bloquant subsiste.
    const conflicts = levelConflictReport(levelName);
    if (conflicts.length > 0) {
      return {
        ok: false,
        conflicts,
        error: `Publication impossible (E-05) : ${conflicts.length} conflit(s) bloquant(s) — ${conflicts[0].error}`,
      };
    }

    const ts = nowTimestamp();
    setEdtLevelStatus((current) => ({ ...current, [levelId]: "publie" }));
    setEdtStatus("publie");
    setSessions((current) =>
      current.map((item) =>
        item.promo === levelName && !item.date && item.status !== "rattrapage" ? { ...item, status: "publiee" } : item,
      ),
    );
    setW1Timeline((current) =>
      current.map((step) => ({ ...step, status: "done", timestamp: ts })),
    );

    pushNotification({
      targetRoles: ["A1", "A2"],
      title: `Emploi du temps publié — ${levelName}`,
      message: `L'emploi du temps du niveau ${levelName} a été validé, verrouillé et publié par le département (N1).`,
    });
    sync(() => api.sessions.publish({ levelId, levelName }));

    return { ok: true };
  }

  function createSession(input) {
    // Verrou par niveau : publier la L3 ne verrouille pas les autres niveaux.
    const levelOfInput = academicLevels.find((item) => item.name === (input.promo ?? "Licence 3"));
    if (levelOfInput ? (edtLevelStatus[levelOfInput.id] ?? "brouillon") === "publie" : edtStatus === "publie") {
      return {
        ok: false,
        error:
          "EDT verrouillé après publication (E-06). Toute modification doit passer par une demande de rattrapage.",
      };
    }

    const check = validateSessionDraft(input);
    if (!check.ok) return check;

    const newSession = {
      id: nextId("ses"),
      ...input,
      status: "brouillon",
    };

    setSessions((current) => [...current, newSession]);
    setW1Timeline((current) =>
      current.map((step) =>
        step.id === "w1-1"
          ? { ...step, timestamp: nowTimestamp(), status: "done" }
          : step.id === "w1-2"
            ? { ...step, timestamp: nowTimestamp(), status: "current" }
            : step,
      ),
    );
    sync(() => api.sessions.create(newSession));
    return { ok: true, session: newSession };
  }

  function publishEdt() {
    if (edtStatus === "publie") return;

    const ts = nowTimestamp();
    setEdtStatus("publie");
    setSessions((current) =>
      current.map((item) =>
        item.status === "brouillon" ? { ...item, status: "publiee" } : item,
      ),
    );
    setW1Timeline([
      {
        id: "w1-1",
        label: "Brouillon",
        step: "Saisie des séances par le département (N1)",
        status: "done",
        timestamp: ts,
      },
      {
        id: "w1-2",
        label: "Validé",
        step: "Vérification automatique conflits & disponibilité R13",
        status: "done",
        timestamp: ts,
      },
      {
        id: "w1-3",
        label: "Publié",
        step: "Publication officielle et verrouillage de l'EDT",
        status: "done",
        timestamp: ts,
      },
    ]);

    pushNotification({
      targetRoles: ["A1", "A2"],
      title: "Emploi du temps publié",
      message:
        "L'emploi du temps officiel du semestre 1 a été validé et verrouillé par le département (N1).",
    });
  }

  /**
   * Demande un QR signé au serveur. Si l'appel est déjà clôturé côté serveur
   * (409), la séance est marquée clôturée localement : le panneau affiche
   * « Appel clôturé » et cesse toute rotation.
   */
  function requestServerQr(sessionId) {
    sync(() =>
      api.attendance
        .issueQr(sessionId)
        .then((data) => {
          setQrSessions((current) => ({
            ...current,
            [sessionId]: {
              sessionId,
              token: data.token,
              expiresAt: data.expiresAt,
              openedAt: current[sessionId]?.openedAt ?? Date.now(),
              scanClosesAt: data.scanClosesAt ? Date.parse(data.scanClosesAt) : null,
            },
          }));
          return data;
        })
        .catch((error) => {
          if (error?.status !== 409) throw error;
          // RG-09 : fenêtre de scan écoulée — l'appel reste ouvert pour la correction manuelle.
          if (error?.payload?.code === "SCAN_WINDOW_CLOSED") {
            setQrSessions((current) => ({
              ...current,
              [sessionId]: { ...(current[sessionId] ?? { sessionId }), windowClosed: true, expiresAt: 0 },
            }));
            return null;
          }
          setClosedSessions((current) =>
            current[sessionId] !== undefined
              ? current
              : { ...current, [sessionId]: null },
          );
          return null;
        }),
    );
  }

  function createLocalQr(sessionId) {
    const created = {
      sessionId,
      token: createQrToken(),
      expiresAt: Date.now() + QR_TTL_MS,
      openedAt: qrSessions[sessionId]?.openedAt ?? Date.now(),
    };
    setQrSessions((current) => ({ ...current, [sessionId]: created }));
    return created;
  }

  function ensureQrSession(session) {
    const existing = qrSessions[session.id];
    if (existing && existing.expiresAt > Date.now()) return existing;
    const created = createLocalQr(session.id);
    if (closedSessions[session.id] === undefined) requestServerQr(session.id);
    return created;
  }

  function rotateQrSession(sessionId) {
    const updated = createLocalQr(sessionId);
    if (closedSessions[sessionId] === undefined) requestServerQr(sessionId);
    return updated;
  }

  function markStudentAttendance(sessionId, studentId, status) {
    if (closedSessions[sessionId] !== undefined) return;
    setLiveAttendance((current) => ({
      ...current,
      [sessionId]: {
        ...(current[sessionId] ?? {}),
        [studentId]: status,
      },
    }));
  }

  /**
   * Fusionne les statuts renvoyés par le backend (polling enseignant).
   * Seuls les statuts définitifs (présent / absent) écrasent l'état local.
   */
  function mergeRemoteAttendance(sessionId, statusesById) {
    setLiveAttendance((current) => {
      const previous = current[sessionId] ?? {};
      let changed = false;
      const next = { ...previous };
      Object.entries(statusesById).forEach(([studentId, status]) => {
        if (status !== "present" && status !== "absent") return;
        if (next[studentId] !== status) {
          next[studentId] = status;
          changed = true;
        }
      });
      return changed ? { ...current, [sessionId]: next } : current;
    });
  }

  function localRosterId(group, student) {
    const roster = GROUP_ROSTERS[group] ?? [];
    return (
      roster.find((item) => item.matricule === student.matricule)?.id ??
      student.id ??
      student.matricule
    );
  }

  async function scanQrAsStudent({ code, student }) {
    const raw = code.trim().toUpperCase();
    if (!raw) {
      return { ok: false, error: "Veuillez saisir ou scanner un code QR." };
    }

    // Mode connecté : le backend est la seule source de vérité (multi-appareils).
    if (isBackendConnected()) {
      try {
        const data = await api.attendance.scan(code.trim());
        const remoteSession = data?.session;
        if (remoteSession?.id) {
          markStudentAttendance(
            remoteSession.id,
            localRosterId(remoteSession.group, student),
            "present",
          );
        }
        return {
          ok: true,
          session: remoteSession,
          message:
            data?.message ??
            "Présence enregistrée par QR Code.",
        };
      } catch (error) {
        if (error?.status !== 0) {
          return {
            ok: false,
            status: error?.status,
            error: error?.message ?? "Scan refusé par le serveur.",
          };
        }
        // API injoignable : on bascule sur la vérification locale (démo).
      }
    }

    const parts = raw.includes("|") ? raw.split("|") : null;
    const token = parts ? parts[parts.length - 1] : raw.split("-").pop();
    const matchedQr = Object.values(qrSessions).find(
      (entry) =>
        entry.token === token ||
        `${entry.sessionId.toUpperCase()}-${entry.token}` === raw,
    );

    if (!matchedQr) {
      return {
        ok: false,
        error: "Code QR invalide ou expiré. Demandez le code actif à l'enseignant.",
      };
    }

    if (Date.now() > matchedQr.expiresAt) {
      return {
        ok: false,
        error: "Code QR expiré (validité 20 s dépassée). Scannez le nouveau code.",
      };
    }

    if (Date.now() > (matchedQr.openedAt ?? Date.now()) + SCAN_WINDOW_MS) {
      return {
        ok: false,
        error: "Scan refusé (RG-09) : la fenêtre de 15 min après l'ouverture de l'appel est dépassée.",
      };
    }

    const session = sessions.find((item) => item.id === matchedQr.sessionId);
    if (!session) {
      return { ok: false, error: "Séance introuvable." };
    }

    if (closedSessions[session.id] !== undefined) {
      return {
        ok: false,
        error: "L'appel pour cette séance est déjà clôturé.",
      };
    }

    if (session.group !== student.group) {
      return {
        ok: false,
        error: `Scan refusé (P-02) : cette séance est réservée au ${session.group} (vous appartenez au ${student.group}).`,
      };
    }

    const roster = GROUP_ROSTERS[session.group] ?? [];
    const rosterEntry = roster.find(
      (item) => item.matricule === student.matricule,
    );
    if (!rosterEntry) {
      return {
        ok: false,
        error: "Étudiant non inscrit dans la liste de ce groupe.",
      };
    }

    if (liveAttendance[session.id]?.[rosterEntry.id] === "present") {
      return {
        ok: false,
        error: `Second scan refusé (RG-10) : votre présence est déjà enregistrée pour ${session.module}.`,
      };
    }

    markStudentAttendance(session.id, rosterEntry.id, "present");
    return {
      ok: true,
      session,
      message: `Présence enregistrée par QR Code pour ${session.module} (${session.type} · ${session.group}).`,
    };
  }

  function triggerThresholdAlerts(recordsSnapshot, thresholdValue = absenceThreshold, closedModule = null, affected = null) {
    const counts = new Map();
    recordsSnapshot.forEach((record) => {
      if (record.status === "justifiee") return;
      if (closedModule && record.module !== closedModule) return;
      if (affected && !affected.has(record.studentMatricule)) return;
      const key = `${record.studentMatricule}::${record.module}`;
      counts.set(key, {
        count: (counts.get(key)?.count ?? 0) + 1,
        record,
      });
    });

    // RG-12 : la clôture ajoute une seule absence par étudiant et par matière,
    // donc « = seuil » et « = seuil + 1 » ne surviennent qu'une fois par dépassement.
    counts.forEach(({ count, record }) => {
      if (count === thresholdValue) {
        pushNotification({
          targetRoles: ["A1"],
          targetMatricule: record.studentMatricule,
          title: `Préavis : seuil d'absences atteint (${record.module})`,
          message: `Vous avez ${count} absences non justifiées en ${record.module}, soit le maximum autorisé (${thresholdValue}). Une absence de plus déclenchera une alerte au chef de département.`,
        });
      } else if (count === thresholdValue + 1) {
        pushNotification({
          targetRoles: ["A1", "N1"],
          targetMatricule: record.studentMatricule,
          title: `Seuil d'absences dépassé (${record.module})`,
          message: `${record.studentName} a ${count} absences non justifiées en ${record.module} (seuil : ${thresholdValue}).`,
        });
      }
    });
  }

  function finalizeSessionAttendance(session, rosterOverride) {
    if (closedSessions[session.id] !== undefined) return { absents: 0 };

    const roster =
      Array.isArray(rosterOverride) && rosterOverride.length > 0
        ? rosterOverride
        : GROUP_ROSTERS[session.group] ?? [];
    const currentMap = liveAttendance[session.id] ?? {};
    const finalized = {};

    roster.forEach((student) => {
      finalized[student.id] =
        currentMap[student.id] === "present" ? "present" : "absent";
    });

    setLiveAttendance((current) => ({
      ...current,
      [session.id]: finalized,
    }));

    const absentStudents = roster.filter(
      (student) => finalized[student.id] === "absent",
    );

    const newRecords = absentStudents.map((student) => ({
      id: nextId("abs"),
      studentMatricule: student.matricule,
      studentName: student.name,
      group: session.group,
      promo: session.promo,
      module: session.module,
      sessionId: session.id,
      date: shortDate(),
      isoDate: localIsoDate(),
      slot: slotRangeLabel(session.slot),
      status: "non_justifiee",
      justificatif: null,
    }));

    if (newRecords.length > 0) {
      setAbsenceRecords((current) => {
        const updated = [...newRecords, ...current];
        if (!isBackendConnected()) {
          triggerThresholdAlerts(updated, absenceThreshold, session.module, new Set(newRecords.map((item) => item.studentMatricule)));
        }
        return updated;
      });
    }

    setClosedSessions((current) => ({
      ...current,
      [session.id]: absentStudents.length,
    }));

    const backendRecords = {};
    roster.forEach((student) => {
      backendRecords[student.matricule] = finalized[student.id];
    });
    sync(() =>
      api.attendance.close(session.id, backendRecords).then((data) => {
        if (Array.isArray(data?.absences)) {
          setAbsenceRecords((current) =>
            current.map((record) => {
              if (record.sessionId !== session.id) return record;
              const match = data.absences.find(
                (item) =>
                  item.sessionId === session.id &&
                  item.studentMatricule === record.studentMatricule &&
                  Boolean(record.isoDate) &&
                  item.isoDate === record.isoDate,
              );
              return match
                ? { ...record, id: match.id, date: match.date ?? record.date, isoDate: match.isoDate ?? record.isoDate }
                : record;
            }),
          );
        }
        return data;
      }),
    );

    return { absents: absentStudents.length };
  }

  function submitJustificatif({ absenceId, fileName, fileType, note, file }) {
    const ts = nowTimestamp();
    setAbsenceRecords((current) =>
      current.map((record) =>
        record.id === absenceId
          ? {
              ...record,
              status: "en_attente",
              justificatif: {
                fileName,
                fileType,
                submittedAt: ts,
                note: note.trim(),
                reviewedAt: null,
                reviewer: null,
                reviewReason: "",
              },
            }
          : record,
      ),
    );

    const target = absenceRecords.find((item) => item.id === absenceId);
    pushNotification({
      targetRoles: ["N1"],
      title: "Nouveau justificatif déposé",
      message: `${target?.studentName ?? "Un étudiant"} a déposé un justificatif pour ${target?.module ?? "une séance"} (${fileName}).`,
    });
    if (file) {
      sync(() => api.justificatifs.submit(absenceId, file, note));
    }
    return ts;
  }

  function reviewJustificatif({ absenceId, decision, reason, reviewer }) {
    const ts = nowTimestamp();
    const target = absenceRecords.find((item) => item.id === absenceId);

    setAbsenceRecords((current) =>
      current.map((record) =>
        record.id === absenceId
          ? {
              ...record,
              status: decision === "accept" ? "justifiee" : "refusee",
              justificatif: {
                ...(record.justificatif ?? {}),
                reviewedAt: ts,
                reviewer: reviewer ?? "Chef de département (N1)",
                reviewReason: reason.trim(),
              },
            }
          : record,
      ),
    );

    if (target) {
      pushNotification({
        targetRoles: ["A1"],
        targetMatricule: target.studentMatricule,
        title:
          decision === "accept"
            ? `Justificatif accepté (${target.module})`
            : `Justificatif refusé (${target.module})`,
        message:
          decision === "accept"
            ? `Votre absence du ${target.date} en ${target.module} est désormais justifiée. Taux recalculé.`
            : `Votre justificatif du ${target.date} en ${target.module} a été refusé : ${reason.trim()}`,
      });
    }
    sync(() => api.justificatifs.review(absenceId, decision, reason));
  }

  function proposeExclusion({
    studentMatricule,
    studentName,
    group,
    module,
    absenceCount,
    reason,
  }) {
    const ts = nowTimestamp();
    const modMeta = MODULES.find((item) => item.name === module);
    const absenceRate = modMeta
      ? Math.min(100, Math.round((absenceCount / modMeta.totalSessions) * 100))
      : 0;
    const item = {
      id: nextId("exc"),
      studentMatricule,
      studentName,
      group,
      module,
      absenceCount,
      absenceRate,
      reason: reason.trim(),
      status: "proposed_n2",
      proposedAt: ts,
      decidedAt: null,
      decisionNote: "",
      verificationCode: `PV-${createQrToken()}`,
      progresSynced: false,
    };

    setExclusions((current) => [item, ...current]);
    pushNotification({
      targetRoles: ["N2"],
      title: "Proposition d'exclusion (W3)",
      message: `N1 propose l'exclusion de ${studentName} en ${module} (${absenceCount} absences).`,
    });
    sync(() =>
      api.exclusions
        .propose({
          studentMatricule,
          studentName,
          group,
          module,
          absenceCount,
          reason,
          verificationCode: item.verificationCode,
        })
        .then((created) => {
          if (!created?.id) return created;
          setExclusions((current) =>
            current.map((entry) =>
              entry.id === item.id
                ? {
                    ...entry,
                    id: created.id,
                    proposedAt: created.proposedAt ?? entry.proposedAt,
                    verificationCode:
                      created.verificationCode ?? entry.verificationCode,
                  }
                : entry,
            ),
          );
          return created;
        }),
    );
    return item;
  }

  function decideExclusion({ exclusionId, decision, note }) {
    const ts = nowTimestamp();
    const target = exclusions.find((item) => item.id === exclusionId);

    setExclusions((current) =>
      current.map((item) =>
        item.id === exclusionId
          ? {
              ...item,
              status: decision === "confirm" ? "confirmed" : "rejected",
              decidedAt: ts,
              decisionNote: note.trim(),
              progresSynced: decision === "confirm",
            }
          : item,
      ),
    );

    if (target) {
      pushNotification({
        targetRoles: ["A1", "N1"],
        targetMatricule: target.studentMatricule,
        title:
          decision === "confirm"
            ? `Décision officielle : Exclusion (${target.module})`
            : `Proposition d'exclusion rejetée (${target.module})`,
        message:
          decision === "confirm"
            ? `Le Doyen (N2) a confirmé l'exclusion de ${target.studentName} en ${target.module}. Décision transmise à PROGRES.`
            : `Le Doyen (N2) a rejeté la proposition d'exclusion pour ${target.studentName} en ${target.module}.`,
      });
    }
    sync(() =>
      api.exclusions.decide(
        exclusionId,
        decision,
        note,
        target?.verificationCode,
      ),
    );
  }

  function publishAnnouncement({ category, message, promo, group, author }) {
    const announcement = {
      id: nextId("ann"),
      category,
      message,
      promo,
      group,
      author: author ?? "Dr. Amine Benali",
      createdAt: shortDate(),
    };

    setAnnouncements((current) => [announcement, ...current]);
    pushNotification({
      targetRoles: ["A1"],
      title: `Annonce : ${category}`,
      message: `${author ?? "Enseignant"} (${promo} · ${group}) : ${message}`,
    });
    sync(() =>
      api.announcements.publish({ category, message, promo, group }),
    );
    return announcement;
  }

  function publishResource({
    title,
    module,
    specialty,
    promo,
    group,
    type,
    size,
    fileName,
    author,
    file,
  }) {
    const createdAt = shortDate();
    const modMeta = MODULES.find((item) => item.name === module);
    const resource = {
      id: nextId("res"),
      title,
      module,
      specialty: specialty ?? modMeta?.specialty ?? "Informatique",
      promo,
      group,
      type,
      size,
      fileName,
      author: author ?? "Dr. Amine Benali",
      version: 1,
      createdAt,
      history: [{ version: 1, date: createdAt }],
    };

    setResources((current) => [resource, ...current]);
    sync(() =>
      api.resources
        .publish({
          title,
          module,
          specialty: specialty ?? modMeta?.specialty ?? "Informatique",
          promo,
          group,
          type,
          size,
          fileName,
          author: author ?? "Dr. Amine Benali",
          file,
        })
        .then((created) => {
          if (!created?.id) return created;
          setResources((current) =>
            current.map((entry) =>
              entry.id === resource.id
                ? { ...entry, id: created.id, backendFileName: created.fileName }
                : entry,
            ),
          );
          return created;
        }),
    );
    return resource;
  }

  function addResourceVersion(id) {
    setResources((current) =>
      current.map((resource) => {
        if (resource.id !== id) return resource;

        const version = resource.version + 1;
        const date = shortDate();

        return {
          ...resource,
          version,
          createdAt: date,
          history: [...resource.history, { version, date }],
        };
      }),
    );
    sync(() => api.resources.addVersion(id, null));
  }

  function getRoomAvailabilityForSlot(day, slot, existingList = sessions, date = null, excludeId = null) {
    const occupied = new Map();
    existingList.forEach((item) => {
      if (excludeId && String(item.id) === String(excludeId)) return;
      // Une séance datée (rattrapage) n'occupe la salle que le jour prévu.
      if (date && item.date && item.date !== date) return;
      if (item.day === day && item.slot === slot && item.room && !occupied.has(item.room)) {
        occupied.set(item.room, item);
      }
    });

    return rooms.map((room) => {
      const conflictSession = occupied.get(room.code) ?? null;
      const isAvailableAtSlot =
        room.status === "available" && conflictSession === null;
      const departments = roomDepartmentsOf(room);
      return {
        ...room,
        departments,
        shared: departments.length > 1,
        isAvailableAtSlot,
        conflictSession,
        liveStatus: room.status === "maintenance" ? "maintenance" : conflictSession ? "occupied" : "available",
        occupiedBy: conflictSession
          ? {
              module: conflictSession.module,
              promo: conflictSession.promo,
              group: conflictSession.group,
              teacher: conflictSession.teacher,
              type: conflictSession.type,
              department: academicLevels.find((lvl) => lvl.name === conflictSession.promo)?.department ?? "Département Informatique",
            }
          : null,
      };
    });
  }

  /**
   * État en direct des salles sur (jour, créneau) : en ligne, le serveur évalue
   * les séances de TOUTE la faculté (salles partagées entre départements) ;
   * hors ligne, calcul local sur l'EDT connu (brouillons du niveau inclus).
   */
  async function fetchRoomAvailability({ day, slot, excludeId = null, localSessions = sessions }) {
    const local = () =>
      getRoomAvailabilityForSlot(day, slot, localSessions, null, excludeId).map((room) => ({ ...room, status: room.liveStatus }));
    const result = await online(() => api.rooms.availability({ day, slot, exclude: excludeId }));
    if (!result.ok || !Array.isArray(result.data)) return local();
    // Les brouillons non encore enregistrés du niveau occupent aussi la salle.
    const drafts = getRoomAvailabilityForSlot(day, slot, localSessions, null, excludeId);
    return result.data.map((room) => {
      if (room.status !== "available") return room;
      const draft = drafts.find((item) => item.code === room.code && item.liveStatus === "occupied");
      return draft ? { ...room, status: "occupied", occupiedBy: draft.occupiedBy } : room;
    });
  }

  /**
   * Doyen / recteur : départements → promos → modules et enseignants manquants.
   * Hors ligne : même calcul (analytics.facultyCoverage) sur les données locales.
   */
  async function loadFacultyCoverage() {
    const result = await online(() => api.faculty.coverage());
    if (!result.offline) return result;
    const catalogue = [...MODULES, ...WISH_MODULES.filter((mod) => !MODULES.some((item) => item.name === mod.name))];
    return {
      ok: true,
      data: {
        ...facultyCoverage({
          departments: ["Département Informatique", "Département Mathématiques"],
          levels: academicLevels,
          modules: catalogue,
          assignments: moduleAssignments,
          sessions: sessions.filter((item) => item.status !== "rattrapage" && !item.date),
          heads: {
            "Département Informatique": { name: "Pr. Karim Mansouri", matricule: "DEPT-2026-01" },
            "Département Mathématiques": { name: "Pr. Leila Hamdi", matricule: "DEPT-2026-02" },
          },
        }),
        offline: true,
      },
    };
  }

  /** C-02 : le doyen (N2) ajoute une salle au parc. */
  async function createRoom(room) {
    const code = String(room.code ?? "").trim();
    if (code.length < 2) return { ok: false, error: "Code de salle requis (2 à 40 caractères)." };
    const result = await online(() => api.rooms.create({ ...room, code }));
    if (result.ok) {
      setRooms((current) => [...current.filter((item) => item.code !== result.data.code), result.data]);
      return result;
    }
    if (!result.offline) return result;
    if (rooms.some((item) => item.code.toLowerCase() === code.toLowerCase())) {
      return { ok: false, error: `La salle ${code} existe déjà.` };
    }
    const created = { ...room, code, capacity: Number(room.capacity), note: room.status === "maintenance" ? "Maintenance R13 activée" : "", shared: (room.departments ?? []).length > 1 };
    setRooms((current) => [...current, created]);
    return { ok: true, data: created };
  }

  /** C-02 / RG-05 : le doyen attribue une salle à un ou plusieurs départements. */
  async function setRoomDepartments(code, departments) {
    const result = await online(() => api.rooms.setDepartments(code, departments));
    if (!result.ok && !result.offline) return result;
    const data = result.ok ? result.data : { departments, shared: departments.length > 1 };
    setRooms((current) => current.map((item) => (item.code === code ? { ...item, ...data } : item)));
    return { ok: true, data };
  }

  function submitMakeupRequest({
    module,
    type,
    promo,
    group,
    teacher,
    room,
    date,
    slot,
    reason,
    absenceId = null,
    missedDate = null,
  }) {
    const day = dayOfIso(date);
    const request = {
      id: nextId("rat"),
      absenceId,
      missedDate,
      module,
      type,
      promo: promo ?? "Licence 3",
      group,
      teacher: teacher ?? "Dr. Amine Benali",
      room: room ?? null,
      assignedRoom: null,
      day,
      date,
      slot,
      slotLabel: slotRangeLabel(slot),
      reason,
      status: "pending",
      decisionNote: "",
      reviewedAt: null,
      createdAt: shortDate(),
    };

    setMakeupRequests((current) => [request, ...current]);
    pushNotification({
      targetRoles: ["N1"],
      title: "Nouvelle demande de rattrapage",
      message: `${request.teacher} demande un rattrapage (${module} · ${promo ?? "Licence 3"} ${group}) le ${dayLabel(request.day)} ${date} (${request.slotLabel}) — salle à attribuer.`,
    });
    sync(() =>
      api.makeups
        .submit({
          module,
          type,
          promo: request.promo,
          group,
          teacher: request.teacher,
          room: request.room ?? "À attribuer",
          absenceId: absenceId ?? undefined,
          day: request.day,
          date,
          slot,
          reason,
        })
        .then((created) => {
          if (!created?.id) return created;
          setMakeupRequests((current) =>
            current.map((entry) =>
              entry.id === request.id
                ? { ...entry, id: created.id, createdAt: created.createdAt ?? entry.createdAt }
                : entry,
            ),
          );
          return created;
        }),
    );
    return request;
  }

  function reviewMakeupRequest(requestId, decision, options = {}) {
    const req = makeupRequests.find((item) => item.id === requestId);
    if (!req) return { ok: false, error: "Demande introuvable." };

    const ts = nowTimestamp();
    const chosenRoom = options.assignedRoom ?? req.room;
    const note = (options.note ?? "").trim();

    if (decision === "approve") {
      if (!chosenRoom) {
        return {
          ok: false,
          error: "Veuillez sélectionner une salle disponible à attribuer.",
        };
      }

      const check = validateSessionDraft({
        day: req.day,
        slot: req.slot,
        module: req.module,
        type: req.type,
        promo: req.promo,
        group: req.group,
        teacher: req.teacher,
        room: chosenRoom,
        date: req.date,
      });
      if (!check.ok) return check;

      const makeupSession = {
        id: nextId("ses"),
        day: req.day,
        slot: req.slot,
        module: req.module,
        type: req.type,
        promo: req.promo,
        group: req.group,
        room: chosenRoom,
        teacher: req.teacher,
        status: "rattrapage",
        // Séance datée unique : affichée uniquement la semaine du rattrapage.
        date: req.date,
        makeupId: req.id,
      };
      setSessions((current) => [...current, makeupSession]);
      if (req.absenceId) {
        setTeacherAbsences((current) =>
          current.map((item) => (item.id === req.absenceId ? { ...item, makeUpStatus: "rattrapee" } : item)),
        );
      }
    }

    const nextStatus =
      decision === "approve"
        ? "approved"
        : decision === "no_room"
          ? "no_room"
          : "rejected";

    const finalNote =
      note ||
      (decision === "approve"
        ? `Salle ${chosenRoom} attribuée et rattrapage confirmé par N1.`
        : decision === "no_room"
          ? `Aucune salle disponible le ${dayLabel(req.day)} (${req.date}) sur le créneau ${req.slotLabel ?? req.slot}.`
          : "Demande refusée par le chef de département (N1).");

    setMakeupRequests((current) =>
      current.map((item) =>
        item.id === requestId
          ? {
              ...item,
              status: nextStatus,
              room: decision === "approve" ? chosenRoom : item.room,
              assignedRoom: decision === "approve" ? chosenRoom : null,
              decisionNote: finalNote,
              reviewedAt: ts,
            }
          : item,
      ),
    );

    if (decision === "approve") {
      pushNotification({
        targetRoles: ["A1", "A2"],
        title: `Rattrapage confirmé — ${chosenRoom}`,
        message: `Rattrapage ${req.module} (${req.promo} · ${req.group}) confirmé le ${dayLabel(req.day)} ${req.date} (${req.slotLabel}) en salle ${chosenRoom}.`,
      });
    } else if (decision === "no_room") {
      pushNotification({
        targetRoles: ["A2"],
        title: `Aucune salle disponible (${req.module})`,
        message: `Aucune salle R13 n'est libre le ${dayLabel(req.day)} (${req.date}) à ${req.slotLabel}. Veuillez proposer un autre créneau.`,
      });
    } else {
      pushNotification({
        targetRoles: ["A2"],
        title: `Rattrapage refusé (${req.module})`,
        message: finalNote,
      });
    }

    sync(() =>
      api.makeups.review(requestId, decision, {
        ...req,
        room: chosenRoom ?? req.room,
        note: finalNote,
      }),
    );

    return { ok: true };
  }

  function submitSuggestedEdt({ teacher, department, slots, note }) {
    const suggestion = {
      id: nextId("sedt"),
      teacher: teacher ?? "Dr. Amine Benali",
      department: department ?? "Département Informatique",
      slots: slots.map((item, index) => ({
        id: nextId(`slot-${index}`),
        promo: item.promo,
        group: item.group,
        module: item.module,
        type: item.type,
        day: item.day,
        slot: item.slot,
        slotLabel: slotRangeLabel(item.slot),
        preferredRoom: item.preferredRoom || "Automatique",
      })),
      note: (note ?? "").trim(),
      status: "sent",
      createdAt: nowTimestamp(),
      receivedAt: null,
      reviewedAt: null,
      n1Feedback: "",
    };

    setSuggestedEdts((current) => [suggestion, ...current]);
    pushNotification({
      targetRoles: ["N1"],
      title: `Nouvel EDT suggéré (${suggestion.teacher})`,
      message: `${suggestion.teacher} a envoyé un EDT suggéré (${suggestion.slots.length} séance${suggestion.slots.length > 1 ? "s" : ""}).`,
    });
    sync(() => api.suggestedEdts.create({ id: suggestion.id, slots: suggestion.slots, note: suggestion.note }));
    return suggestion;
  }

  function confirmSuggestedEdtReception(suggestionId) {
    const target = suggestedEdts.find((item) => item.id === suggestionId);
    if (!target || target.status !== "sent") return;
    const ts = nowTimestamp();

    setSuggestedEdts((current) =>
      current.map((item) =>
        item.id === suggestionId
          ? { ...item, status: "received", receivedAt: ts }
          : item,
      ),
    );
    sync(() => api.suggestedEdts.update(suggestionId, { status: "received" }));
    pushNotification({
      targetRoles: ["A2"],
      title: "Réception d'EDT suggéré confirmée",
      message:
        "Le chef de département (N1) a accusé réception de votre proposition d'emploi du temps et vérifie sa faisabilité.",
    });
  }

  function evaluateSuggestedEdt(suggestion, customRooms = {}) {
    const simulatedSessions = [...sessions];

    return suggestion.slots.map((slotItem) => {
      const availList = getRoomAvailabilityForSlot(
        slotItem.day,
        slotItem.slot,
        simulatedSessions,
      );
      const preferred =
        customRooms[slotItem.id] ??
        (slotItem.preferredRoom && slotItem.preferredRoom !== "Automatique"
          ? slotItem.preferredRoom
          : availList.find((r) => r.isAvailableAtSlot)?.code ?? "");

      if (!preferred) {
        return {
          slotId: slotItem.id,
          ok: false,
          assignedRoom: "",
          reason: `Aucune salle disponible le ${dayLabel(slotItem.day)} à ${slotItem.slotLabel}.`,
        };
      }

      const check = validateSessionDraft(
        {
          day: slotItem.day,
          slot: slotItem.slot,
          module: slotItem.module,
          type: slotItem.type,
          promo: slotItem.promo,
          group: slotItem.group,
          teacher: suggestion.teacher,
          room: preferred,
        },
        simulatedSessions,
      );

      if (!check.ok) {
        return {
          slotId: slotItem.id,
          ok: false,
          assignedRoom: preferred,
          reason: check.error,
        };
      }

      simulatedSessions.push({
        id: `sim-${slotItem.id}`,
        day: slotItem.day,
        slot: slotItem.slot,
        module: slotItem.module,
        type: slotItem.type,
        promo: slotItem.promo,
        group: slotItem.group,
        teacher: suggestion.teacher,
        room: preferred,
      });

      return {
        slotId: slotItem.id,
        ok: true,
        assignedRoom: preferred,
        reason: `Réalisable · Salle ${preferred} disponible.`,
      };
    });
  }

  function applySuggestedEdt(suggestionId, { decision, note, customRooms = {} }) {
    const target = suggestedEdts.find((item) => item.id === suggestionId);
    if (!target) return { ok: false, error: "Proposition introuvable." };
    const ts = nowTimestamp();

    if (decision === "apply") {
      if (edtStatus === "publie") {
        return {
          ok: false,
          error:
            "L'EDT global est déjà publié et verrouillé (E-06). Utilisez les rattrapages ou déclarez la proposition non applicable directement.",
        };
      }

      const evaluation = evaluateSuggestedEdt(target, customRooms);
      const failed = evaluation.find((item) => !item.ok);
      if (failed) {
        return { ok: false, error: failed.reason };
      }

      const createdSessions = target.slots.map((slotItem, idx) => ({
        id: nextId("ses"),
        day: slotItem.day,
        slot: slotItem.slot,
        module: slotItem.module,
        type: slotItem.type,
        promo: slotItem.promo,
        group: slotItem.group,
        room: evaluation[idx].assignedRoom,
        teacher: target.teacher,
        status: "brouillon",
      }));

      setSessions((current) => [...current, ...createdSessions]);
      createdSessions.forEach((ses) => {
        sync(() => api.sessions.create(ses));
      });

      const finalNote =
        (note ?? "").trim() ||
        `EDT suggéré validé et intégré (${createdSessions.length} séance(s) ajoutée(s)).`;

      setSuggestedEdts((current) =>
        current.map((item) =>
          item.id === suggestionId
            ? {
                ...item,
                status: "feasible",
                receivedAt: item.receivedAt ?? ts,
                reviewedAt: ts,
                n1Feedback: finalNote,
                slots: item.slots.map((slotItem, idx) => ({
                  ...slotItem,
                  assignedRoom: evaluation[idx].assignedRoom,
                })),
              }
            : item,
        ),
      );

      pushNotification({
        targetRoles: ["A2"],
        title: "EDT suggéré validé et intégré",
        message: `${finalNote} Consultez votre onglet Emploi du temps.`,
      });
      sync(() =>
        api.suggestedEdts.update(suggestionId, {
          status: "feasible",
          n1Feedback: finalNote,
          assignedRooms: evaluation.map((entry) => entry.assignedRoom ?? null),
        }),
      );

      return { ok: true };
    }

    const rejectNote =
      (note ?? "").trim() ||
      "Les créneaux proposés entrent en conflit avec l'EDT ou les salles disponibles.";
    setSuggestedEdts((current) =>
      current.map((item) =>
        item.id === suggestionId
          ? {
              ...item,
              status: "conflict",
              receivedAt: item.receivedAt ?? ts,
              reviewedAt: ts,
              n1Feedback: rejectNote,
            }
          : item,
      ),
    );
    pushNotification({
      targetRoles: ["A2"],
      title: "EDT suggéré non réalisable",
      message: rejectNote,
    });
    sync(() => api.suggestedEdts.update(suggestionId, { status: "conflict", n1Feedback: rejectNote }));
    return { ok: true };
  }

  /* ------------------------------------------------------------------------ */
  /*  Vœux enseignants & attribution des modules (M0 / V-02 – V-07)           */
  /*  En ligne : API /api/wishes ; hors ligne : mêmes règles en local.         */
  /* ------------------------------------------------------------------------ */

  async function refreshWishes() {
    if (!isBackendConnected()) return false;
    try {
      const [items, catalog] = await Promise.all([
        api.wishes.list(),
        api.wishes.modulesByYear(),
      ]);
      if (Array.isArray(items)) setWishes(items);
      if (Array.isArray(catalog?.years)) {
        setServerModuleYears(catalog.years);
        setModuleAssignments(
          catalog.years.flatMap((year) =>
            year.modules.map((module) => module.assignment).filter(Boolean),
          ),
        );
      }
      return true;
    } catch {
      return false; // API indisponible : données locales conservées
    }
  }

  /** Appel serveur si connecté ; repli local si l'API est injoignable. */
  async function runWishAction(remote, local) {
    if (isBackendConnected()) {
      try {
        const data = await remote();
        await refreshWishes();
        return { ok: true, data, remote: true };
      } catch (error) {
        if (error?.status !== 0) return { ok: false, error: error.message };
      }
    }
    return local();
  }

  const modulesByYear =
    serverModuleYears ?? buildModulesByYear(WISH_MODULES, wishes, moduleAssignments);

  function teacherHasValidWish(matricule) {
    return hasValidWish(wishes, matricule);
  }

  function upsertLocalAssignment(list, module, data) {
    const record = {
      id: nextId("asg"),
      moduleId: module.moduleId ?? null,
      moduleName: module.moduleName,
      year: module.year,
      type: module.type ?? "CM",
      assignedAt: new Date().toISOString(),
      ...data,
    };
    const rest = list.filter((item) => item.moduleName !== module.moduleName);
    return [record, ...rest];
  }

  function resolveWishModules(raw) {
    const resolved = [];
    for (const item of raw ?? []) {
      const module = WISH_MODULES.find(
        (entry) => entry.id === item?.moduleId || entry.name === item?.moduleName,
      );
      if (!module) return null;
      resolved.push({
        moduleId: module.id,
        moduleName: module.name,
        year: moduleYear(module),
        type: item?.type ?? module.types[0],
      });
    }
    return resolved;
  }

  function submitWish(user, payload) {
    return runWishAction(
      () => api.wishes.submit(payload),
      () => {
        const check = validateWishPayload(payload, WISH_MODULES);
        if (!check.ok) return { ok: false, error: check.error };
        const now = new Date().toISOString();
        const existing = wishes.find((item) => item.teacherMatricule === user?.matricule);
        const wish = {
          ...(existing ?? { id: nextId("wish"), createdAt: now }),
          ...check.value,
          teacherMatricule: user?.matricule ?? "ENS-2026-01",
          teacherName: user?.name ?? "Dr. Amine Benali",
          department: user?.department ?? "Département Informatique",
          status: "pending",
          approvedModules: [],
          assignedModules: [],
          decisionNote: "",
          decidedBy: null,
          decidedAt: null,
          updatedAt: now,
        };
        setWishes((current) => [wish, ...current.filter((item) => item.id !== wish.id)]);
        pushNotification({
          targetRoles: ["N1"],
          title: "Nouvelle proposition de modules (vœux)",
          message: `${wish.teacherName} propose ${wish.choices.length} modules (${wish.choices.map((item) => item.moduleName).join(", ")}).`,
        });
        return { ok: true, data: wish };
      },
    );
  }

  function decideWish(wishId, decision, { reason = "", assignedModules = [] } = {}, reviewer) {
    return runWishAction(
      () => api.wishes.decide(wishId, { decision, reason, assignedModules }),
      () => {
        const wish = wishes.find((item) => item.id === wishId);
        if (!wish) return { ok: false, error: "Proposition introuvable." };
        const note = String(reason).trim();
        let patch;
        if (decision === "approve") {
          patch = {
            status: "approved",
            approvedModules: wish.choices.map(({ moduleId, moduleName, year, type }) => ({ moduleId, moduleName, year, type })),
            assignedModules: [],
          };
        } else if (decision === "reassign") {
          const resolved = resolveWishModules(assignedModules);
          if (!resolved || resolved.length === 0) {
            return { ok: false, error: "Sélectionnez au moins un module à attribuer." };
          }
          if (note.length < 4) {
            return { ok: false, error: "Un motif d'au moins 4 caractères est obligatoire pour attribuer un autre module." };
          }
          patch = { status: "reassigned", assignedModules: resolved, approvedModules: [] };
          setModuleAssignments((current) =>
            resolved.reduce(
              (acc, module) =>
                upsertLocalAssignment(acc, module, {
                  teacherMatricule: wish.teacherMatricule,
                  teacherName: wish.teacherName,
                  assignedBy: "manual",
                  sourceRank: null,
                  matchedSlots: [],
                  wishId: wish.id,
                }),
              current,
            ),
          );
        } else {
          if (note.length < 4) {
            return { ok: false, error: "Le motif de refus (au moins 4 caractères) est obligatoire." };
          }
          patch = { status: "rejected", approvedModules: [], assignedModules: [] };
        }
        const updated = {
          ...wish,
          ...patch,
          decisionNote: note,
          decidedBy: reviewer ?? "Chef de département (N1)",
          decidedAt: nowTimestamp(),
          updatedAt: new Date().toISOString(),
        };
        setWishes((current) => current.map((item) => (item.id === wishId ? updated : item)));
        pushNotification({
          targetRoles: ["A2"],
          recipientMatricule: wish.teacherMatricule,
          title:
            decision === "approve"
              ? "Proposition de modules approuvée"
              : decision === "reassign"
                ? "Module réaffecté par le chef de département"
                : "Proposition de modules refusée",
          message:
            decision === "reassign"
              ? `Nouveau module attribué : ${updated.assignedModules.map((item) => item.moduleName).join(", ")}. Motif : ${note}`
              : decision === "approve"
                ? "Le chef de département a approuvé vos vœux de modules et de créneaux."
                : `Votre proposition a été refusée (motif : ${note}). Vous pouvez soumettre une nouvelle proposition.`,
        });
        return { ok: true, data: updated };
      },
    );
  }

  function autoAssignModules({ year, moduleName } = {}) {
    const payload = {};
    if (year) payload.year = year;
    if (moduleName) payload.moduleName = moduleName;
    return runWishAction(
      () => api.wishes.autoAssign(payload),
      () => {
        const busySlots = {};
        sessions.forEach((session) => {
          const teacher = WISH_TEACHERS.find((item) => item.name === session.teacher);
          if (!teacher) return;
          (busySlots[teacher.matricule] ??= new Set()).add(`${session.day}:${session.slot}`);
        });
        const proposals = computeAutoAssignments(
          WISH_MODULES,
          wishes,
          moduleAssignments,
          { year: normalizeYear(year), moduleName },
          { busySlots },
        );
        setModuleAssignments((current) =>
          proposals.reduce(
            (acc, proposal) =>
              upsertLocalAssignment(acc, proposal, {
                teacherMatricule: proposal.teacherMatricule,
                teacherName: proposal.teacherName,
                assignedBy: "auto",
                sourceRank: proposal.sourceRank,
                matchedSlots: proposal.matchedSlots,
                wishId: proposal.wishId,
              }),
            current,
          ),
        );
        proposals.forEach((proposal) =>
          pushNotification({
            targetRoles: ["A2"],
            recipientMatricule: proposal.teacherMatricule,
            title: "Modules attribués (sélection automatique)",
            message: `${proposal.moduleName} (${proposal.year} · ${proposal.type}, choix #${proposal.sourceRank}).`,
          }),
        );
        return { ok: true, data: { count: proposals.length, assigned: proposals } };
      },
    );
  }

  function assignModule({ moduleName, teacherMatricule, type }) {
    return runWishAction(
      () => api.wishes.assign({ moduleName, teacherMatricule, type }),
      () => {
        const [module] = resolveWishModules([{ moduleName, type }]) ?? [];
        const teacher = WISH_TEACHERS.find((item) => item.matricule === teacherMatricule);
        if (!module) return { ok: false, error: WISH_MESSAGES.unknownModule };
        if (!teacher) return { ok: false, error: "Enseignant introuvable." };
        const wish = wishes.find((item) => item.teacherMatricule === teacherMatricule);
        const choiceItem = wish?.choices?.find((item) => item.moduleName === moduleName);
        setModuleAssignments((current) =>
          upsertLocalAssignment(
            current,
            { ...module, type: type ?? choiceItem?.type ?? module.type },
            {
              teacherMatricule,
              teacherName: teacher.name,
              assignedBy: "manual",
              sourceRank: choiceItem?.rank ?? null,
              matchedSlots: [],
              wishId: wish?.id ?? null,
            },
          ),
        );
        pushNotification({
          targetRoles: ["A2"],
          recipientMatricule: teacherMatricule,
          title: "Module attribué par le chef de département",
          message: `${moduleName} (${module.year}) vous a été attribué.`,
        });
        return { ok: true };
      },
    );
  }

  /* ------------------------------------------------------------------------ */
  /*  Rapports hebdomadaires, statistiques, absences enseignants et EMD       */
  /*  En ligne : API ; hors ligne : mêmes calculs (analytics.js) en local.    */
  /* ------------------------------------------------------------------------ */

  const localTeachers = WISH_TEACHERS;

  async function online(remote) {
    if (!isBackendConnected()) return { offline: true };
    try {
      return { ok: true, data: await remote() };
    } catch (error) {
      if (error?.status === 0) return { offline: true };
      return { ok: false, error: error.message };
    }
  }

  /* Rapports hebdomadaires hors ligne : même circuit que le serveur
     (enseignant A2 → chef de département N1 → doyen N2). */
  const OFFLINE_DEPARTMENT = "Département Informatique";

  function localTotals(rows) {
    const sum = (key, sub) => Math.round(rows.reduce((total, row) => total + (row[key]?.[sub] ?? 0), 0) * 10) / 10;
    return {
      teachers: rows.length,
      CM: sum("taught", "CM"),
      TD: sum("taught", "TD"),
      TP: sum("taught", "TP"),
      sessions: sum("taught", "sessions"),
      rawHours: sum("taught", "rawHours"),
      weightedHours: sum("taught", "weightedHours"),
      absences: sum("absences", "count"),
      absenceHours: sum("absences", "hours"),
      toMakeUp: rows.reduce((total, row) => total + (row.toMakeUp?.length ?? 0), 0),
    };
  }

  function localWeeklyReport(week, user) {
    const report = weeklyTeacherReport({
      week,
      sessions,
      teachers: localTeachers,
      teacherAbsences,
      makeups: makeupRequests.map((item) => ({ ...item, status: item.status })),
    });
    const start = report.week;
    const submissions = localWeeklyReports.filter((item) => item.kind === "teacher_submission" && item.week === start);
    const forward = localWeeklyReports.find((item) => item.kind === "dean_forward" && item.week === start) ?? null;
    const current = weekStart(new Date());
    const weeks = [...new Set([current, start, ...localWeeklyReports.map((item) => item.week)])]
      .sort((a, b) => b.localeCompare(a))
      .map((item) => ({
        week: item,
        label: weekLabel(item),
        forwarded: localWeeklyReports.some((r) => r.kind === "dean_forward" && r.week === item),
        received: localWeeklyReports.filter((r) => r.kind === "teacher_submission" && r.week === item).length,
        submitted: localWeeklyReports.some((r) => r.kind === "teacher_submission" && r.week === item && r.teacherName === user?.name),
      }));
    const info = (item) => ({ status: item.status, submittedAt: item.submittedAt, note: item.note });

    if (user?.role === "A2") {
      const own = submissions.filter((item) => item.teacherName === user.name);
      return {
        ...report,
        teachers: report.teachers.filter((row) => row.teacherName === user.name),
        submitted: own.length > 0,
        submittedAt: own[0]?.submittedAt ?? null,
        submissions: own.map((item) => ({ department: item.department, ...info(item) })),
        departments: [OFFLINE_DEPARTMENT],
        weeks,
        offline: true,
      };
    }
    if (user?.role === "N1") {
      const rows = report.teachers.map((row) => {
        const submission = submissions.find((item) => item.teacherName === row.teacherName);
        return submission ? { ...submission.row, submission: info(submission) } : { ...row, submission: null };
      });
      return {
        ...report,
        department: user.department ?? OFFLINE_DEPARTMENT,
        teachers: rows,
        totals: localTotals(rows),
        received: submissions.length,
        pending: rows.filter((row) => !row.submission).length,
        forwardedToDean: Boolean(forward),
        forwardedAt: forward?.forwardedAt ?? null,
        forwardedBy: forward?.forwardedBy ?? null,
        forwardNote: forward?.note ?? "",
        weeks,
        offline: true,
      };
    }
    // N2 / N3 : rapports transmis par les chefs de département uniquement.
    const departmentReports = [OFFLINE_DEPARTMENT, "Département Mathématiques"].map((department) => {
      const item = forward && department === OFFLINE_DEPARTMENT ? forward : null;
      return {
        department,
        head: department === OFFLINE_DEPARTMENT ? "Pr. Karim Mansouri" : "Pr. Leila Hamdi",
        forwarded: Boolean(item),
        forwardedAt: item?.forwardedAt ?? null,
        forwardedBy: item?.forwardedBy ?? null,
        note: item?.note ?? "",
        teachers: item?.teachers ?? [],
        totals: item?.totals ?? localTotals([]),
        submissions: item?.submissions ?? [],
      };
    });
    const teachers = departmentReports.flatMap((dep) => dep.teachers.map((row) => ({ ...row, department: dep.department })));
    return { ...report, teachers, totals: localTotals(teachers), departmentReports, forwardedToDean: Boolean(forward), weeks, offline: true };
  }

  async function loadWeeklyReport(week, user) {
    const result = await online(() => api.reports.weekly(week));
    if (result.offline) return { ok: true, data: localWeeklyReport(week ?? new Date(), user) };
    return result;
  }

  /** A2 → N1 : l'enseignant envoie son rapport de la semaine au chef de département. */
  async function submitTeacherWeeklyReport({ week, department, note }, user) {
    const result = await online(() => api.reports.submit({ week, department, note }));
    if (!result.offline) return result;
    const start = weekStart(week ?? new Date());
    const report = localWeeklyReport(start, user);
    const row = report.teachers[0];
    if (!row) return { ok: false, error: "Aucune séance ni absence cette semaine : rien à envoyer." };
    const record = {
      kind: "teacher_submission",
      week: start,
      label: report.label,
      department: OFFLINE_DEPARTMENT,
      teacherMatricule: user?.matricule ?? row.teacherMatricule,
      teacherName: user?.name ?? row.teacherName,
      row,
      note: (note ?? "").trim(),
      status: "submitted_to_n1",
      submittedAt: nowTimestamp(),
    };
    setLocalWeeklyReports((current) => [
      record,
      ...current.filter((item) => !(item.kind === "teacher_submission" && item.week === start && item.teacherName === record.teacherName)),
    ]);
    pushNotification({
      targetRoles: ["N1"],
      targetTab: "pilotage",
      targetId: start,
      title: "Rapport hebdomadaire reçu",
      message: `${record.teacherName} a envoyé son rapport (${report.label}) : ${row.taught.sessions} séance(s) (${row.taught.CM} CM · ${row.taught.TD} TD · ${row.taught.TP} TP), ${row.absences.count} absence(s), ${row.toMakeUp.length} séance(s) à rattraper.`,
    });
    return { ok: true, data: { week: start, submissions: [record], offline: true } };
  }

  /** N1 → N2 : le chef transmet au doyen les rapports reçus de ses enseignants. */
  async function forwardWeeklyReportToDean({ week, note }, user) {
    const result = await online(() => api.reports.forward({ week, note }));
    if (!result.offline) return result;
    const start = weekStart(week ?? new Date());
    const received = localWeeklyReports.filter((item) => item.kind === "teacher_submission" && item.week === start);
    if (received.length === 0) {
      return { ok: false, error: "Aucun rapport d'enseignant reçu pour cette semaine : rien à transmettre au doyen." };
    }
    const teachers = received.map((item) => item.row);
    const record = {
      kind: "dean_forward",
      week: start,
      label: weekLabel(start),
      department: user?.department ?? OFFLINE_DEPARTMENT,
      teachers,
      totals: localTotals(teachers),
      submissions: received.map((item) => ({ teacherName: item.teacherName, submittedAt: item.submittedAt, note: item.note })),
      forwardedBy: user?.name ?? "Chef de département",
      forwardedAt: nowTimestamp(),
      note: (note ?? "").trim(),
      status: "forwarded_to_n2",
    };
    setLocalWeeklyReports((current) => [
      record,
      ...current
        .filter((item) => !(item.kind === "dean_forward" && item.week === start))
        .map((item) => (item.kind === "teacher_submission" && item.week === start ? { ...item, status: "forwarded_to_n2" } : item)),
    ]);
    pushNotification({
      targetRoles: ["N2"],
      targetTab: "pilotage",
      targetId: start,
      title: `Rapport hebdomadaire transmis — ${record.department}`,
      message: `${record.forwardedBy} a transmis le rapport ${record.label} : ${record.totals.teachers} enseignant(s), ${record.totals.sessions} séance(s), ${record.totals.absences} absence(s), ${record.totals.toMakeUp} à rattraper.`,
    });
    return { ok: true, data: { ...record, offline: true } };
  }

  function localStats(user) {
    const weeks = elapsedWeeks("2026-09-20");
    const result = {
      scope:
        user?.role === "N1"
          ? { level: "department", label: user?.department ?? "Département Informatique" }
          : { level: user?.role === "N2" ? "faculty" : "university", label: user?.role === "N2" ? "Faculté des Sciences" : "Université" },
      weeks,
      offline: true,
      absence: absenceStats({
        absences: absenceRecords,
        modules: MODULES,
        students: ALL_STUDENTS,
        sessions,
        threshold: absenceThreshold,
        teacherAbsences,
        weeks,
      }),
      hours: hoursDistribution(sessions, MODULES),
      rooms: roomOccupancy(rooms, sessions),
    };
    if (user?.role !== "N1") {
      result.departments = [
        {
          name: "Département Informatique",
          code: "DEP-INFO",
          teachers: localTeachers.length,
          absenceRate: result.absence.global.rate,
          teacherAbsenceRate: result.absence.teachers.rate,
          rawHours: result.hours.totals.rawHours,
          weightedHours: result.hours.totals.weightedHours,
          cmPct: result.hours.totals.CM.pct,
          tdPct: result.hours.totals.TD.pct,
          tpPct: result.hours.totals.TP.pct,
        },
        { name: "Département Mathématiques", code: "DEP-MATH", teachers: 0, absenceRate: 0, teacherAbsenceRate: 0, rawHours: 0, weightedHours: 0, cmPct: 0, tdPct: 0, tpPct: 0 },
      ];
    }
    return result;
  }

  async function loadStats(user) {
    const result = await online(() => api.stats.overview());
    if (result.offline) return { ok: true, data: localStats(user) };
    return result;
  }

  function localTeacherLoad(teacherName) {
    return teacherLoad({ sessions, teachers: localTeachers, teacherAbsences, makeups: makeupRequests, teacher: teacherName ?? null });
  }

  async function refreshTeacherAbsences() {
    const result = await online(() => api.teacherAbsences.list());
    if (result.ok && Array.isArray(result.data)) setTeacherAbsences(result.data);
    return result;
  }

  async function declareTeacherAbsence(user, { sessionId, date, reason }) {
    const result = await online(() => api.teacherAbsences.declare({ sessionId, date, reason }));
    if (result.ok) {
      await refreshTeacherAbsences();
      return result;
    }
    if (!result.offline) return result;
    const session = sessions.find((item) => item.id === sessionId);
    if (!session) return { ok: false, error: "Séance introuvable." };
    if (String(reason).trim().length < 4) return { ok: false, error: "Motif d'absence obligatoire (au moins 4 caractères)." };
    if (teacherAbsences.some((item) => item.sessionId === sessionId && item.date === date)) {
      return { ok: false, error: "Une absence est déjà enregistrée pour cette séance à cette date." };
    }
    const record = {
      id: nextId("tabs"),
      sessionId,
      teacherName: session.teacher,
      teacherMatricule: user?.matricule ?? null,
      module: session.module,
      type: session.type,
      promo: session.promo,
      group: session.group,
      room: session.room,
      day: session.day,
      slot: session.slot,
      date,
      source: "declared",
      status: "confirmee",
      reason: String(reason).trim(),
      makeUpStatus: "a_rattraper",
      regularization: null,
    };
    setTeacherAbsences((current) => [record, ...current]);
    pushNotification({
      targetRoles: ["N1"],
      targetTab: "pilotage",
      targetId: record.id,
      title: "Absence enseignant déclarée",
      message: `${session.teacher} sera absent(e) : ${session.module} (${session.group}) le ${dayLabel(session.day)} ${date} — ${record.reason}`,
    });
    pushNotification({
      targetRoles: ["A1"],
      targetPromo: session.promo,
      targetGroup: session.group,
      targetTab: "edt",
      title: `Séance annulée — ${session.module}`,
      message: `${session.module} (${session.type} · ${session.group}) du ${dayLabel(session.day)} ${date} n'aura pas lieu : séance à rattraper.`,
    });
    return { ok: true, data: record };
  }

  async function regularizeTeacherAbsence(id, note) {
    const result = await online(() => api.teacherAbsences.regularize(id, { note, present: true }));
    if (result.ok) {
      await refreshTeacherAbsences();
      return result;
    }
    if (!result.offline) return result;
    if (String(note).trim().length < 4) return { ok: false, error: "Expliquez la régularisation (au moins 4 caractères)." };
    setTeacherAbsences((current) =>
      current.map((item) => (item.id === id ? { ...item, regularization: { note, presentClaim: true } } : item)),
    );
    pushNotification({ targetRoles: ["N1"], targetTab: "pilotage", targetId: id, title: "Régularisation d'absence enseignant", message: note });
    return { ok: true };
  }

  async function decideTeacherAbsence(id, decision) {
    const result = await online(() => api.teacherAbsences.decide(id, decision));
    if (result.ok) {
      await refreshTeacherAbsences();
      return result;
    }
    if (!result.offline) return result;
    const status = decision === "confirm" ? "confirmee" : "levee";
    setTeacherAbsences((current) =>
      current.map((item) =>
        item.id === id ? { ...item, status, makeUpStatus: status === "levee" ? "sans_objet" : item.makeUpStatus } : item,
      ),
    );
    return { ok: true };
  }

  async function detectTeacherAbsences() {
    const result = await online(() => api.teacherAbsences.detect());
    if (result.ok) {
      await refreshTeacherAbsences();
      return result;
    }
    if (!result.offline) return result;
    // Hors ligne : séances du jour démarrées depuis plus de 15 min sans appel.
    const now = new Date();
    const date = localIsoDate(now);
    const day = JS_DAY_IDS[now.getDay()];
    const minutes = now.getHours() * 60 + now.getMinutes();
    const created = sessions
      .filter((session) => session.day === day)
      .filter((session) => {
        const [h, m] = session.slot.split(":").map(Number);
        return minutes >= h * 60 + m + 15 && !qrSessions[session.id] && !closedSessions[session.id];
      })
      .filter((session) => !teacherAbsences.some((item) => item.sessionId === session.id && item.date === date))
      .map((session) => ({
        id: nextId("tabs"),
        sessionId: session.id,
        teacherName: session.teacher,
        module: session.module,
        type: session.type,
        promo: session.promo,
        group: session.group,
        room: session.room,
        day: session.day,
        slot: session.slot,
        date,
        source: "auto",
        status: "presumee",
        reason: "Appel non ouvert 15 min après le début de la séance.",
        makeUpStatus: "a_rattraper",
      }));
    if (created.length) setTeacherAbsences((current) => [...created, ...current]);
    return { ok: true, data: { created: created.length, items: created } };
  }

  async function refreshExams() {
    const result = await online(() => api.exams.list());
    if (result.ok && Array.isArray(result.data)) setExams(result.data);
    return result;
  }

  async function createExam(payload) {
    const result = await online(() => api.exams.create(payload));
    if (result.ok) {
      await refreshExams();
      return result;
    }
    if (!result.offline) return result;
    const clash = exams.find(
      (item) =>
        item.date === payload.date &&
        item.slot === payload.slot &&
        (item.room === payload.room ||
          (item.proctors ?? []).some((name) => payload.proctors.includes(name)) ||
          (item.promo === payload.promo &&
            (item.group === payload.group || item.group === "Tous les groupes" || payload.group === "Tous les groupes"))),
    );
    if (clash) return { ok: false, error: `Conflit (E-02) avec l'examen de ${clash.module} sur ce créneau.` };
    if (!payload.proctors?.length) return { ok: false, error: "Désignez au moins un enseignant surveillant." };
    const exam = { ...payload, id: nextId("emd"), kind: "EMD", status: "brouillon" };
    setExams((current) => [...current, exam]);
    return { ok: true, data: exam };
  }

  async function removeExam(id, reason) {
    const result = await online(() => api.exams.remove(id, reason));
    if (result.ok) {
      await refreshExams();
      return result;
    }
    if (!result.offline) return result;
    setExams((current) => current.filter((item) => item.id !== id));
    return { ok: true };
  }

  async function publishExams(promo) {
    const result = await online(() => api.exams.publish(promo));
    if (result.ok) {
      await refreshExams();
      return result;
    }
    if (!result.offline) return result;
    const drafts = exams.filter((item) => item.status === "brouillon");
    if (!drafts.length) return { ok: false, error: "Aucun examen en brouillon à publier." };
    setExams((current) => current.map((item) => ({ ...item, status: "publie" })));
    pushNotification({
      targetRoles: ["A1"],
      targetPromo: promo ?? "Licence 3",
      targetTab: "emd",
      title: `Planning des examens (EMD) publié — ${promo ?? "Licence 3"}`,
      message: `${drafts.length} examen(s) programmé(s). Consultez dates, salles et horaires dans votre espace.`,
    });
    return { ok: true, data: { published: drafts.length } };
  }

  async function updateDeptSettings(patch) {
    const result = await online(() => api.settings.update(patch));
    if (result.ok && result.data) {
      setDeptSettings(result.data);
      if (result.data.absenceThreshold) {
        setAbsenceThreshold(result.data.absenceThreshold);
      }
      try {
        const notifs = await api.notifications.list();
        if (Array.isArray(notifs)) setNotifications(notifs);
      } catch {
        /* ignore */
      }
      return result;
    }
    if (!result.offline) return result;
    const nextModules = patch.modules
      ? (deptSettings.modules ?? []).map((mod) =>
          Object.prototype.hasOwnProperty.call(patch.modules, mod.id)
            ? { ...mod, countsAbsences: Boolean(patch.modules[mod.id]) }
            : Object.prototype.hasOwnProperty.call(patch.modules, mod.name)
              ? { ...mod, countsAbsences: Boolean(patch.modules[mod.name]) }
              : mod,
        )
      : deptSettings.modules;
    const timeGrid = patch.timeGrid
      ? normalizeTimeGrid({ ...deptSettings.timeGrid, ...patch.timeGrid, lunchBreak: { ...(deptSettings.timeGrid?.lunchBreak ?? {}), ...(patch.timeGrid.lunchBreak ?? {}) } })
      : deptSettings.timeGrid;
    const next = {
      ...deptSettings,
      ...patch,
      modules: nextModules,
      timeGrid,
      activeSlots: generateTimeSlots(timeGrid),
    };
    setDeptSettings(next);
    if (next.absenceThreshold) setAbsenceThreshold(Number(next.absenceThreshold));
    return { ok: true, data: next };
  }

  function isCountedForThreshold(record) {
    const mod = (deptSettings.modules ?? []).find((item) => item.name === record.module);
    if (mod && mod.countsAbsences === false) return false;
    if (!deptSettings.countCmAbsences) {
      const type = record.type ?? sessions.find((s) => s.id === record.sessionId)?.type;
      if (type === "CM") return false;
    }
    return true;
  }

  function getStudentModuleStats(studentMatricule) {
    const catalog = deptSettings.modules?.length ? deptSettings.modules : MODULES;
    return catalog.map((mod) => {
      const modMeta = MODULES.find((m) => m.name === mod.name);
      const totalSessions = mod.totalSessions ?? modMeta?.totalSessions ?? 15;
      const modRecords = absenceRecords.filter(
        (record) =>
          record.studentMatricule === studentMatricule &&
          record.module === mod.name,
      );
      const unjustifiedRecords = modRecords.filter(
        (record) => record.status !== "justifiee",
      );
      const unjustified = unjustifiedRecords.length;
      const countedUnjustified = unjustifiedRecords.filter(isCountedForThreshold).length;
      const justified = modRecords.filter(
        (record) => record.status === "justifiee",
      ).length;
      const rate = Math.min(
        100,
        Math.round((unjustified / totalSessions) * 100),
      );
      const countsAbsences = mod.countsAbsences !== false;
      return {
        ...modMeta,
        ...mod,
        totalSessions,
        countsAbsences,
        unjustified,
        countedUnjustified,
        justified,
        rate,
        // RG-12 (même règle que le serveur) : préavis au seuil, alerte au-delà.
        atThreshold: countsAbsences && countedUnjustified === absenceThreshold,
        overThreshold: countsAbsences && countedUnjustified > absenceThreshold,
      };
    });
  }

  // Rattrapages datés : affichés uniquement la semaine de cours où ils ont lieu.
  const weekSessions = sessions.filter((item) => !item.date || weekStart(item.date) === TEACHING_WEEK_START);

  const flaggedStudents = (() => {
    const map = new Map();
    absenceRecords.forEach((record) => {
      if (record.status === "justifiee") return;
      if (!isCountedForThreshold(record)) return;
      const key = `${record.studentMatricule}::${record.module}`;
      const prev = map.get(key);
      map.set(key, {
        key,
        studentMatricule: record.studentMatricule,
        studentName: record.studentName,
        group: record.group,
        promo: record.promo,
        module: record.module,
        count: (prev?.count ?? 0) + 1,
      });
    });
    return [...map.values()]
      .filter((entry) => entry.count > absenceThreshold) // RG-12 : au-delà du seuil
      .sort((a, b) => b.count - a.count);
  })();

  // RG-02 : la grille du département pilote TIME_SLOTS pour toute l'application.
  const activeSlots = deptSettings.activeSlots?.length ? deptSettings.activeSlots : generateTimeSlots(deptSettings.timeGrid ?? DEFAULT_TIME_GRID);
  applyTimeGrid(activeSlots);

  const value = {
    activeSlots,
    timeGrid: deptSettings.timeGrid ?? normalizeTimeGrid(DEFAULT_TIME_GRID),
    fetchRoomAvailability,
    loadFacultyCoverage,
    createRoom,
    setRoomDepartments,
    sessions: weekSessions,
    rooms,
    academicLevels,
    edtStatus,
    edtLevelStatus,
    w1Timeline,
    absenceRecords,
    absenceThreshold,
    setAbsenceThreshold,
    deptSettings,
    updateDeptSettings,
    flaggedStudents,
    exclusions,
    announcements,
    resources,
    makeupRequests,
    suggestedEdts,
    notifications,
    qrSessions,
    liveAttendance,
    closedSessions,
    allStudents: serverStudents ?? ALL_STUDENTS,
    localGrades: LOCAL_GRADES,
    messages,
    sendLocalMessage,
    toggleRoomStatus,
    addGroupToLevel,
    addAcademicLevel,
    createSession,
    publishEdt,
    saveLevelSessions,
    publishLevelEdt,
    validateLevelSessions,
    validateSessionDraft,
    levelConflictReport,
    getRoomAvailabilityForSlot,
    ensureQrSession,
    rotateQrSession,
    markStudentAttendance,
    mergeRemoteAttendance,
    scanQrAsStudent,
    finalizeSessionAttendance,
    submitJustificatif,
    reviewJustificatif,
    proposeExclusion,
    decideExclusion,
    publishAnnouncement,
    publishResource,
    addResourceVersion,
    submitMakeupRequest,
    reviewMakeupRequest,
    submitSuggestedEdt,
    confirmSuggestedEdtReception,
    evaluateSuggestedEdt,
    applySuggestedEdt,
    markNotificationsRead,
    getStudentModuleStats,
    wishes,
    moduleAssignments,
    modulesByYear,
    wishModules: WISH_MODULES,
    wishTeachers: WISH_TEACHERS,
    refreshWishes,
    teacherHasValidWish,
    submitWish,
    decideWish,
    autoAssignModules,
    assignModule,
    teacherAbsences,
    exams,
    loadWeeklyReport,
    submitTeacherWeeklyReport,
    forwardWeeklyReportToDean,
    loadStats,
    localTeacherLoad,
    refreshTeacherAbsences,
    declareTeacherAbsence,
    regularizeTeacherAbsence,
    decideTeacherAbsence,
    detectTeacherAbsences,
    refreshExams,
    createExam,
    removeExam,
    publishExams,
  };

  return (
    <AppDataContext.Provider value={value}>
      {children}
    </AppDataContext.Provider>
  );
}

export function useAppData() {
  const context = useContext(AppDataContext);

  if (!context) {
    throw new Error("useAppData doit être utilisé dans AppDataProvider.");
  }

  return context;
}
