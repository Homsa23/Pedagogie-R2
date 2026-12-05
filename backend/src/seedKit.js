import { find, insert, list, update } from "./db.js";
import { createNotification, frDate, slotRangeLabel } from "./helpers.js";

/**
 * Jeu de démonstration du CDC (section 7, « kit fourni ») — ajouté une seule
 * fois, sur une base neuve comme sur une base existante :
 *  - 2e département (Mathématiques) avec son chef, ses étudiants et son EDT ;
 *  - 1 enseignant permanent qui intervient dans les deux départements ;
 *  - 3 étudiants endettés (RG-21), dont 1 dont la dette chevauche une séance ;
 *  - 1 matière non comptée pour les absences (RG-11) ;
 *  - historique d'appels sur 6 semaines : 4, 5 et 6 absences en TD dans une
 *    même matière comptée, 7 dans la matière non comptée, et 6 dont 3 en CM.
 */
export const KIT_MARKER = "cdcKitSeeded";

const INFO = "Département Informatique";
const MATH = "Département Mathématiques";
const MATH_PROMO = "Licence 3 Mathématiques";

const NEW_TEACHERS = [
  ["ENS-2026-11", "Dr. Karima Saidi", "enseignant11@univ.dz"],
  ["ENS-2026-12", "M. Hakim Ferhat", "enseignant12@univ.dz"],
];

const MATH_STUDENTS = [
  ["202331047001", "Brahimi Rayan", "Groupe 1"],
  ["202331047002", "Guerfi Meriem", "Groupe 1"],
  ["202331047003", "Hamdani Islam", "Groupe 1"],
  ["202331047004", "Lahlou Imene", "Groupe 1"],
  ["202331047005", "Mokrani Aymen", "Groupe 1"],
  ["202331047006", "Nedjar Chaima", "Groupe 1"],
  ["202331047007", "Ouchene Bilal", "Groupe 2"],
  ["202331047008", "Rezig Yousra", "Groupe 2"],
  ["202331047009", "Sahraoui Amine", "Groupe 2"],
  ["202331047010", "Tebboune Lydia", "Groupe 2"],
  ["202331047011", "Yahiaoui Fares", "Groupe 2"],
  ["202331047012", "Zitouni Asma", "Groupe 2"],
];

const MATH_MODULES = [
  ["mod-m1", "MAT 301", "Analyse numérique", 54, 18, ["CM", "TD"]],
  ["mod-m2", "MAT 302", "Algèbre linéaire", 45, 15, ["CM", "TD"]],
  ["mod-m3", "MAT 303", "Probabilités et statistiques", 45, 15, ["TD", "TP"]],
];

// Séances de la semaine type (aucun conflit avec l'EDT de Licence 3 Informatique).
const KIT_SESSIONS = [
  // Mathématiques — Pr. Yacine Boudjema enseigne aussi en Informatique (Réseaux).
  ["ses-m1", MATH_PROMO, "dimanche", "08:00", "Analyse numérique", "CM", "Tous les groupes", "Amphi B", "Dr. Karima Saidi"],
  ["ses-m2", MATH_PROMO, "dimanche", "11:00", "Analyse numérique", "TD", "Groupe 1", "Salle A-05", "Dr. Karima Saidi"],
  ["ses-m3", MATH_PROMO, "lundi", "11:00", "Algèbre linéaire", "CM", "Tous les groupes", "Amphi A", "Pr. Yacine Boudjema"],
  ["ses-m4", MATH_PROMO, "mardi", "09:30", "Algèbre linéaire", "TD", "Groupe 2", "Salle A-12", "Pr. Yacine Boudjema"],
  ["ses-m5", MATH_PROMO, "mercredi", "13:00", "Probabilités et statistiques", "TD", "Groupe 1", "Salle C-03", "M. Hakim Ferhat"],
  ["ses-m6", MATH_PROMO, "jeudi", "11:00", "Probabilités et statistiques", "TP", "Groupe 2", "Labo C-05", "M. Hakim Ferhat"],
  // Licence 2 Informatique : groupes des dettes (RG-21).
  ["ses-l2-1", "Licence 2", "dimanche", "09:30", "Structures de données", "TD", "Groupe 1", "Salle A-12", "Mme Lila Zerrouki"],
  ["ses-l2-2", "Licence 2", "mardi", "13:00", "Systèmes d'information", "TD", "Groupe 2", "Salle B-06", "Mme Sarah Ouali"],
  ["ses-l2-3", "Licence 2", "jeudi", "14:30", "Logique mathématique", "TD", "Groupe 1", "Salle A-12", "M. Mehdi Khelifi"],
];

