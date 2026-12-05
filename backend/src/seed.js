import bcrypt from "bcryptjs";
import { find, insert, list, remove, replaceCollection, update } from "./db.js";
import { submitTeacherReport } from "./weeklyFlow.js";
import { buildGrades, semesterOf } from "./progresGrades.js";
import { frDateToIso } from "./helpers.js";
import { ensureCdcKit, ensureStudentKit } from "./seedKit.js";
import { DEFAULT_ROOM_DEPARTMENTS, INFO } from "./rooms.js";

/* -------------------------------------------------------------------------- */
/*  Référentiel PUI — R2 (jeu de démonstration)                                */
/* -------------------------------------------------------------------------- */

const DEMO_PASSWORD = "demo1234";
// Semaine des rapports hebdomadaires de démonstration (29 nov. → 3 déc. 2026).
export const WEEKLY_DEMO_WEEK = "2026-11-29";

const MODULES = [
  {
    id: "mod-1",
    code: "INF 301",
    name: "Algorithmique",
    specialty: "Informatique",
    promo: "Licence 3",
    hours: 54,
    totalSessions: 18,
    types: ["CM", "TD", "TP"],
  },
  {
    id: "mod-2",
    code: "INF 302",
    name: "Bases de Données",
    specialty: "Informatique",
    promo: "Licence 3",
    hours: 45,
    totalSessions: 15,
    types: ["CM", "TD", "TP"],
  },
  {
    id: "mod-3",
    code: "INF 303",
    name: "Réseaux",
    specialty: "Informatique",
    promo: "Licence 3",
    hours: 45,
    totalSessions: 15,
    types: ["CM", "TD", "TP"],
  },
  {
    id: "mod-4",
    code: "INF 304",
    name: "Génie Logiciel",
    specialty: "Informatique",
    promo: "Licence 3",
    hours: 45,
    totalSessions: 15,
    types: ["CM", "TD", "TP"],
  },
  {
    id: "mod-5",
    code: "LNG 201",
    name: "Anglais technique",
    specialty: "Informatique",
    promo: "Licence 3",
    hours: 18,
    totalSessions: 12,
    types: ["TD"],
  },
  {
    id: "mod-6",
    code: "HUM 202",
    name: "Communication professionnelle",
    specialty: "Informatique",
    promo: "Licence 3",
    hours: 18,
    totalSessions: 12,
    types: ["TD"],
  },
];

/** Catalogue des autres années (L1, L2, M1, M2) — liste « Modules par année » (M0). */
const CATALOG_MODULES = [
  ["mod-7", "INF 101", "Algorithmique 1", "Licence 1", 54, 18, ["CM", "TD", "TP"]],
  ["mod-8", "MAT 101", "Analyse 1", "Licence 1", 54, 18, ["CM", "TD"]],
  ["mod-9", "INF 102", "Architecture des ordinateurs", "Licence 1", 45, 15, ["CM", "TD", "TP"]],
  ["mod-10", "INF 201", "Structures de données", "Licence 2", 54, 18, ["CM", "TD", "TP"]],
  ["mod-11", "INF 202", "Systèmes d'information", "Licence 2", 45, 15, ["CM", "TD"]],
  ["mod-12", "MAT 201", "Logique mathématique", "Licence 2", 36, 12, ["CM", "TD"]],
  ["mod-13", "INF 401", "Compilation avancée", "Master 1", 45, 15, ["CM", "TD", "TP"]],
  ["mod-14", "INF 402", "Systèmes distribués", "Master 1", 45, 15, ["CM", "TD", "TP"]],
  ["mod-15", "INF 403", "Sécurité informatique", "Master 1", 45, 15, ["CM", "TD", "TP"]],
  ["mod-16", "INF 501", "Cloud Computing", "Master 2", 45, 15, ["CM", "TP"]],
  ["mod-17", "INF 502", "Projet de fin d'études", "Master 2", 30, 10, ["TD"]],
].map(([id, code, name, promo, hours, totalSessions, types]) => ({
  id,
  code,
  name,
  specialty: "Informatique",
  promo,
  hours,
  totalSessions,
  types,
}));

/** Enseignants ajoutés pour la démonstration des vœux (M0). */
const WISH_TEACHERS = [
  ["ENS-2026-09", "Dr. Nadia Khelifi", "nadia.khelifi@univ.dz"],
  ["ENS-2026-10", "Pr. Rachid Meziane", "rachid.meziane@univ.dz"],
];

function buildWishTeachers(passwordHash) {
  return WISH_TEACHERS.map(([matricule, name, email]) => ({
    id: `usr-${matricule}`,
    matricule,
    passwordHash,
    role: "A2",
    profile: "Enseignant",
    name,
    level: "Département Informatique",
    promo: "Licence 3",
    group: "Tous les groupes",
    department: "Département Informatique",
    specialty: "Informatique",
    email,
  }));
}

