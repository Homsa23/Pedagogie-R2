import { find } from "./db.js";
import { sameDepartment } from "./helpers.js";

/**
 * Isolement par département (RG-03, matrice RBAC) : un chef de département (N1)
 * ne voit et ne modifie que les niveaux, séances, absences et demandes des
 * spécialités de son département. N2 (faculté) et N3 (rectorat) voient tout.
 */
export const DEFAULT_DEPARTMENT = "Département Informatique";

export function departmentOfPromo(promo) {
  return find("levels", (item) => item.name === promo)?.department ?? DEFAULT_DEPARTMENT;
}

export function departmentOfStudent(matricule) {
  const student = find("users", (item) => item.matricule === matricule);
  return student?.promo ? departmentOfPromo(student.promo) : student?.department ?? DEFAULT_DEPARTMENT;
}

/** Départements où intervient un utilisateur (un enseignant peut en avoir deux). */
export function userDepartments(user) {
  return [...new Set([...(user?.departments ?? []), user?.department].filter(Boolean))];
}

/** Vrai si l'utilisateur n'est pas N1, ou si la promo relève de son département. */
export function ownsPromo(user, promo) {
  if (user?.role !== "N1") return true;
  return sameDepartment(user.department, departmentOfPromo(promo));
}

export function ownsStudent(user, matricule) {
  if (user?.role !== "N1") return true;
  return sameDepartment(user.department, departmentOfStudent(matricule));
}

/** Filtre une liste d'objets portant une promo (séances, absences, demandes…). */
export function scopeByPromo(user, items, promoOf = (item) => item.promo) {
  return user?.role === "N1" ? items.filter((item) => ownsPromo(user, promoOf(item))) : items;
}

export const OUT_OF_DEPARTMENT = "Accès refusé : cette ressource relève d'un autre département.";
