/* -------------------------------------------------------------------------- */
/*  Kit de démarrage du hackathon (CDC v2.0 §7) — Université Badji Mokhtar    */
/*  Référentiel 8 facultés, 2 départements détaillés de la Faculté des        */
/*  Sciences, calendrier N3, salles, vœux, EDT de départ (5 conflits),        */
/*  étudiants endettés et historique d'appels sur 6 semaines.                 */
/* -------------------------------------------------------------------------- */

import bcrypt from "bcryptjs";
import { find, insert, list, replaceCollection, update } from "../db.js";
import { proposeAssignments } from "./assign.js";
import {
  DEFAULT_GRID,
  WEEK_DAYS,
  addDays,
  blockingConflicts,
  datesFor,
  datedTimes,
  groupIdsOf,
} from "./engine.js";

export const KIT_VERSION = "cdc-v2.0-kit-3";
const DEMO_PASSWORD = "demo1234";
/** Fin de l'historique d'appels (6 semaines écoulées depuis la rentrée). */
export const HISTORY_END = "2026-12-03";

export const R2_COLLECTIONS = [
  "specialties", "sections", "studyGroups", "students", "teachers", "courses",
  "classrooms", "roomAllocations", "calendar", "deptSettings", "campaigns",
  "wishes", "assignments", "templateSessions", "exams", "datedSessions",
  "presences", "debtEnrollments", "studentAbsences", "justifications",
  "teacherAbsences", "alertLog",
];

/* ------------------------------ Référentiel -------------------------------- */

const FACULTIES = [
  ["fac-1", "Faculté des Sciences", [
    ["dep-info", "Département d'Informatique", "Informatique"],
    ["dep-math", "Département de Mathématiques", "Mathématiques"],
    ["dep-phys", "Département de Physique", "Physique"],
    ["dep-chim", "Département de Chimie", "Chimie"],
  ]],
  ["fac-2", "Faculté des Sciences de l'Ingéniorat", [
    ["dep-elec", "Département d'Électronique", "Électronique"],
    ["dep-etech", "Département d'Électrotechnique", "Électrotechnique"],
    ["dep-gmec", "Département de Génie mécanique", "Génie mécanique"],
    ["dep-gciv", "Département de Génie civil", "Génie civil"],
  ]],
  ["fac-3", "Faculté des Sciences de la Terre", [
    ["dep-geol", "Département de Géologie", "Géologie"],
    ["dep-mines", "Département des Mines", "Mines"],
  ]],
  ["fac-4", "Faculté de Médecine", [
    ["dep-med", "Département de Médecine", "Médecine"],
    ["dep-pharma", "Département de Pharmacie", "Pharmacie"],
    ["dep-dent", "Département de Chirurgie dentaire", "Chirurgie dentaire"],
  ]],
  ["fac-5", "Faculté des Lettres et des Langues", [
    ["dep-arabe", "Département de Langue et littérature arabes", "Lettres arabes"],
    ["dep-fr", "Département de Français", "Français"],
    ["dep-en", "Département d'Anglais", "Anglais"],
  ]],
  ["fac-6", "Faculté des Sciences Humaines et Sociales", [
    ["dep-psy", "Département de Psychologie", "Psychologie"],
    ["dep-socio", "Département de Sociologie", "Sociologie"],
    ["dep-hist", "Département d'Histoire", "Histoire"],
  ]],
  ["fac-7", "Faculté de Droit et des Sciences Politiques", [
    ["dep-droit", "Département de Droit", "Droit"],
    ["dep-scpo", "Département des Sciences politiques", "Sciences politiques"],
  ]],
  ["fac-8", "Faculté des Sciences Économiques, Commerciales et de Gestion", [
    ["dep-eco", "Département des Sciences économiques", "Sciences économiques"],
    ["dep-gest", "Département des Sciences de gestion", "Sciences de gestion"],
    ["dep-com", "Département des Sciences commerciales", "Sciences commerciales"],
  ]],
];

const SPECIALTIES = [
  { id: "spec-isil", departmentId: "dep-info", name: "Ingénierie des Systèmes d'Information et du Logiciel", short: "ISIL", level: "Licence 3" },
  { id: "spec-si", departmentId: "dep-info", name: "Systèmes Informatiques", short: "SI", level: "Licence 3" },
  { id: "spec-mf", departmentId: "dep-math", name: "Mathématiques fondamentales", short: "MF", level: "Licence 3" },
  { id: "spec-ma", departmentId: "dep-math", name: "Mathématiques appliquées", short: "MA", level: "Licence 3" },
];