/**
 * Vœux de démonstration : deux propositions en attente (Khelifi, Meziane)
 * et une approuvée (Cherif). Dr. Amine Benali (ENS-2026-01) n'a encore rien
 * soumis : il peut tester la saisie, et ses rattrapages restent bloqués.
 */
function buildSeedWishes() {
  const all = [...MODULES, ...CATALOG_MODULES];
  const choice = (name, type, rank) => {
    const module = all.find((item) => item.name === name);
    return { moduleId: module.id, moduleName: name, year: module.promo, type, rank };
  };
  const slot = (day, time) => ({ day, slot: time });
  const createdAt = "2026-12-01T09:00:00.000Z";
  return [
    {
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
    },
    {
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
      unavailableSlots: [],
      note: "",
      status: "pending",
    },
    {
      id: "wish-seed-cherif",
      teacherMatricule: "ENS-2026-02",
      teacherName: "Mme Salima Cherif",
      choices: [
        choice("Algorithmique", "TD", 1),
        choice("Analyse 1", "TD", 2),
        choice("Logique mathématique", "TD", 3),
      ],
      preferredSlots: [slot("dimanche", "09:30"), slot("mercredi", "14:30")],
      unavailableSlots: [],
      note: "",
      status: "approved",
      decidedBy: "Pr. Karim Mansouri",
      decidedAt: "02 déc. 2026 · 10:00",
    },
  ].map((wish) => ({
    department: "Département Informatique",
    approvedModules:
      wish.status === "approved"
        ? wish.choices.map(({ moduleId, moduleName, year, type }) => ({ moduleId, moduleName, year, type }))
        : [],
    assignedModules: [],
    decisionNote: "",
    decidedBy: null,
    decidedAt: null,
    createdAt,
    updatedAt: createdAt,
    ...wish,
  }));
}

const ROOMS = [
  { id: "room-1", code: "Amphi A", type: "Amphi", building: "Bloc A", capacity: 180, status: "available", note: "" },
  { id: "room-2", code: "Amphi B", type: "Amphi", building: "Bloc B", capacity: 160, status: "available", note: "" },
  { id: "room-3", code: "Salle A-05", type: "TD", building: "Bloc A", capacity: 40, status: "available", note: "" },
  { id: "room-4", code: "Salle A-12", type: "TD", building: "Bloc A", capacity: 40, status: "available", note: "" },
  { id: "room-5", code: "Salle B-04", type: "TD", building: "Bloc B", capacity: 35, status: "available", note: "" },
  { id: "room-6", code: "Salle B-06", type: "TD", building: "Bloc B", capacity: 35, status: "available", note: "" },
  {
    id: "room-7",
    code: "Salle S-10",
    type: "TD",
    building: "Bloc S",
    capacity: 35,
    status: "maintenance",
    note: "Maintenance électrique R13 en cours",
  },
  { id: "room-8", code: "Salle C-03", type: "TD", building: "Bloc C", capacity: 30, status: "available", note: "" },
  { id: "room-9", code: "Labo C-05", type: "TP", building: "Bloc C", capacity: 25, status: "available", note: "" },
  { id: "room-10", code: "Labo C-07", type: "TP", building: "Bloc C", capacity: 25, status: "available", note: "" },
];

const LEVELS = [
  { id: "lvl-l1", name: "Licence 1", groups: ["Groupe 1", "Groupe 2"], modules: ["Algorithmique 1", "Analyse 1", "Architecture des ordinateurs"], status: "brouillon" },
  { id: "lvl-l2", name: "Licence 2", groups: ["Groupe 1", "Groupe 2"], modules: ["Structures de données", "Systèmes d'information", "Logique mathématique"], status: "brouillon" },
  { id: "lvl-l3", name: "Licence 3", groups: ["Groupe 1", "Groupe 2", "Groupe 3"], modules: ["Algorithmique", "Bases de Données", "Réseaux", "Génie Logiciel", "Anglais technique", "Communication professionnelle"], status: "brouillon" },
  { id: "lvl-m1", name: "Master 1", groups: ["Groupe 1"], modules: ["Compilation avancée", "Systèmes distribués", "Sécurité informatique"], status: "brouillon" },
  { id: "lvl-m2", name: "Master 2", groups: ["Groupe 1"], modules: ["Cloud Computing", "Projet de fin d'études"], status: "brouillon" },
];

const TEACHERS = [
  "Dr. Amine Benali",
  "Mme Salima Cherif",
  "Pr. Nadia Mansouri",
  "Mme Lila Zerrouki",
  "Pr. Yacine Boudjema",
  "M. Sofiane Amrani",
  "M. Mehdi Khelifi",
  "Mme Sarah Ouali",
];

