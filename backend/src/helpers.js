import { find, insert, list } from "./db.js";
import { isSectionWide, sessionConflict } from "./analytics.js";

export const DAY_LABELS = {
  dimanche: "dimanche",
  lundi: "lundi",
  mardi: "mardi",
  mercredi: "mercredi",
  jeudi: "jeudi",
  vendredi: "vendredi",
  samedi: "samedi",
};

export const SLOT_RANGES = {
  "08:00": "08:00 – 09:30",
  "09:30": "09:30 – 11:00",
  "11:00": "11:00 – 12:30",
  "13:00": "13:00 – 14:30",
  "14:30": "14:30 – 16:00",
  "16:00": "16:00 – 17:30",
};

export function slotRangeLabel(slot) {
  return SLOT_RANGES[slot] ?? slot;
}

export function dayLabel(day) {
  return DAY_LABELS[day] ?? day;
}

export function frTimestamp(date = new Date()) {
  const months = [
    "janv.", "févr.", "mars", "avr.", "mai", "juin",
    "juil.", "août", "sept.", "oct.", "nov.", "déc.",
  ];
  const day = String(date.getDate()).padStart(2, "0");
  const month = months[date.getMonth()];
  const year = date.getFullYear();
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${day} ${month} ${year} · ${hours}:${minutes}`;
}

export function frDate(date = new Date()) {
  const months = [
    "janv.", "févr.", "mars", "avr.", "mai", "juin",
    "juil.", "août", "sept.", "oct.", "nov.", "déc.",
  ];
  return `${String(date.getDate()).padStart(2, "0")} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

/**
 * Comparaison tolérante des intitulés de département : « Département
 * d'Informatique », « Département Informatique » et « Informatique »
 * désignent le même département (accents, articles et casse ignorés).
 */
const DEPARTMENT_STOP_WORDS = new Set(["departement", "dept", "de", "des", "du", "d", "la", "le", "l"]);

export function departmentKey(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !DEPARTMENT_STOP_WORDS.has(word))
    .join("");
}

export function sameDepartment(a, b) {
  return departmentKey(a) === departmentKey(b);
}

const FR_MONTHS = ["janv", "févr", "mars", "avr", "mai", "juin", "juil", "août", "sept", "oct", "nov", "déc"];

/** « 01 déc. 2026 » → « 2026-12-01 » (null si le format est inconnu). */
export function frDateToIso(value) {
  const match = /^(\d{1,2})\s+([a-zéû]+)\.?\s+(\d{4})$/i.exec(String(value ?? "").trim());
  if (!match) return null;
  const month = FR_MONTHS.indexOf(match[2].toLowerCase().replace(/\.$/, ""));
  if (month < 0) return null;
  return `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[1].padStart(2, "0")}`;
}

/**
 * Notification événementielle (N-01 / N-02).
 *  - targetRoles : rôles destinataires ;
 *  - targetMatricule : un étudiant précis (filtre A1) ;
 *  - recipientMatricule : une personne précise, quel que soit le rôle ;
 *  - targetPromo / targetGroup : restreint les A1 à une promo / un groupe ;
 *  - targetTeacher : restreint les A2 à un enseignant (matricule) ;
 *  - targetDepartment : restreint les N1 au chef de ce département ;
 *  - targetTab / targetId : lien profond ouvert au clic dans l'interface.
 */
export function createNotification({
  targetRoles,
  targetMatricule = null,
  recipientMatricule = null,
  targetPromo = null,
  targetGroup = null,
  targetTeacher = null,
  targetDepartment = null,
  targetTab = null,
  targetId = null,
  title,
  message,
}) {
  const now = new Date();
  return insert("notifications", {
    targetRoles,
    targetMatricule,
    recipientMatricule,
    targetPromo,
    targetGroup: targetGroup === "Tous les groupes" ? null : targetGroup,
    targetTeacher,
    targetDepartment,
    targetTab,
    targetId: targetId === null || targetId === undefined ? null : String(targetId),
    title,
    message,
    createdAt: frTimestamp(now),
    createdAtIso: now.toISOString(),
    readBy: [],
  });
}

/** Matricule d'un enseignant à partir de son nom (les séances stockent le nom). */
export function teacherMatriculeByName(name) {
  return find("users", (item) => item.role === "A2" && item.name === name)?.matricule ?? null;
}

/** Vrai si la notification est visible par l'utilisateur (même règle côté frontend). */
export function notificationVisibleTo(item, user) {
  if (!(item.targetRoles ?? []).includes(user.role)) return false;
  if (item.targetMatricule && user.role === "A1" && item.targetMatricule !== user.matricule) return false;
  if (item.recipientMatricule && item.recipientMatricule !== user.matricule) return false;
  if (user.role === "A1" && item.targetPromo && item.targetPromo !== user.promo) return false;
  if (user.role === "A1" && item.targetGroup && item.targetGroup !== user.group) return false;
  if (user.role === "A2" && item.targetTeacher && item.targetTeacher !== user.matricule) return false;
  // Un chef de département ne reçoit que les alertes de son département.
  if (user.role === "N1" && item.targetDepartment && !sameDepartment(item.targetDepartment, user.department)) return false;
  return true;
}

/** Effectif d'une séance (RG-07) : le groupe, ou toute la section pour un CM. */
export function sessionHeadcount(session) {
  const students = list("users").filter((item) => item.role === "A1" && (!session.promo || item.promo === session.promo));
  return (isSectionWide(session) ? students : students.filter((item) => item.group === session.group)).length || null;
}

/** Contrôles bloquants RG-04 à RG-07 + R13 (règles partagées avec le frontend, analytics.js). */
export function validateSessionCandidate(candidate, allSessions, rooms, options = {}) {
  return sessionConflict(candidate, allSessions, rooms, { headcountOf: sessionHeadcount, ...options });
}

export function canAccessResource(resource, user) {
  if (!user || user.role !== "A1") return true;
  const promoMatch =
    resource.promo === user.promo || resource.promo === "Toutes les promos";
  const groupMatch =
    resource.group === user.group || resource.group === "Tous les groupes";
  return promoMatch && groupMatch;
}

export function normalizeSize(bytes) {
  if (!bytes) return "—";
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
  }
  return `${Math.round(bytes / 1024)} Ko`;
}