const COURSES = [
  // Département d'Informatique
  { id: "c-gl", departmentId: "dep-info", specialtyId: "spec-isil", code: "ISIL 301", name: "Génie Logiciel", types: ["CM", "TD", "TP"] },
  { id: "c-bdd", departmentId: "dep-info", specialtyId: "spec-isil", code: "ISIL 302", name: "Bases de Données Avancées", types: ["CM", "TD", "TP"] },
  { id: "c-ang", departmentId: "dep-info", specialtyId: "spec-isil", code: "ISIL 303", name: "Anglais technique", types: ["TD"], weekly: { TD: 2 }, absencesComptees: false },
  { id: "c-res", departmentId: "dep-info", specialtyId: "spec-si", code: "SI 301", name: "Réseaux", types: ["CM", "TD", "TP"] },
  { id: "c-se", departmentId: "dep-info", specialtyId: "spec-si", code: "SI 302", name: "Systèmes d'exploitation", types: ["CM", "TD", "TP"] },
  { id: "c-comp", departmentId: "dep-info", specialtyId: "spec-si", code: "SI 303", name: "Compilation", types: ["CM", "TD", "TP"] },
  // Département de Mathématiques
  { id: "c-af", departmentId: "dep-math", specialtyId: "spec-mf", code: "MF 301", name: "Analyse fonctionnelle", types: ["CM", "TD"] },
  { id: "c-alg", departmentId: "dep-math", specialtyId: "spec-mf", code: "MF 302", name: "Algèbre", types: ["CM", "TD"] },
  { id: "c-topo", departmentId: "dep-math", specialtyId: "spec-mf", code: "MF 303", name: "Topologie", types: ["CM", "TD"] },
  { id: "c-prob", departmentId: "dep-math", specialtyId: "spec-ma", code: "MA 301", name: "Probabilités et statistique", types: ["CM", "TD", "TP"] },
  { id: "c-an", departmentId: "dep-math", specialtyId: "spec-ma", code: "MA 302", name: "Analyse numérique", types: ["CM", "TD", "TP"] },
  { id: "c-ro", departmentId: "dep-math", specialtyId: "spec-ma", code: "MA 303", name: "Recherche opérationnelle", types: ["CM", "TD"] },
];

const ROOMS = [
  ["r-amphi-a", "Amphi A", "amphi", 200, "Bloc A", ["Vidéoprojecteur", "Sonorisation"]],
  ["r-amphi-b", "Amphi B", "amphi", 150, "Bloc B", ["Vidéoprojecteur", "Sonorisation"]],
  ["r-td-01", "Salle TD 01", "td", 40, "Bloc C", ["Tableau blanc"]],
  ["r-td-02", "Salle TD 02", "td", 40, "Bloc C", ["Tableau blanc"]],
  ["r-td-03", "Salle TD 03", "td", 35, "Bloc C", ["Tableau blanc", "Vidéoprojecteur"]],
  ["r-td-04", "Salle TD 04", "td", 35, "Bloc D", ["Tableau blanc"]],
  ["r-td-05", "Salle TD 05", "td", 25, "Bloc D", ["Tableau blanc"]],
  ["r-td-06", "Salle TD 06", "td", 40, "Bloc D", ["Tableau blanc"]],
  ["r-td-07", "Salle TD 07", "td", 40, "Bloc D", ["Tableau blanc"], "maintenance", "Réfection de l'installation électrique"],
  ["r-tp-01", "Salle TP 01", "tp", 30, "Bloc E", ["Paillasses", "Calculatrices graphiques"]],
  ["r-labo-1", "Labo Info 1", "labo", 30, "Bloc E", ["30 postes", "Vidéoprojecteur"]],
  ["r-labo-2", "Labo Info 2", "labo", 30, "Bloc E", ["30 postes"]],
];

/** Attribution suggérée (le doyen l'applique ou la modifie pendant la démo). */
export const SUGGESTED_ALLOCATION = {
  "dep-info": ["r-amphi-a", "r-td-01", "r-td-02", "r-td-03", "r-td-05", "r-labo-1", "r-labo-2"],
  "dep-math": ["r-amphi-b", "r-td-04", "r-td-06", "r-td-07", "r-tp-01"],
};

const TEACHERS = [
  { id: "t-1", name: "Dr. Amine Benali", grade: "MCA", type: "permanent", departmentIds: ["dep-info", "dep-math"], matricule: "ENS-2026-01", email: "amine.benali@univ-annaba.dz" },
  { id: "t-2", name: "Mme Salima Cherif", grade: "MAA", type: "permanent", departmentIds: ["dep-info"], matricule: "ENS-2026-02", email: "salima.cherif@univ-annaba.dz" },
  { id: "t-3", name: "Pr. Nadia Mansouri", grade: "Pr", type: "permanent", departmentIds: ["dep-info"], matricule: "ENS-2026-03", email: "nadia.mansouri@univ-annaba.dz" },
  { id: "t-4", name: "Mme Lila Zerrouki", grade: "MAB", type: "permanent", departmentIds: ["dep-info"], matricule: "ENS-2026-04", email: "lila.zerrouki@univ-annaba.dz" },
  { id: "t-5", name: "Pr. Yacine Boudjema", grade: "MCB", type: "permanent", departmentIds: ["dep-info"], matricule: "ENS-2026-05", email: "yacine.boudjema@univ-annaba.dz" },
  { id: "t-6", name: "Dr. Sofiane Hadjadj", grade: "MCA", type: "permanent", departmentIds: ["dep-math"], matricule: "ENS-2026-06", email: "sofiane.hadjadj@univ-annaba.dz" },
  { id: "t-7", name: "M. Mehdi Khelifi", grade: "MAA", type: "permanent", departmentIds: ["dep-math"], matricule: "ENS-2026-07", email: "mehdi.khelifi@univ-annaba.dz" },
  { id: "t-8", name: "Mme Sarah Ouali", grade: "MCB", type: "permanent", departmentIds: ["dep-math"], matricule: "ENS-2026-08", email: "sarah.ouali@univ-annaba.dz" },
  { id: "v-1", name: "M. Rachid Hamdi", grade: "Vacataire", type: "vacataire", departmentIds: ["dep-info"], matricule: null, email: "r.hamdi@exemple.dz" },
  { id: "v-2", name: "Mme Imane Saidi", grade: "Vacataire", type: "vacataire", departmentIds: ["dep-math"], matricule: null, email: "i.saidi@exemple.dz" },
];