const SESSION_SEEDS = [
  ["ses-1", "dimanche", "08:00", "Algorithmique", "CM", "Groupe 1", "Amphi A", 0],
  ["ses-2", "dimanche", "09:30", "Algorithmique", "TD", "Groupe 1", "Salle B-04", 1],
  ["ses-3", "dimanche", "13:00", "Bases de Données", "CM", "Groupe 1", "Amphi B", 2],
  ["ses-4", "dimanche", "16:00", "Génie Logiciel", "TP", "Groupe 1", "Labo C-07", 3],
  ["ses-5", "lundi", "08:00", "Réseaux", "CM", "Groupe 1", "Amphi A", 4],
  ["ses-6", "lundi", "09:30", "Réseaux", "TP", "Groupe 1", "Labo C-05", 5],
  ["ses-7", "lundi", "13:00", "Bases de Données", "CM", "Groupe 2", "Amphi B", 0],
  ["ses-8", "lundi", "14:30", "Réseaux", "TP", "Groupe 2", "Labo C-07", 0],
  ["ses-9", "mardi", "08:00", "Bases de Données", "TD", "Groupe 1", "Salle B-06", 6],
  ["ses-10", "mardi", "11:00", "Génie Logiciel", "CM", "Groupe 1", "Amphi B", 3],
  ["ses-11", "mardi", "14:30", "Anglais technique", "TD", "Groupe 1", "Salle C-03", 7],
  ["ses-12", "mercredi", "08:00", "Réseaux", "TD", "Groupe 1", "Salle B-04", 4],
  ["ses-13", "mercredi", "11:00", "Réseaux", "CM", "Groupe 2", "Amphi A", 0],
  ["ses-14", "mercredi", "14:30", "Algorithmique", "TP", "Groupe 1", "Labo C-05", 1],
  ["ses-15", "jeudi", "08:00", "Génie Logiciel", "TP", "Groupe 1", "Labo C-07", 3],
  ["ses-16", "jeudi", "09:30", "Algorithmique", "TD", "Groupe 2", "Salle B-04", 0],
  ["ses-17", "jeudi", "13:00", "Communication professionnelle", "TD", "Groupe 1", "Salle A-05", 7],
  ["ses-18", "jeudi", "16:00", "Réseaux", "TD", "Groupe 1", "Salle B-04", 0],
];

/* -------------------------------------------------------------------------- */
/*  Rapports hebdomadaires, EMD et pondérations                               */
/* -------------------------------------------------------------------------- */

/** Absences enseignants de démonstration (semaines du 22/11 et du 29/11/2026). */
function buildTeacherAbsences() {
  const sessions = buildSessions();
  const make = (id, sessionId, date, source, status, reason, extra = {}) => {
    const session = sessions.find((item) => item.id === sessionId);
    const matricule =
      session.teacher === "Dr. Amine Benali"
        ? "ENS-2026-01"
        : `ENS-2026-0${TEACHERS.indexOf(session.teacher) + 1}`;
    const sunday = new Date(`${date}T00:00:00Z`);
    sunday.setUTCDate(sunday.getUTCDate() - sunday.getUTCDay());
    return {
      id,
      sessionId,
      teacherName: session.teacher,
      teacherMatricule: matricule,
      module: session.module,
      type: session.type,
      promo: session.promo,
      group: session.group,
      room: session.room,
      day: session.day,
      slot: session.slot,
      date,
      week: sunday.toISOString().slice(0, 10),
      source,
      status,
      reason,
      makeUpStatus: status === "levee" ? "sans_objet" : "a_rattraper",
      regularization: null,
      decidedBy: null,
      createdAtIso: `${date}T12:00:00.000Z`,
      ...extra,
    };
  };
  return [
    make("tabs-seed-1", "ses-18", "2026-11-26", "declared", "confirmee", "Jury de soutenance à l'extérieur."),
    make("tabs-seed-2", "ses-10", "2026-11-24", "auto", "presumee", "Appel non ouvert 15 min après le début de la séance."),
    make("tabs-seed-3", "ses-6", "2026-11-23", "auto", "levee", "Appel non ouvert 15 min après le début de la séance.", {
      regularization: { note: "Appel fait sur papier (panne réseau).", requestedAt: "2026-11-23T12:00:00.000Z", presentClaim: true },
      decidedBy: "Pr. Karim Mansouri",
    }),
    make("tabs-seed-4", "ses-3", "2026-11-29", "declared", "confirmee", "Mission scientifique (colloque)."),
  ];
}

/** Planning EMD (brouillon) de la Licence 3 — session de janvier 2027. */
function buildExamSessions() {
  return [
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
    createdBy: "Pr. Karim Mansouri",
    createdAtIso: "2026-12-01T10:00:00.000Z",
  }));
}