// Étudiants endettés : inscrits individuellement à une matière d'un autre groupe.
const DEBTS = [
  // La dette de Cherif Salima (dimanche 09:30) chevauche son TD d'Algorithmique (ses-2).
  ["202331045912", { module: "Structures de données", promo: "Licence 2", group: "Groupe 1", sessionId: "ses-l2-1" }],
  ["202331046003", { module: "Systèmes d'information", promo: "Licence 2", group: "Groupe 2", sessionId: "ses-l2-2" }],
  ["202331046009", { module: "Logique mathématique", promo: "Licence 2", group: "Groupe 1", sessionId: "ses-l2-3" }],
];

/** Historique d'appels (6 semaines avant le 05/12/2026). */
const HISTORY = [
  // Réseaux, TD du mercredi (ses-12) — matière comptée.
  ["202331045923", "Khelifi Mehdi", "ses-12", ["2026-10-28", "2026-11-04", "2026-11-11", "2026-11-18"]],
  ["202331045934", "Mansouri Nadia", "ses-12", ["2026-10-28", "2026-11-04", "2026-11-11", "2026-11-18", "2026-11-25"]],
  ["202331045945", "Zerrouki Lila", "ses-12", ["2026-10-28", "2026-11-04", "2026-11-11", "2026-11-18", "2026-11-25", "2026-12-02"]],
  // Communication professionnelle, TD du jeudi (ses-17) — matière non comptée.
  ["202331045967", "Boudjema Yacine", "ses-17", ["2026-10-22", "2026-10-29", "2026-11-05", "2026-11-12", "2026-11-19", "2026-11-26", "2026-12-03"]],
  // Réseaux : 3 TD (ses-12) + 3 CM (ses-5, lundi).
  ["202331045978", "Ouali Sarah", "ses-12", ["2026-10-28", "2026-11-04", "2026-11-11"]],
  ["202331045978", "Ouali Sarah", "ses-5", ["2026-11-02", "2026-11-09", "2026-11-16"]],
];