/** Fiches de vœux de 7 enseignants sur 8 (t-5 retardataire). [cours, type] par rang. */
const WISHES = {
  "camp-info-s1": {
    "t-1": { choices: [["c-gl", "TD"], ["c-bdd", "CM"], ["c-se", "CM"]], preferred: [["mardi", 2], ["mercredi", 1]], unavailable: [["jeudi", 6]] },
    "t-2": { choices: [["c-bdd", "TD"], ["c-bdd", "TP"], ["c-ang", "TD"], ["c-se", "TP"]], preferred: [["dimanche", 1]], unavailable: [] },
    "t-3": { choices: [["c-gl", "CM"], ["c-res", "CM"], ["c-se", "CM"], ["c-comp", "CM"], ["c-comp", "TD"]], preferred: [["lundi", 1]], unavailable: [["mercredi", 6]] },
    "t-4": { choices: [["c-gl", "TP"], ["c-res", "TD"], ["c-res", "TP"], ["c-se", "TD"]], preferred: [], unavailable: [["jeudi", 5], ["jeudi", 6]] },
  },
  "camp-math-s1": {
    "t-1": { choices: [["c-prob", "CM"], ["c-an", "CM"], ["c-ro", "CM"]], preferred: [["lundi", 2]], unavailable: [] },
    "t-6": { choices: [["c-af", "CM"], ["c-alg", "CM"], ["c-topo", "CM"], ["c-af", "TD"]], preferred: [], unavailable: [] },
    "t-7": { choices: [["c-alg", "TD"], ["c-topo", "TD"], ["c-prob", "TD"], ["c-ro", "TD"]], preferred: [], unavailable: [["dimanche", 6]] },
    "t-8": { choices: [["c-prob", "TP"], ["c-an", "TP"], ["c-an", "TD"], ["c-ro", "CM"]], preferred: [], unavailable: [] },
  },
};

const FIRST = ["Yasmine", "Rania", "Nassim", "Lina", "Walid", "Amira", "Karim", "Ines", "Yacine", "Malak", "Islam", "Sara", "Adel", "Meriem", "Anis", "Chaima", "Riad", "Hiba", "Fares", "Aya", "Zakaria", "Imane", "Mehdi", "Nour", "Bilal", "Selma", "Hamza", "Douaa", "Oussama", "Lydia", "Ayoub", "Kenza", "Rayan", "Asma", "Amine", "Nesrine", "Sofiane", "Maroua", "Ilyes", "Rym"];
const LAST = ["Kaci", "Haddad", "Mebarki", "Ferhat", "Boukhari", "Saidi", "Belkacem", "Ziani", "Rahmani", "Kadri", "Benyoucef", "Slimani", "Toumi", "Hamidi", "Brahimi", "Cherifi", "Mansour", "Djebbar", "Bouzid", "Guerfi", "Laib", "Meziane", "Amara", "Bensaid", "Lounis", "Oukaci", "Boudraa", "Khaldi", "Taleb", "Zerguine", "Belaid", "Hamdani", "Chaouch", "Nemouchi", "Aouadi"];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------ Construction ------------------------------- */

function buildStructure() {
  const faculties = FACULTIES.map(([id, name, deps]) => ({
    id,
    name,
    departmentIds: deps.map(([depId]) => depId),
  }));
  const departments = FACULTIES.flatMap(([facultyId, , deps]) =>
    deps.map(([id, name, short]) => ({
      id,
      name,
      short,
      facultyId,
      detailed: id === "dep-info" || id === "dep-math",
      headMatricule: id === "dep-info" ? "DEPT-2026-01" : id === "dep-math" ? "DEPT-2026-02" : null,
    })),
  );
  const sections = SPECIALTIES.map((spec) => ({
    id: `sec-${spec.id.slice(5)}`,
    specialtyId: spec.id,
    departmentId: spec.departmentId,
    name: "Section A",
    label: `L3 ${spec.short} — Section A`,
  }));
  const groups = sections.flatMap((section) =>
    [1, 2, 3].map((n) => ({
      id: `grp-${section.id.slice(4)}-${n}`,
      sectionId: section.id,
      departmentId: section.departmentId,
      name: `G${n}`,
    })),
  );
  return { faculties, departments, sections, groups };
}

/** Étudiants nommés du scénario (groupe L3 ISIL G1 sauf mention). */
const NAMED_STUDENTS = [
  { matricule: "202331045891", name: "Sadaoui Mohamed Chafik", groupId: "grp-isil-1", role: "a5" },
  { matricule: "202331045892", name: "Amrani Sofiane", groupId: "grp-isil-1", role: "scanner" },
  { matricule: "202331050104", name: "Kaci Yasmine", groupId: "grp-isil-1", role: "a4" },
  { matricule: "202331050106", name: "Haddad Rania", groupId: "grp-isil-1", role: "a6" },
  { matricule: "202331050107", name: "Mebarki Nassim", groupId: "grp-isil-1", role: "a7nc" },
  { matricule: "202331050108", name: "Ferhat Lina", groupId: "grp-isil-1", role: "a6cm" },
  { matricule: "DEBT-2026-01", name: "Boukhalfa Ilyes", groupId: "grp-si-1", role: "debt1" },
  { matricule: "202331050211", name: "Toumi Anis", groupId: "grp-si-2", role: "debt2" },
  { matricule: "202331050311", name: "Brahimi Chaima", groupId: "grp-mf-2", role: "debt3" },
];