const REPORT_META = [
  { id: "meta-pond-td", key: "pondTD", value: 0.75 },
  { id: "meta-pond-tp", key: "pondTP", value: 0.5 },
  { id: "meta-semester-start", key: "semesterStart", value: "2026-09-20" },
  { id: "meta-semester-weeks", key: "semesterWeeks", value: 14 },
];

function buildSessions() {
  return SESSION_SEEDS.map(
    ([id, day, slot, module, type, group, room, teacherIndex]) => ({
      id,
      day,
      slot,
      module,
      type,
      promo: "Licence 3",
      group,
      room,
      teacher: TEACHERS[teacherIndex],
      status: "brouillon",
    }),
  );
}

function buildStudents(passwordHash) {
  const rosters = {
    "Groupe 1": [
      ["202331045891", "Sadaoui Mohamed Chafik"],
      ["202331045901", "Benali Amine"],
      ["202331045912", "Cherif Salima"],
      ["202331045923", "Khelifi Mehdi"],
      ["202331045934", "Mansouri Nadia"],
      ["202331045945", "Zerrouki Lila"],
      ["202331045956", "Amrani Sofiane"],
      ["202331045967", "Boudjema Yacine"],
      ["202331045978", "Ouali Sarah"],
      ["202331045989", "Lounis Amina"],
    ],
    "Groupe 2": [
      ["202331045892", "Amrani Sofiane"],
      ["202331045990", "Ait Saadi Rachid"],
      ["202331045991", "Haddad Yasmine"],
      ["202331046002", "Merzouki Lina"],
      ["202331046003", "Taleb Omar"],
      ["202331046004", "Saadi Ines"],
      ["202331046005", "Bouzid Karim"],
      ["202331046006", "Hamidi Nour"],
      ["202331046007", "Benkhelifa Adam"],
      ["202331046008", "Cherifi Rania"],
    ],
    "Groupe 3": [
      ["202331046009", "Kaci Yanis"],
      ["202331046010", "Meziane Lina"],
      ["202331046011", "Bensalem Ilyes"],
      ["202331046012", "Toumi Sabrina"],
      ["202331046013", "Belkacem Anis"],
      ["202331046014", "Djebbar Nour"],
      ["202331046015", "Rahmani Sofiane"],
      ["202331046016", "Kadri Malak"],
      ["202331046017", "Benyoucef Walid"],
      ["202331046018", "Slimani Amira"],
    ],
  };

  return Object.entries(rosters).flatMap(([group, students]) =>
    students.map(([matricule, name], index) => ({
      id: `usr-${matricule}`,
      matricule,
      passwordHash,
      role: "A1",
      profile: "Étudiant",
      name,
      level: "Licence 3 — Informatique",
      promo: "Licence 3",
      group,
      department: "Département Informatique",
      specialty: "Informatique",
      email: `${matricule}@etu.univ.dz`,
      studentNumber: index + 1,
    })),
  );
}

function buildStaff(passwordHash) {
  return [
    {
      id: "usr-ENS-2026-01",
      matricule: "ENS-2026-01",
      passwordHash,
      role: "A2",
      profile: "Enseignant",
      name: "Dr. Amine Benali",
      level: "Département Informatique",
      promo: "Licence 3",
      group: "Tous les groupes",
      department: "Département Informatique",
      specialty: "Informatique",
      email: "amine.benali@univ.dz",
    },
    ...TEACHERS.slice(1).map((name, index) => ({
      id: `usr-ENS-2026-0${index + 2}`,
      matricule: `ENS-2026-0${index + 2}`,
      passwordHash,
      role: "A2",
      profile: "Enseignant",
      name,
      level: "Département Informatique",
      promo: "Licence 3",
      group: "Tous les groupes",
      department: "Département Informatique",
      specialty: index === 7 ? "Mathématiques" : "Informatique",
      email: `enseignant${index + 2}@univ.dz`,
    })),
    {
      id: "usr-DEPT-2026-01",
      matricule: "DEPT-2026-01",
      passwordHash,
      role: "N1",
      profile: "Chef de département",
      name: "Pr. Karim Mansouri",
      level: "Département Informatique",
      promo: "",
      group: "",
      department: "Département Informatique",
      specialty: "Informatique",
      email: "karim.mansouri@univ.dz",
    },
    {
      id: "usr-FAC-2026-01",
      matricule: "FAC-2026-01",
      passwordHash,
      role: "N2",
      profile: "Doyen",
      name: "Pr. Samira Boudiaf",
      level: "Faculté des Sciences",
      promo: "",
      group: "",
      department: "Faculté des Sciences",
      specialty: "Informatique",
      email: "samira.boudiaf@univ.dz",
    },
    buildRector(passwordHash),
    ...buildWishTeachers(passwordHash),
  ];
}