export function ensureCdcKit(passwordHash) {
  if (find("meta", (item) => item.key === KIT_MARKER)) return null;

  // Départements des niveaux existants (Informatique) + niveau de Mathématiques.
  list("levels").forEach((level) => {
    if (!level.department) update("levels", level.id, { department: INFO });
  });
  if (!find("levels", (item) => item.name === MATH_PROMO)) {
    insert("levels", {
      id: "lvl-math-l3",
      name: MATH_PROMO,
      department: MATH,
      groups: ["Groupe 1", "Groupe 2"],
      modules: MATH_MODULES.map(([, , name]) => name),
      status: "brouillon",
    });
  }

  MATH_MODULES.forEach(([id, code, name, hours, totalSessions, types]) => {
    if (!find("modules", (item) => item.name === name)) {
      insert("modules", { id, code, name, specialty: "Mathématiques", promo: MATH_PROMO, hours, totalSessions, types });
    }
  });
  // RG-11 : une matière non comptée pour les absences (toutes cochées par défaut).
  const nonCounted = find("modules", (item) => item.name === "Communication professionnelle");
  if (nonCounted) update("modules", nonCounted.id, { countsAbsences: false });

  // Chef du département de Mathématiques.
  const mathDept = find("departments", (item) => item.name === MATH);
  if (mathDept) update("departments", mathDept.id, { head: "Pr. Leila Hamdi" });
  if (!find("users", (item) => item.matricule === "DEPT-2026-02")) {
    insert("users", {
      id: "usr-DEPT-2026-02",
      matricule: "DEPT-2026-02",
      passwordHash,
      role: "N1",
      profile: "Chef de département",
      name: "Pr. Leila Hamdi",
      level: MATH,
      promo: "",
      group: "",
      department: MATH,
      specialty: "Mathématiques",
      email: "leila.hamdi@univ.dz",
    });
  }

  // Enseignant permanent intervenant dans les deux départements.
  const shared = find("users", (item) => item.matricule === "ENS-2026-05");
  if (shared) update("users", shared.id, { departments: [INFO, MATH] });
  NEW_TEACHERS.forEach(([matricule, name, email]) => {
    if (find("users", (item) => item.matricule === matricule)) return;
    insert("users", {
      id: `usr-${matricule}`,
      matricule,
      passwordHash,
      role: "A2",
      profile: "Enseignant",
      name,
      level: MATH,
      promo: MATH_PROMO,
      group: "Tous les groupes",
      department: MATH,
      specialty: "Mathématiques",
      email,
    });
  });

  MATH_STUDENTS.forEach(([matricule, name, group], index) => {
    if (find("users", (item) => item.matricule === matricule)) return;
    insert("users", {
      id: `usr-${matricule}`,
      matricule,
      passwordHash,
      role: "A1",
      profile: "Étudiant",
      name,
      level: `${MATH_PROMO}`,
      promo: MATH_PROMO,
      group,
      department: MATH,
      specialty: "Mathématiques",
      email: `${matricule}@etu.univ.dz`,
      studentNumber: 100 + index,
    });
  });

  KIT_SESSIONS.forEach(([id, promo, day, slot, module, type, group, room, teacher]) => {
    if (find("sessions", (item) => item.id === id)) return;
    insert("sessions", { id, promo, day, slot, module, type, group, room, teacher, status: "brouillon" });
  });

  DEBTS.forEach(([matricule, debt]) => {
    const student = find("users", (item) => item.matricule === matricule);
    if (!student) return;
    const debts = student.debts ?? [];
    if (debts.some((item) => item.module === debt.module)) return;
    update("users", student.id, { indebted: true, debts: [...debts, { ...debt, chosenSessionId: null }] });
  });

  HISTORY.forEach(([matricule, name, sessionId, dates]) => {
    const session = find("sessions", (item) => item.id === sessionId);
    if (!session) return;
    dates.forEach((iso) => {
      const id = `abs-kit-${matricule}-${sessionId}-${iso}`;
      if (find("absences", (item) => item.id === id)) return;
      insert("absences", {
        id,
        studentMatricule: matricule,
        studentName: name,
        group: session.group,
        promo: session.promo,
        module: session.module,
        type: session.type,
        sessionId,
        date: frDate(new Date(`${iso}T12:00:00`)),
        isoDate: iso,
        slot: slotRangeLabel(session.slot),
        status: "non_justifiee",
        justificatif: null,
        createdAt: new Date(`${iso}T18:00:00`).toISOString(),
      });
    });
  });

  // Historique RG-12 déjà notifié : préavis de Mansouri Nadia (5e absence),
  // préavis puis alerte de Zerrouki Lila (6e) — la prochaine clôture n'en renvoie pas.
  [
    ["202331045934", "Mansouri Nadia", ["preavis"]],
    ["202331045945", "Zerrouki Lila", ["preavis", "alerte"]],
  ].forEach(([matricule, name, kinds]) => {
    kinds.forEach((kind) => {
      if (find("absenceNotices", (item) => item.matricule === matricule && item.module === "Réseaux" && item.kind === kind)) return;
      insert("absenceNotices", { matricule, module: "Réseaux", kind, count: kind === "preavis" ? 5 : 6, createdAt: new Date().toISOString() });
    });
    if (kinds.includes("alerte")) {
      createNotification({
        targetRoles: ["A1", "N1"],
        targetDepartment: INFO,
        targetMatricule: matricule,
        targetTab: "absences",
        targetId: matricule,
        title: "Seuil d'absences dépassé (Réseaux)",
        message: `${name} a 6 absences non justifiées en Réseaux (seuil : 5).`,
      });
    } else {
      createNotification({
        targetRoles: ["A1"],
        targetMatricule: matricule,
        targetTab: "absences",
        targetId: matricule,
        title: "Préavis : seuil d'absences atteint (Réseaux)",
        message: "Vous avez 5 absences non justifiées en Réseaux, soit le maximum autorisé (5). Une absence de plus déclenchera une alerte au chef de département.",
      });
    }
  });

  insert("meta", { id: "meta-cdc-kit", key: KIT_MARKER, value: new Date().toISOString() });
  return "jeu de démonstration du CDC (2e département, endettés, historique d'appels)";
}

/* ------------------------------------------------------------------------ */
/*  Étudiants de test supplémentaires (Licence 2 Informatique) + relevés     */
/* ------------------------------------------------------------------------ */
export const STUDENT_KIT_MARKER = "studentKitSeeded";