function buildStudents(groups) {
  const random = rng(1807);
  const used = new Set(NAMED_STUDENTS.map((s) => s.name));
  const students = [];
  let serial = 1;
  for (const group of groups) {
    const named = NAMED_STUDENTS.filter((s) => s.groupId === group.id);
    named.forEach((s) =>
      students.push({
        id: `stu-${s.matricule}`,
        matricule: s.matricule,
        name: s.name,
        groupId: group.id,
        sectionId: group.sectionId,
        departmentId: group.departmentId,
        scenario: s.role,
      }),
    );
    while (students.filter((s) => s.groupId === group.id).length < 30) {
      let name;
      do {
        name = `${LAST[Math.floor(random() * LAST.length)]} ${FIRST[Math.floor(random() * FIRST.length)]}`;
      } while (used.has(name));
      used.add(name);
      const matricule = `2023310${String(60000 + serial).padStart(5, "0")}`;
      serial += 1;
      students.push({
        id: `stu-${matricule}`,
        matricule,
        name,
        groupId: group.id,
        sectionId: group.sectionId,
        departmentId: group.departmentId,
      });
    }
  }
  return students;
}

function buildCampaigns() {
  const needsOf = (departmentId) =>
    COURSES.filter((c) => c.departmentId === departmentId).flatMap((course) =>
      course.types.map((type) => ({ courseId: course.id, type, count: type === "CM" ? 1 : 3 })),
    );
  return [
    { id: "camp-info-s1", departmentId: "dep-info", semester: "S1", openAt: "2026-11-22", closeAt: "2026-12-05", status: "ouverte", needs: needsOf("dep-info"), reminderSentAt: null, validatedAt: null, createdBy: "DEPT-2026-01" },
    { id: "camp-math-s1", departmentId: "dep-math", semester: "S1", openAt: "2026-11-22", closeAt: "2026-12-05", status: "ouverte", needs: needsOf("dep-math"), reminderSentAt: null, validatedAt: null, createdBy: "DEPT-2026-02" },
  ];
}

function buildWishes() {
  return Object.entries(WISHES).flatMap(([campaignId, byTeacher]) =>
    Object.entries(byTeacher).map(([teacherId, sheet]) => ({
      id: `wish-${campaignId}-${teacherId}`,
      campaignId,
      teacherId,
      choices: sheet.choices.map(([courseId, type], index) => {
        const course = COURSES.find((c) => c.id === courseId);
        const spec = SPECIALTIES.find((s) => s.id === course.specialtyId);
        return { rank: index + 1, courseId, type, specialtyId: spec.id, level: spec.level };
      }),
      preferredSlots: sheet.preferred.map(([day, slot]) => ({ day, slot })),
      unavailableSlots: sheet.unavailable.map(([day, slot]) => ({ day, slot })),
      remarks: "",
      submittedAt: "2026-11-25T10:00:00.000Z",
      updatedAt: "2026-11-25T10:00:00.000Z",
    })),
  );
}

/* ------------------------------ EDT de départ ------------------------------ */

function weeklyOf(courseId, type) {
  return Number(COURSES.find((c) => c.id === courseId)?.weekly?.[type] ?? 1);
}

/** Placement glouton sans conflit (tous départements, salles de l'attribution suggérée). */
function placeTemplate(units, rooms, students) {
  const sizeOf = (s) =>
    s.groupId
      ? students.filter((st) => st.groupId === s.groupId).length
      : students.filter((st) => st.sectionId === s.sectionId).length;
  const groupsOf = (s) => (s.groupId ? [s.groupId] : list("studyGroups").filter((g) => g.sectionId === s.sectionId).map((g) => g.id));
  const busy = new Set();
  const dayCount = new Map();
  const placed = [];
  const fits = (s, room) =>
    SUGGESTED_ALLOCATION[s.departmentId].includes(room.id) &&
    room.r13Status !== "maintenance" &&
    room.capacity >= sizeOf(s) &&
    ({ CM: ["amphi"], TD: ["td"], TP: ["tp", "labo"] }[s.type] ?? []).includes(room.type);
  const free = (s, day, slot, roomId) =>
    !busy.has(`t|${s.teacherId}|${day}|${slot}`) &&
    !busy.has(`r|${roomId}|${day}|${slot}`) &&
    groupsOf(s).every((g) => !busy.has(`g|${g}|${day}|${slot}`));
  const occupy = (s) => {
    busy.add(`t|${s.teacherId}|${s.day}|${s.slot}`);
    busy.add(`r|${s.roomId}|${s.day}|${s.slot}`);
    groupsOf(s).forEach((g) => {
      busy.add(`g|${g}|${s.day}|${s.slot}`);
      dayCount.set(`${g}|${s.day}`, (dayCount.get(`${g}|${s.day}`) ?? 0) + 1);
    });
    dayCount.set(`${s.courseId}|${s.targetId}|${s.day}`, (dayCount.get(`${s.courseId}|${s.targetId}|${s.day}`) ?? 0) + 1);
    placed.push(s);
  };

  for (const s of units) {
    if (s.pin) {
      Object.assign(s, s.pin);
      delete s.pin;
      occupy(s);
      continue;
    }
    const positions = WEEK_DAYS.flatMap((day, di) => [1, 2, 3, 4, 5, 6].map((slot) => ({ day, slot, di })))
      .sort((a, b) => {
        const load = (p) =>
          Math.max(...groupsOf(s).map((g) => dayCount.get(`${g}|${p.day}`) ?? 0)) +
          (dayCount.get(`${s.courseId}|${s.targetId}|${p.day}`) ?? 0) * 3;
        return load(a) - load(b) || a.slot - b.slot || a.di - b.di;
      });
    let done = false;
    for (const p of positions) {
      const room = rooms.filter((r) => fits(s, r)).sort((a, b) => a.capacity - b.capacity).find((r) => free(s, p.day, p.slot, r.id));
      if (room && free(s, p.day, p.slot, room.id)) {
        Object.assign(s, { day: p.day, slot: p.slot, roomId: room.id });
        occupy(s);
        done = true;
        break;
      }
    }
    if (!done) throw new Error(`Kit : placement impossible pour ${s.courseId} ${s.type} ${s.targetId}`);
  }
  return placed;
}

