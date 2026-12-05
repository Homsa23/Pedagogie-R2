/**
 * Horloge métier du serveur : date du jour des appels et des absences.
 * Les tests peuvent la fixer (setClock) pour simuler plusieurs semaines
 * d'une même séance hebdomadaire ; les jetons QR gardent l'heure réelle.
 */
let fixed = null;

export function now() {
  return fixed === null ? new Date() : new Date(fixed);
}

export function setClock(value) {
  fixed = value ? new Date(value).getTime() : null;
}