function buildRector(passwordHash) {
  return {
    id: "usr-REC-2026-01",
    matricule: "REC-2026-01",
    passwordHash,
    role: "N3",
    profile: "Recteur",
    name: "Pr. Abdelkader Belkacem",
    institution: "Rectorat de l'Université",
    level: "Rectorat",
    promo: "",
    group: "",
    department: "Rectorat de l'Université",
    specialty: "",
    email: "recteur@univ.dz",
  };
}

function buildSeedMessages() {
  const entries = [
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
      createdAtIso: "2026-12-02T09:30:00.000Z",
      createdAt: "02 déc. 2026 · 09:30",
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
      createdAtIso: "2026-12-02T14:10:00.000Z",
      createdAt: "02 déc. 2026 · 14:10",
    },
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
      createdAtIso: "2026-12-03T08:45:00.000Z",
      createdAt: "03 déc. 2026 · 08:45",
    },
  ];
  return entries.map((entry) => ({
    parentId: null,
    attachment: null,
    readBy: [],
    ...entry,
  }));
}

/**
 * Complète une base existante avec les données ajoutées après l'amorçage
 * initial (compte Recteur N3, notes PROGRES, messagerie) sans rien écraser.
 */
export function ensureSeedExtensions() {
  const added = [];

  const kitHash = bcrypt.hashSync(DEMO_PASSWORD, 10);
  const kit = ensureCdcKit(kitHash);
  if (kit) added.push(kit);
  const studentKit = ensureStudentKit(kitHash, (students) => buildGrades(students, list("modules")));
  if (studentKit) added.push(studentKit);

  // Relevés générés avant la règle « semestre selon l'année » (L2 → S3…).
  const wrongSemester = list("grades").filter((item) => item.semestre !== semesterOf(item.promo));
  wrongSemester.forEach((item) => update("grades", item.id, { semestre: semesterOf(item.promo) }));
  if (wrongSemester.length > 0) added.push(`semestre corrigé sur ${wrongSemester.length} note(s) PROGRES`);

  // Rapports hebdomadaires A2 → N1 → N2 : les anciens rapports « générés par N1
  // pour lui-même » sont retirés ; 2 rapports d'enseignants déjà envoyés au chef
  // d'Informatique (semaine du 29 nov.), prêts à être transmis au doyen.
  if (!find("meta", (item) => item.key === "weeklyFlowSeeded")) {
    list("weeklyReports").filter((item) => !item.kind).forEach((item) => remove("weeklyReports", item.id));
    let seeded = 0;
    for (const matricule of ["ENS-2026-02", "ENS-2026-06"]) {
      const teacher = find("users", (item) => item.matricule === matricule);
      if (!teacher) continue;
      const result = submitTeacherReport({
        week: WEEKLY_DEMO_WEEK,
        teacher,
        department: "Département Informatique",
        note: matricule === "ENS-2026-02" ? "Semaine complète, TD d'Algorithmique assurés." : "",
      });
      if (result.error) continue;
      seeded += 1;
      insert("notifications", {
        targetRoles: ["N1"],
        targetMatricule: null,
        recipientMatricule: null,
        targetPromo: null,
        targetGroup: null,
        targetTeacher: null,
        targetDepartment: "Département Informatique",
        targetTab: "pilotage",
        targetId: result.record.week,
        title: "Rapport hebdomadaire reçu",
        message: `${teacher.name} a envoyé son rapport (${result.record.label}) : ${result.record.taught.sessions} séance(s) (${result.record.taught.CM} CM · ${result.record.taught.TD} TD · ${result.record.taught.TP} TP), ${result.record.absences.count} absence(s), ${result.record.toMakeUp.length} séance(s) à rattraper.`,
        createdAt: result.record.submittedAt,
        createdAtIso: result.record.submittedAtIso,
        readBy: [],
      });
    }
    insert("meta", { id: "meta-weekly-flow", key: "weeklyFlowSeeded", value: true });
    if (seeded > 0) added.push(`${seeded} rapport(s) hebdomadaire(s) d'enseignant reçus par le chef de département`);
  }

  // C-02 : salles créées avant l'attribution par le doyen → attribution par défaut
  // (salles partagées Informatique / Mathématiques, les autres à l'Informatique).
  const allDepartments = list("departments").map((item) => item.name);
  const unassigned = list("rooms").filter((room) => !Array.isArray(room.departments));
  unassigned.forEach((room) =>
    update("rooms", room.id, { departments: DEFAULT_ROOM_DEPARTMENTS[room.code] ?? (allDepartments.length ? allDepartments : [INFO]) }),
  );
  if (unassigned.length > 0) added.push(`attribution par département de ${unassigned.length} salle(s)`);

  // RG-12 : seuil par défaut 5 (les bases créées avant cette règle avaient 3).
  const threshold = find("meta", (item) => item.key === "absenceThreshold");
  if (threshold && Number(threshold.value) === 3 && !threshold.setBy) {
    update("meta", threshold.id, { value: 5 });
    added.push("seuil d'absences RG-12 porté à 5");
  }

  if (!find("users", (item) => item.matricule === "REC-2026-01")) {
    insert("users", buildRector(bcrypt.hashSync(DEMO_PASSWORD, 10)));
    added.push("compte Recteur (N3)");
  }

  if (list("grades").length === 0) {
    const students = list("users").filter((item) => item.role === "A1");
    replaceCollection("grades", buildGrades(students));
    added.push(`${list("grades").length} notes PROGRES`);
  }

  if (!find("meta", (item) => item.key === "messagesSeeded")) {
    const existingIds = new Set(list("messages").map((item) => item.id));
    buildSeedMessages()
      .filter((item) => !existingIds.has(item.id))
      .reverse()
      .forEach((item) => insert("messages", item));
    insert("meta", { id: "meta-messages", key: "messagesSeeded", value: true });
    added.push("messages de démonstration");
  }

  // Vœux (M0) : catalogue multi-années, enseignants et propositions de démo.
  if (!find("meta", (item) => item.key === "wishesSeeded")) {
    const knownModules = new Set(list("modules").map((item) => item.name));
    CATALOG_MODULES.filter((item) => !knownModules.has(item.name)).forEach((item) =>
      insert("modules", item),
    );
    const hash = bcrypt.hashSync(DEMO_PASSWORD, 10);
    buildWishTeachers(hash)
      .filter((user) => !find("users", (item) => item.matricule === user.matricule))
      .forEach((user) => insert("users", user));
    const knownWishes = new Set(list("wishes").map((item) => item.teacherMatricule));
    buildSeedWishes()
      .filter((wish) => !knownWishes.has(wish.teacherMatricule))
      .forEach((wish) => insert("wishes", wish));
    insert("meta", { id: "meta-wishes", key: "wishesSeeded", value: true });
    added.push("catalogue L1–M2 et vœux enseignants de démonstration");
  }

  // Rapports hebdomadaires, absences enseignants, EMD et pondérations.
  if (!find("meta", (item) => item.key === "reportsSeeded")) {
    const knownAbsences = new Set(list("teacherAbsences").map((item) => item.id));
    buildTeacherAbsences().filter((item) => !knownAbsences.has(item.id)).forEach((item) => insert("teacherAbsences", item));
    const knownExams = new Set(list("examSessions").map((item) => item.id));
    buildExamSessions().filter((item) => !knownExams.has(item.id)).forEach((item) => insert("examSessions", item));
    REPORT_META.filter((entry) => !find("meta", (item) => item.key === entry.key)).forEach((entry) => insert("meta", entry));
    insert("meta", { id: "meta-reports", key: "reportsSeeded", value: true });
    added.push("absences enseignants, planning EMD et pondérations");
  }

  // Nettoyage : fiches de vœux d'un ancien format (sans enseignant ni intitulé
  // de module, ex. « campagnes » d'une version abandonnée). Inexploitables par
  // le workflow M0 actuel, elles masquaient les vraies propositions de N1.
  const legacyWishes = list("wishes").filter(
    (item) =>
      !item.teacherMatricule ||
      !Array.isArray(item.choices) ||
      item.choices.some((choice) => !choice?.moduleName),
  );
  if (legacyWishes.length > 0) {
    const legacyIds = new Set(legacyWishes.map((item) => item.id));
    replaceCollection("wishes", list("wishes").filter((item) => !legacyIds.has(item.id)));
    added.push(`${legacyWishes.length} fiche(s) de vœux d'un ancien format retirée(s)`);
  }

  return added;
}