function buildTemplateUnits(campaigns, wishes) {
  const units = [];
  let n = 1;
  for (const campaign of campaigns) {
    const { assignments, uncovered } = proposeAssignments(campaign, wishes);
    const vacataire = campaign.departmentId === "dep-info" ? "v-1" : "v-2";
    const all = [
      ...assignments,
      ...uncovered.map((u) => ({ ...u, teacherId: vacataire, origin: "vacataire" })),
    ];
    const order = { CM: 0, TP: 1, TD: 2 };
    all.sort((a, b) => order[a.type] - order[b.type]);
    for (const a of all) {
      for (let w = 0; w < weeklyOf(a.courseId, a.type); w += 1) {
        const session = {
          id: `tpl-${String(n).padStart(3, "0")}`,
          departmentId: campaign.departmentId,
          semester: "S1",
          courseId: a.courseId,
          type: a.type,
          sectionId: a.targetKind === "section" ? a.targetId : null,
          groupId: a.targetKind === "group" ? a.targetId : null,
          targetId: a.targetId,
          teacherId: a.teacherId,
          status: "brouillon",
        };
        // Séance du scénario d'appel (W2) : TD Génie Logiciel, ISIL G1, mardi créneau 2.
        if (a.courseId === "c-gl" && a.type === "TD" && a.targetId === "grp-isil-1") {
          session.pin = { day: "mardi", slot: 2, roomId: "r-td-01" };
        }
        units.push(session);
        n += 1;
      }
    }
  }
  units.sort((a, b) => Number(Boolean(b.pin)) - Number(Boolean(a.pin)));
  return units;
}

/** Injecte les 5 conflits bloquants du kit, vérifiés par le moteur lui-même. */
function injectConflicts(sessions) {
  const info = sessions.filter((s) => s.departmentId === "dep-info");
  const protectedIds = new Set(info.filter((s) => s.courseId === "c-gl" && s.groupId === "grp-isil-1").map((s) => s.id));
  const exactlyOne = (s, rule, kind) => {
    const conflicts = blockingConflicts(s);
    return conflicts.length === 1 && conflicts[0].rule === rule && conflicts[0].kind === kind;
  };
  const tryMove = (s, patches, rule, kind) => {
    const backup = { day: s.day, slot: s.slot, roomId: s.roomId };
    for (const patch of patches) {
      Object.assign(s, patch);
      if (exactlyOne(s, rule, kind)) {
        s.kitConflict = `${rule} (${kind})`;
        return true;
      }
      Object.assign(s, backup);
    }
    return false;
  };
  const allSlots = WEEK_DAYS.flatMap((day) => [1, 2, 3, 4, 5, 6].map((slot) => ({ day, slot })));
  const touched = new Set();
  const pick = (predicate) => info.filter((s) => !protectedIds.has(s.id) && !touched.has(s.id) && predicate(s));
  const done = [];

  // 1. RG-04 — enseignant (Dr. Benali, présent dans les deux départements).
  const mathBenali = sessions.filter((s) => s.departmentId === "dep-math" && s.teacherId === "t-1");
  for (const s of pick((x) => x.teacherId === "t-1" && x.type === "CM")) {
    if (tryMove(s, mathBenali.map((m) => ({ day: m.day, slot: m.slot })), "RG-04", "enseignant")) {
      touched.add(s.id);
      done.push("RG-04");
      break;
    }
  }
  // 2. RG-05 — salle déjà occupée.
  outer: for (const s of pick((x) => x.type === "TD")) {
    for (const other of info.filter((o) => o.type === "TD" && o.id !== s.id && o.sectionId === null && o.groupId !== s.groupId)) {
      if (tryMove(s, [{ day: other.day, slot: other.slot, roomId: other.roomId }], "RG-05", "salle")) {
        touched.add(s.id);
        touched.add(other.id);
        done.push("RG-05");
        break outer;
      }
    }
  }
  // 3. RG-06 — groupe : un TD placé pendant le CM de sa section.
  outer3: for (const s of pick((x) => x.type === "TD" && x.groupId)) {
    const sectionId = list("studyGroups").find((g) => g.id === s.groupId)?.sectionId;
    for (const cm of info.filter((c) => c.type === "CM" && c.sectionId === sectionId)) {
      if (tryMove(s, [{ day: cm.day, slot: cm.slot }], "RG-06", "groupe")) {
        touched.add(s.id);
        touched.add(cm.id);
        done.push("RG-06");
        break outer3;
      }
    }
  }
  // 4. RG-07 — capacité : TD de 30 étudiants dans la Salle TD 05 (25 places).
  for (const s of pick((x) => x.type === "TD")) {
    if (tryMove(s, [{ roomId: "r-td-05" }, ...allSlots.map((p) => ({ ...p, roomId: "r-td-05" }))], "RG-07", "capacite")) {
      touched.add(s.id);
      done.push("RG-07 capacité");
      break;
    }
  }
  // 5. RG-07 — type : TP placé dans une salle de TD.
  outer5: for (const s of pick((x) => x.type === "TP")) {
    for (const roomId of ["r-td-02", "r-td-01", "r-td-03"]) {
      if (tryMove(s, [{ roomId }, ...allSlots.map((p) => ({ ...p, roomId }))], "RG-07", "type")) {
        touched.add(s.id);
        done.push("RG-07 type");
        break outer5;
      }
    }
  }
  if (done.length !== 5) throw new Error(`Kit : conflits injectés incomplets (${done.join(", ")})`);
}

