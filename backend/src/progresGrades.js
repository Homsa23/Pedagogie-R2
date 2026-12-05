/* -------------------------------------------------------------------------- */
/*  Notes PROGRES simulées (LECTURE SEULE)                                     */
/*  Les notes sont saisies exclusivement dans PROGRES : R2 ne fait que les     */
/*  afficher. Ce générateur déterministe produit un relevé réaliste par        */
/*  étudiant et par module (même algorithme que le frontend hors ligne).       */
/* -------------------------------------------------------------------------- */

export const PROGRES_MODULES = [
  { name: "Algorithmique", code: "INF 301", coefficient: 3, creditsMax: 6 },
  { name: "Bases de Données", code: "INF 302", coefficient: 3, creditsMax: 6 },
  { name: "Réseaux", code: "INF 303", coefficient: 3, creditsMax: 6 },
  { name: "Génie Logiciel", code: "INF 304", coefficient: 3, creditsMax: 6 },
  { name: "Anglais technique", code: "LNG 201", coefficient: 1, creditsMax: 3 },
  {
    name: "Communication professionnelle",
    code: "HUM 202",
    coefficient: 1,
    creditsMax: 3,
  },
];

function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Semestre d'automne de chaque année (L1 → S1, L2 → S3, L3 → S5, M1 → S1, M2 → S3).
const SEMESTERS = { "Licence 1": "S1", "Licence 2": "S3", "Licence 3": "S5", "Master 1": "S1", "Master 2": "S3" };
export function semesterOf(promo) {
  const key = Object.keys(SEMESTERS).find((name) => String(promo ?? "").startsWith(name));
  return key ? SEMESTERS[key] : "S5";
}

const clampNote = (value) => Math.min(20, Math.max(0, value));
const quarter = (value) => Math.round(clampNote(value) * 4) / 4;
const round2 = (value) => Math.round(value * 100) / 100;

/**
 * Modules du relevé d'un étudiant : ceux de sa promotion (référentiel des
 * modules), sinon les modules de Licence 3 Informatique.
 */
export function progresModulesFor(student, catalogue = []) {
  const own = catalogue.filter((mod) => mod.promo && mod.promo === student.promo);
  if (own.length === 0) return PROGRES_MODULES;
  return own.map((mod) => {
    const minor = /^(LNG|HUM)/.test(mod.code ?? "");
    return { name: mod.name, code: mod.code ?? mod.name, coefficient: minor ? 1 : 3, creditsMax: minor ? 3 : 6 };
  });
}

export function buildStudentGrades(student, modules = PROGRES_MODULES) {
  const random = seededRandom(hashString(`PROGRES|${student.matricule}`));
  const ability = 8 + random() * 8;

  return modules.map((module) => {
    const noteTd = quarter(ability + (random() - 0.5) * 6);
    let noteExamen = quarter(ability + (random() - 0.5) * 8 - 0.5);
    let moyenne = round2(noteTd * 0.4 + noteExamen * 0.6);
    let session = "Normale";

    if (moyenne < 10 && random() < 0.6) {
      session = "Rattrapage";
      noteExamen = quarter(noteExamen + 2 + random() * 4);
      moyenne = round2(noteTd * 0.4 + noteExamen * 0.6);
    }

    const statut = moyenne >= 10 ? "Admis" : "Ajourné";

    return {
      id: `grd-${student.matricule}-${module.code.replace(/\s+/g, "")}`,
      studentMatricule: student.matricule,
      studentName: student.name,
      group: student.group,
      promo: student.promo ?? "Licence 3",
      department: student.department ?? "Département Informatique",
      module: module.name,
      moduleCode: module.code,
      coefficient: module.coefficient,
      creditsMax: module.creditsMax,
      noteTd,
      noteExamen,
      moyenne,
      credits: statut === "Admis" ? module.creditsMax : 0,
      session,
      statut,
      semestre: semesterOf(student.promo),
      anneeUniversitaire: "2025-2026",
      source: "PROGRES",
    };
  });
}

export function buildGrades(students, catalogue = []) {
  return students.flatMap((student) => buildStudentGrades(student, progresModulesFor(student, catalogue)));
}