function buildAbsences() {
  const base = [
    ["abs-1", "202331045891", "Sadaoui Mohamed Chafik", "Groupe 1", "Algorithmique", "ses-1", "01 déc. 2026", "08:00 – 09:30"],
    ["abs-2", "202331045891", "Sadaoui Mohamed Chafik", "Groupe 1", "Réseaux", "ses-5", "29 nov. 2026", "08:00 – 09:30"],
    ["abs-3", "202331045891", "Sadaoui Mohamed Chafik", "Groupe 1", "Réseaux", "ses-12", "25 nov. 2026", "08:00 – 09:30"],
    ["abs-4", "202331045891", "Sadaoui Mohamed Chafik", "Groupe 1", "Génie Logiciel", "ses-4", "24 nov. 2026", "16:00 – 17:30"],
    ["abs-5", "202331045891", "Sadaoui Mohamed Chafik", "Groupe 1", "Génie Logiciel", "ses-10", "20 nov. 2026", "11:00 – 12:30"],
    ["abs-6", "202331045901", "Benali Amine", "Groupe 1", "Algorithmique", "ses-1", "01 déc. 2026", "08:00 – 09:30"],
    ["abs-7", "202331045901", "Benali Amine", "Groupe 1", "Algorithmique", "ses-2", "27 nov. 2026", "09:30 – 11:00"],
    ["abs-8", "202331045892", "Amrani Sofiane", "Groupe 2", "Réseaux", "ses-8", "28 nov. 2026", "14:30 – 16:00"],
  ];
  return base.map(([id, studentMatricule, studentName, group, module, sessionId, date, slot]) => ({
    id,
    studentMatricule,
    studentName,
    group,
    promo: "Licence 3",
    module,
    sessionId,
    date,
    isoDate: frDateToIso(date),
    slot,
    status: "non_justifiee",
    justificatif: null,
  }));
}