/* ------------------------------ Dettes RG-21 -------------------------------- */

function buildDebts(students, sessions) {
  const clash = (debtCourse, debtGroup, homeGroup) =>
    sessions.some((d) => d.courseId === debtCourse && groupIdsOf(d).includes(debtGroup) &&
      sessions.some((h) => groupIdsOf(h).includes(homeGroup) && h.day === d.day && h.slot === d.slot));
  const stu = (m) => students.find((s) => s.matricule === m);
  const debts = [];
  // 1. Dette qui chevauche une séance du groupe d'origine (SI G1 → BDD, un groupe ISIL).
  const d1 = ["grp-isil-2", "grp-isil-3", "grp-isil-1"].find((g) => clash("c-bdd", g, "grp-si-1"));
  if (!d1) throw new Error("Kit : aucune dette en chevauchement trouvée.");
  debts.push({ id: "debt-1", studentId: stu("DEBT-2026-01").id, courseId: "c-bdd", groupId: d1, choices: {} });
  // 2. et 3. Dettes sans chevauchement (première combinaison matière × groupe libre).
  const firstFree = (courses, groupsList, home) => {
    for (const courseId of courses) {
      for (const groupId of groupsList) {
        if (!clash(courseId, groupId, home)) return { courseId, groupId };
      }
    }
    return null;
  };
  const d2 = firstFree(["c-gl", "c-ang", "c-bdd"], ["grp-isil-3", "grp-isil-2", "grp-isil-1"], "grp-si-2");
  const d3 = firstFree(["c-ro", "c-prob", "c-an"], ["grp-ma-1", "grp-ma-2", "grp-ma-3"], "grp-mf-2");
  if (!d2 || !d3) throw new Error("Kit : dettes sans chevauchement introuvables.");
  debts.push({ id: "debt-2", studentId: stu("202331050211").id, ...d2, choices: {} });
  debts.push({ id: "debt-3", studentId: stu("202331050311").id, ...d3, choices: {} });
  return debts;
}

/* ------------------------------ Historique d'appels ------------------------ */

function buildHistory(cleanSessions, students, debts, semesterStart) {
  const random = rng(42);
  const dated = [];
  const absences = [];
  const perCourse = new Map();
  const byMatricule = new Map(students.map((s) => [s.matricule, s]));
  const scenarioIds = new Set(NAMED_STUDENTS.filter((s) => s.role !== "debt2" && s.role !== "debt3").map((s) => `stu-${s.matricule}`));
  const plan = {
    a4: { course: "c-gl", types: { TD: 4 } },
    a5: { course: "c-gl", types: { TD: 5 } },
    a6: { course: "c-gl", types: { TD: 6 } },
    a7nc: { course: "c-ang", types: { TD: 7 } },
    a6cm: { course: "c-gl", types: { CM: 3, TD: 3 } },
  };
  const scenarioDone = new Map();
  let n = 1;
  const sorted = [...cleanSessions].sort((a, b) => a.day.localeCompare(b.day));
  const occurrences = [];
  for (const session of sorted) {
    for (const date of datesFor(session, semesterStart, HISTORY_END)) occurrences.push({ session, date });
  }
  occurrences.sort((a, b) => a.date.localeCompare(b.date) || a.session.slot - b.session.slot);

  for (const { session, date } of occurrences) {
    const times = datedTimes(session.departmentId, session.slot, date);
    const id = `hist-${String(n).padStart(4, "0")}`;
    n += 1;
    const groups = groupIdsOf(session);
    const enrolled = [
      ...students.filter((s) => groups.includes(s.groupId)),
      ...debts
        .filter((d) => d.courseId === session.courseId && groups.includes(d.groupId))
        .map((d) => students.find((s) => s.id === d.studentId)),
    ];
    const absentIds = [];
    for (const student of enrolled) {
      const role = NAMED_STUDENTS.find((s) => `stu-${s.matricule}` === student.id)?.role;
      const target = plan[role];
      if (target && target.course === session.courseId) {
        const key = `${student.id}|${session.type}`;
        const doneCount = scenarioDone.get(key) ?? 0;
        if (doneCount < (target.types[session.type] ?? 0)) {
          scenarioDone.set(key, doneCount + 1);
          absentIds.push(student.id);
        }
        continue;
      }
      if (scenarioIds.has(student.id)) continue;
      const key = `${student.id}|${session.courseId}`;
      if ((perCourse.get(key) ?? 0) >= 2) continue;
      if (random() < 0.03) {
        perCourse.set(key, (perCourse.get(key) ?? 0) + 1);
        absentIds.push(student.id);
      }
    }
    dated.push({
      id,
      templateId: null,
      historique: true,
      departmentId: session.departmentId,
      courseId: session.courseId,
      type: session.type,
      sectionId: session.sectionId,
      groupId: session.groupId,
      teacherId: session.teacherId,
      roomId: session.roomId,
      day: session.day,
      slot: session.slot,
      date,
      start: times.start,
      end: times.end,
      grid: times.kind,
      status: "effectuee",
      enrolledCount: enrolled.length,
      rollCall: { openedAt: `${date}T${times.start}:00`, closedAt: `${date}T${times.end}:00`, closedBy: session.teacherId },
    });
    for (const studentId of absentIds) {
      absences.push({
        id: `sab-${absences.length + 1}`,
        studentId,
        departmentId: session.departmentId,
        courseId: session.courseId,
        type: session.type,
        datedSessionId: id,
        date,
        status: "non_justifiee",
        justificationId: null,
      });
    }
  }
  for (const [role, target] of Object.entries(plan)) {
    const named = NAMED_STUDENTS.find((s) => s.role === role);
    for (const [type, count] of Object.entries(target.types)) {
      const got = scenarioDone.get(`stu-${named.matricule}|${type}`) ?? 0;
      if (got !== count) throw new Error(`Kit : historique ${role} ${type} = ${got} au lieu de ${count}`);
    }
  }
  void byMatricule;
  return { dated, absences };
}