const L2_STUDENTS = [
  ["202431048001", "Aouadi Yasmine", "Groupe 1"],
  ["202431048002", "Belhadj Karim", "Groupe 1"],
  ["202431048003", "Chikhi Amel", "Groupe 1"],
  ["202431048004", "Djebbar Walid", "Groupe 1"],
  ["202431048005", "Ferhani Sonia", "Groupe 1"],
  ["202431048006", "Ghezali Nassim", "Groupe 1"],
  ["202431048007", "Hadjadj Rania", "Groupe 1"],
  ["202431048008", "Kaci Mourad", "Groupe 1"],
  ["202431048009", "Larbi Ines", "Groupe 2"],
  ["202431048010", "Meddah Sofiane", "Groupe 2"],
  ["202431048011", "Nouri Khadidja", "Groupe 2"],
  ["202431048012", "Oukaci Hamza", "Groupe 2"],
  ["202431048013", "Rahmani Dounia", "Groupe 2"],
  ["202431048014", "Saidani Adel", "Groupe 2"],
  ["202431048015", "Taleb Selma", "Groupe 2"],
  ["202431048016", "Ziani Anis", "Groupe 2"],
];

// Compléments de l'EDT de Licence 2 (sans conflit avec les autres niveaux).
const L2_SESSIONS = [
  ["ses-l2-4", "Licence 2", "lundi", "13:00", "Structures de données", "CM", "Tous les groupes", "Amphi A", "Mme Lila Zerrouki"],
  ["ses-l2-5", "Licence 2", "mercredi", "11:00", "Systèmes d'information", "TD", "Groupe 1", "Salle B-04", "Mme Sarah Ouali"],
  ["ses-l2-6", "Licence 2", "dimanche", "13:00", "Logique mathématique", "TD", "Groupe 2", "Salle C-03", "M. Mehdi Khelifi"],
];

// Quelques absences récentes (assiduité variée pour les statistiques).
const L2_HISTORY = [
  ["202431048002", "ses-l2-1", ["2026-11-15", "2026-11-22"]],
  ["202431048004", "ses-l2-1", ["2026-11-29"]],
  ["202431048006", "ses-l2-1", ["2026-11-15", "2026-11-22", "2026-11-29"]],
  ["202431048010", "ses-l2-2", ["2026-11-17", "2026-11-24"]],
  ["202431048013", "ses-l2-2", ["2026-12-01"]],
  ["202431048016", "ses-l2-2", ["2026-11-17", "2026-11-24", "2026-12-01"]],
];

export function ensureStudentKit(passwordHash, buildGradesFor) {
  if (find("meta", (item) => item.key === STUDENT_KIT_MARKER)) return null;

  L2_STUDENTS.forEach(([matricule, name, group], index) => {
    if (find("users", (item) => item.matricule === matricule)) return;
    insert("users", {
      id: `usr-${matricule}`,
      matricule,
      passwordHash,
      role: "A1",
      profile: "Étudiant",
      name,
      level: "Licence 2 — Informatique",
      promo: "Licence 2",
      group,
      department: INFO,
      specialty: "Informatique",
      email: `${matricule}@etu.univ.dz`,
      studentNumber: 200 + index,
    });
  });

  L2_SESSIONS.forEach(([id, promo, day, slot, module, type, group, room, teacher]) => {
    if (find("sessions", (item) => item.id === id)) return;
    insert("sessions", { id, promo, day, slot, module, type, group, room, teacher, status: "brouillon" });
  });

  L2_HISTORY.forEach(([matricule, sessionId, dates]) => {
    const student = find("users", (item) => item.matricule === matricule);
    const session = find("sessions", (item) => item.id === sessionId);
    if (!student || !session) return;
    dates.forEach((iso) => {
      const id = `abs-kit-${matricule}-${sessionId}-${iso}`;
      if (find("absences", (item) => item.id === id)) return;
      insert("absences", {
        id,
        studentMatricule: matricule,
        studentName: student.name,
        group: session.group,
        promo: session.promo,
        module: session.module,
        type: session.type,
        sessionId,
        date: frDate(new Date(`${iso}T12:00:00`)),
        isoDate: iso,
        slot: slotRangeLabel(session.slot),
        status: "non_justifiee",
        justificatif: null,
        createdAt: new Date(`${iso}T18:00:00`).toISOString(),
      });
    });
  });

  // Relevés PROGRES (lecture seule) des étudiants qui n'en ont pas encore,
  // avec les modules de leur propre promotion.
  const graded = new Set(list("grades").map((item) => item.studentMatricule));
  const missing = list("users").filter((item) => item.role === "A1" && !graded.has(item.matricule));
  buildGradesFor(missing).forEach((grade) => {
    if (!find("grades", (item) => item.id === grade.id)) insert("grades", grade);
  });

  insert("meta", { id: "meta-student-kit", key: STUDENT_KIT_MARKER, value: new Date().toISOString() });
  return `${L2_STUDENTS.length} étudiants de Licence 2 et relevés PROGRES de ${missing.length} étudiant(s)`;
}