export function seedData() {
  const passwordHash = bcrypt.hashSync(DEMO_PASSWORD, 10);

  const students = buildStudents(passwordHash);
  replaceCollection("users", [...students, ...buildStaff(passwordHash)]);
  replaceCollection("grades", buildGrades(students));
  replaceCollection("messages", buildSeedMessages());
  replaceCollection("faculties", [
    { id: "fac-1", name: "Faculté des Sciences", dean: "Pr. Samira Boudiaf", code: "FAC-SCI" },
  ]);
  replaceCollection("departments", [
    { id: "dep-1", name: "Département Informatique", code: "DEP-INFO", head: "Pr. Karim Mansouri" },
    { id: "dep-2", name: "Département Mathématiques", code: "DEP-MATH", head: "Dr. Yacine Boudjema" },
  ]);
  replaceCollection("groups", [
    { id: "grp-1", name: "Groupe 1", promo: "Licence 3", level: "Licence 3", department: "Département Informatique", studentCount: 10, specialty: "Informatique" },
    { id: "grp-2", name: "Groupe 2", promo: "Licence 3", level: "Licence 3", department: "Département Informatique", studentCount: 10, specialty: "Informatique" },
    { id: "grp-3", name: "Groupe 3", promo: "Licence 3", level: "Licence 3", department: "Département Informatique", studentCount: 10, specialty: "Informatique" },
  ]);
  replaceCollection("modules", [...MODULES, ...CATALOG_MODULES]);
  replaceCollection("wishes", buildSeedWishes());
  replaceCollection("moduleAssignments", []);
  replaceCollection("teacherAbsences", buildTeacherAbsences());
  replaceCollection("rollCalls", []);
  replaceCollection("examSessions", buildExamSessions());
  replaceCollection("weeklyReports", []);
  replaceCollection("levels", LEVELS);
  replaceCollection("sessions", buildSessions());
  replaceCollection("rooms", ROOMS.map((room) => ({ ...room, departments: DEFAULT_ROOM_DEPARTMENTS[room.code] ?? [INFO] })));
  replaceCollection("absences", buildAbsences());
  replaceCollection("announcements", [
    {
      id: "ann-1",
      category: "Changement de salle",
      promo: "Licence 3",
      group: "Groupe 1",
      message:
        "Le TD d'algorithmique de jeudi est déplacé en salle B-04. Merci de prévenir votre groupe.",
      author: "Dr. Amine Benali",
      createdAt: "03 déc. 2026",
      createdAtIso: "2026-12-03T09:00:00.000Z",
    },
  ]);
  replaceCollection("resources", [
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
      storedFileName: null,
      mimeType: "application/pdf",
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
      storedFileName: null,
      mimeType: "application/pdf",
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
      storedFileName: null,
      mimeType: "application/pdf",
      author: "Dr. Amine Benali",
      version: 1,
      createdAt: "02 déc. 2026",
      history: [{ version: 1, date: "02 déc. 2026" }],
    },
  ]);
  replaceCollection("makeups", [
    {
      id: "rat-1",
      module: "Algorithmique",
      type: "TD",
      promo: "Licence 3",
      group: "Groupe 1",
      teacher: "Dr. Amine Benali",
      room: "Salle B-04",
      day: "mardi",
      date: "2026-12-08",
      slot: "13:00",
      slotLabel: "13:00 – 14:30",
      reason: "Séance manquée pour cause de participation à un jury de projet.",
      status: "pending",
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
      day: "mercredi",
      date: "2026-12-09",
      slot: "14:30",
      slotLabel: "14:30 – 16:00",
      reason: "Report de la séance suite à une indisponibilité du laboratoire.",
      status: "approved",
      createdAt: "28 nov. 2026",
    },
  ]);
  replaceCollection("exclusions", [
    {
      id: "exc-1",
      studentMatricule: "202331045990",
      studentName: "Ait Saadi Rachid",
      group: "Groupe 2",
      module: "Réseaux",
      absenceCount: 3,
      absenceRate: 20,
      reason: "Seuil d'assiduité dépassé (absences non justifiées au-delà du seuil).",
      status: "confirmed",
      proposedAt: "30 nov. 2026 · 10:12",
      decidedAt: "02 déc. 2026 · 15:40",
      decisionNote: "Décision validée par la commission de faculté.",
      verificationCode: "PV-R2Q7K9M1",
      progresSynced: true,
    },
  ]);
  replaceCollection("notifications", [
    {
      id: "notif-1",
      targetRoles: ["A1", "A2", "N1"],
      targetMatricule: null,
      title: "Contrôle R13 actif",
      message: "La salle Salle S-10 est actuellement marquée en maintenance dans R13.",
      createdAt: "03 déc. 2026 · 08:15",
      createdAtIso: "2026-12-03T08:15:00.000Z",
      readBy: [],
    },
    {
      id: "notif-2",
      targetRoles: ["N1"],
      targetMatricule: null,
      title: "Demande de rattrapage",
      message: "Dr. Amine Benali a soumis une demande de rattrapage en Algorithmique (Groupe 1).",
      createdAt: "01 déc. 2026 · 14:20",
      createdAtIso: "2026-12-01T14:20:00.000Z",
      readBy: [],
    },
  ]);
  replaceCollection("audit", [
    {
      id: "aud-1",
      action: "SEED",
      actor: "SYSTEM",
      actorRole: "SYSTEM",
      target: "database",
      detail: "Amorçage initial de la base PUI — R2 Pédagogie.",
      createdAt: new Date().toISOString(),
    },
  ]);
  replaceCollection("qrSessions", []);
  replaceCollection("attendance", []);
  replaceCollection("idempotency", []);
  replaceCollection("transmissions", []);
  replaceCollection("meta", [
    { id: "meta-edt", key: "edtStatus", value: "brouillon" },
    { id: "meta-threshold", key: "absenceThreshold", value: 5 },
    { id: "meta-seeded", key: "seededAt", value: new Date().toISOString() },
    { id: "meta-messages", key: "messagesSeeded", value: true },
    { id: "meta-wishes", key: "wishesSeeded", value: true },
    { id: "meta-reports", key: "reportsSeeded", value: true },
    ...REPORT_META,
  ]);
}