/* ------------------------------ Comptes de démo ---------------------------- */

function upsertUser(matricule, patch, passwordHash) {
  const existing = find("users", (u) => u.matricule === matricule);
  if (existing) return update("users", existing.id, patch);
  return insert("users", { id: `usr-${matricule}`, matricule, passwordHash, ...patch });
}

function linkAccounts(students) {
  const passwordHash = bcrypt.hashSync(DEMO_PASSWORD, 10);
  TEACHERS.filter((t) => t.matricule).forEach((t) =>
    upsertUser(t.matricule, {
      role: "A2",
      profile: "Enseignant",
      name: t.name,
      teacherId: t.id,
      departmentId: t.departmentIds[0],
      departmentIds: t.departmentIds,
      facultyId: "fac-1",
      department: t.departmentIds.length > 1 ? "Informatique & Mathématiques" : t.departmentIds[0] === "dep-info" ? "Département d'Informatique" : "Département de Mathématiques",
      level: "Faculté des Sciences",
      email: t.email,
    }, passwordHash),
  );
  upsertUser("DEPT-2026-01", { role: "N1", profile: "Chef de département", name: "Pr. Karim Mansouri", departmentId: "dep-info", facultyId: "fac-1", department: "Département d'Informatique", level: "Département d'Informatique", email: "karim.mansouri@univ-annaba.dz" }, passwordHash);
  upsertUser("DEPT-2026-02", { role: "N1", profile: "Chef de département", name: "Pr. Leila Benmoussa", departmentId: "dep-math", facultyId: "fac-1", department: "Département de Mathématiques", level: "Département de Mathématiques", promo: "", group: "", specialty: "Mathématiques", email: "leila.benmoussa@univ-annaba.dz" }, passwordHash);
  upsertUser("FAC-2026-01", { role: "N2", profile: "Doyen", facultyId: "fac-1", department: "Faculté des Sciences", level: "Faculté des Sciences" }, passwordHash);
  upsertUser("REC-2026-01", { role: "N3", profile: "Recteur" }, passwordHash);
  upsertUser("ATS-2026-01", { role: "A3", profile: "Personnel ATS", name: "M. Hocine Ziani", facultyId: "fac-1", departmentId: "dep-info", department: "Département d'Informatique", level: "Support logistique", promo: "", group: "", specialty: "", email: "hocine.ziani@univ-annaba.dz" }, passwordHash);
  for (const named of NAMED_STUDENTS.filter((s) => ["202331045891", "202331045892", "DEBT-2026-01"].includes(s.matricule))) {
    const student = students.find((s) => s.matricule === named.matricule);
    const isDebt = named.matricule === "DEBT-2026-01";
    upsertUser(named.matricule, {
      role: "A1",
      profile: isDebt ? "Étudiant endetté" : "Étudiant",
      name: named.name,
      studentId: student.id,
      departmentId: student.departmentId,
      facultyId: "fac-1",
      department: "Département d'Informatique",
      specialty: isDebt ? "SI" : "ISIL",
      level: isDebt ? "L3 SI — Section A" : "L3 ISIL — Section A",
      ...(isDebt ? { promo: "Licence 3", group: "Groupe 1", email: "ilyes.boukhalfa@etu.univ-annaba.dz" } : {}),
    }, passwordHash);
  }
}

/* ------------------------------ Point d'entrée ----------------------------- */

export function seedR2Kit() {
  const { faculties, departments, sections, groups } = buildStructure();
  replaceCollection("faculties", faculties);
  replaceCollection("departments", departments);
  replaceCollection("specialties", SPECIALTIES);
  replaceCollection("sections", sections);
  replaceCollection("studyGroups", groups);
  const students = buildStudents(groups);
  replaceCollection("students", students);
  replaceCollection("teachers", TEACHERS);
  replaceCollection("courses", COURSES.map((c) => ({
    ...c,
    level: "Licence 3",
    weekly: { CM: 1, TD: 1, TP: 1, ...(c.weekly ?? {}) },
    absencesComptees: c.absencesComptees !== false,
  })));
  replaceCollection("classrooms", ROOMS.map(([id, code, type, capacity, building, equipment, status, note]) => ({
    id, code, type, capacity, building, equipment, facultyId: "fac-1",
    r13Status: status ?? "disponible", r13Note: note ?? "",
  })));
  replaceCollection("calendar", [{
    id: "calendar-current",
    year: "2026-2027",
    currentSemester: "S1",
    semesters: [
      { key: "S1", label: "Semestre 1", start: "2026-10-25", end: "2027-02-18" },
      { key: "S2", label: "Semestre 2", start: "2027-03-14", end: "2027-06-24" },
    ],
    holidays: [
      { date: "2026-11-01", label: "Anniversaire du déclenchement de la Révolution" },
      { date: "2026-11-02", label: "Pont du 1er Novembre (décision rectorale)" },
      { date: "2027-01-01", label: "Nouvel An" },
      { date: "2027-01-12", label: "Yennayer" },
    ],
    vacations: [{ label: "Vacances d'hiver", start: "2026-12-20", end: "2027-01-02" }],
    ramadan: { start: "2027-02-08", end: "2027-03-09" },
    emdPeriods: [{ semester: "S1", start: "2027-02-21", end: "2027-03-04" }],
    updatedBy: "REC-2026-01",
    updatedAt: "2026-09-15T09:00:00.000Z",
  }]);
  replaceCollection("deptSettings", ["dep-info", "dep-math"].map((departmentId) => ({
    id: `set-${departmentId}`,
    departmentId,
    gridNormal: DEFAULT_GRID,
    gridRamadan: null,
    countedCourses: Object.fromEntries(COURSES.filter((c) => c.departmentId === departmentId).map((c) => [c.id, c.absencesComptees !== false])),
    countCM: false,
    absenceThreshold: 5,
    weightTD: null,
    weightTP: null,
    referenceLoads: {},
    justificationDays: 3,
    callWindowMinutes: 15,
    teacherAbsenceDelayMinutes: 15,
  })));
  replaceCollection("roomAllocations", []);
  const campaigns = buildCampaigns();
  replaceCollection("campaigns", campaigns);
  const wishes = buildWishes();
  replaceCollection("wishes", wishes);
  replaceCollection("assignments", []);
  replaceCollection("exams", []);
  replaceCollection("presences", []);
  replaceCollection("justifications", []);
  replaceCollection("alertLog", []);

  // EDT de départ : placement propre (historique), puis 5 conflits injectés.
  const units = buildTemplateUnits(campaigns, wishes);
  replaceCollection("templateSessions", []);
  const placed = placeTemplate(units, list("classrooms"), students);
  const clean = placed.map((s) => ({ ...s }));
  replaceCollection("templateSessions", placed);
  // Attribution provisoire pour que le moteur vérifie les conflits injectés.
  replaceCollection("roomAllocations", Object.entries(SUGGESTED_ALLOCATION).flatMap(([departmentId, ids]) =>
    ids.map((roomId) => ({ id: `tmp-${roomId}`, roomId, departmentId, semester: "S1" }))));
  injectConflicts(placed);
  replaceCollection("roomAllocations", []);
  replaceCollection("templateSessions", placed.map(({ targetId, ...s }) => ({ ...s, updatedAt: "2026-11-28T08:00:00.000Z" })));

  const debts = buildDebts(students, placed);
  replaceCollection("debtEnrollments", debts);

  const { dated, absences } = buildHistory(clean, students, debts, "2026-10-25");
  replaceCollection("datedSessions", dated);
  replaceCollection("studentAbsences", absences);

  // Absences d'enseignants de l'historique (AE-05) : une confirmée à rattraper, une levée.
  const histZ = dated.find((d) => d.teacherId === "t-4" && d.date === "2026-11-18") ?? dated.find((d) => d.teacherId === "t-4");
  const histC = dated.find((d) => d.teacherId === "t-2" && d.date >= "2026-11-24") ?? dated.find((d) => d.teacherId === "t-2");
  const teacherAbsences = [];
  if (histZ) {
    histZ.status = "annulee";
    teacherAbsences.push({ id: "tab-1", datedSessionId: histZ.id, teacherId: "t-4", departmentId: histZ.departmentId, origin: "detectee", reason: "Aucun appel ouvert à +15 min", status: "confirmee", decidedBy: "DEPT-2026-01", decidedAt: `${histZ.date}T12:00:00.000Z`, regularization: null, makeup: { status: "a_rattraper" }, createdAt: `${histZ.date}T${histZ.start}:00` });
  }
  if (histC) {
    teacherAbsences.push({ id: "tab-2", datedSessionId: histC.id, teacherId: "t-2", departmentId: histC.departmentId, origin: "detectee", reason: "Aucun appel ouvert à +15 min", status: "levee", decidedBy: "DEPT-2026-01", decidedAt: `${histC.date}T12:00:00.000Z`, regularization: { reason: "Oubli d'appel : séance assurée, liste papier transmise.", at: `${histC.date}T11:00:00.000Z` }, makeup: null, createdAt: `${histC.date}T${histC.start}:00` });
  }
  replaceCollection("datedSessions", dated);
  replaceCollection("teacherAbsences", teacherAbsences);

  // Alertes déjà émises dans l'historique (préavis à 5, dépassement à 6).
  const alertLog = [
    { id: "alr-1", studentId: "stu-202331045891", courseId: "c-gl", kind: "preavis", threshold: 5, at: "2026-12-01T11:10:00.000Z" },
    { id: "alr-2", studentId: "stu-202331050106", courseId: "c-gl", kind: "preavis", threshold: 5, at: "2026-11-24T11:10:00.000Z" },
    { id: "alr-3", studentId: "stu-202331050106", courseId: "c-gl", kind: "depassement", threshold: 5, at: "2026-12-01T11:10:00.000Z" },
  ];
  replaceCollection("alertLog", alertLog);

  linkAccounts(students);
  const meta = find("meta", (m) => m.key === "r2Kit");
  if (meta) update("meta", meta.id, { value: KIT_VERSION });
  else insert("meta", { id: "meta-r2kit", key: "r2Kit", value: KIT_VERSION });
  const offset = find("meta", (m) => m.key === "r2ClockOffsetMs");
  if (offset) update("meta", offset.id, { value: 0 });
  return { students: students.length, sessions: placed.length, history: dated.length, absences: absences.length };
}

/** Installe le kit une fois (ou à chaque nouvelle version du kit). */
export function ensureR2Kit() {
  const meta = find("meta", (m) => m.key === "r2Kit");
  if (meta?.value === KIT_VERSION) return null;
  return seedR2Kit();
}

export { addDays };