export function seedIfEmpty() {
  if (list("users").length > 0) return false;
  seedData();
  return true;
}

export const DEMO_ACCOUNTS = [
  {
    matricule: "202331045891",
    password: DEMO_PASSWORD,
    role: "A1",
    label: "Étudiant (A1) — Groupe 1",
  },
  {
    matricule: "202331045892",
    password: DEMO_PASSWORD,
    role: "A1",
    label: "Étudiant (A1) — Groupe 2",
  },
  {
    matricule: "202331045912",
    password: DEMO_PASSWORD,
    role: "A1",
    label: "Étudiante endettée (A1) — dette chevauchant son EDT",
  },
  {
    matricule: "202331047001",
    password: DEMO_PASSWORD,
    role: "A1",
    label: "Étudiant (A1) — Licence 3 Mathématiques",
  },
  {
    matricule: "ENS-2026-05",
    password: DEMO_PASSWORD,
    role: "A2",
    label: "Enseignant permanent (A2) — Informatique et Mathématiques",
  },
  {
    matricule: "ENS-2026-01",
    password: DEMO_PASSWORD,
    role: "A2",
    label: "Enseignant (A2)",
  },
  {
    matricule: "ENS-2026-09",
    password: DEMO_PASSWORD,
    role: "A2",
    label: "Enseignante (A2) — vœux en attente",
  },
  {
    matricule: "ENS-2026-10",
    password: DEMO_PASSWORD,
    role: "A2",
    label: "Enseignant (A2) — vœux en attente",
  },
  {
    matricule: "DEPT-2026-01",
    password: DEMO_PASSWORD,
    role: "N1",
    label: "Chef de département (N1) — Informatique",
  },
  {
    matricule: "DEPT-2026-02",
    password: DEMO_PASSWORD,
    role: "N1",
    label: "Cheffe de département (N1) — Mathématiques",
  },
  {
    matricule: "FAC-2026-01",
    password: DEMO_PASSWORD,
    role: "N2",
    label: "Doyen / Faculté (N2)",
  },
  {
    matricule: "REC-2026-01",
    password: DEMO_PASSWORD,
    role: "N3",
    label: "Recteur (N3)",
  },
];
