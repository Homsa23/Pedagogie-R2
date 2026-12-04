/* -------------------------------------------------------------------------- */
/*  M0 — Besoins, vœux et proposition d'affectation (V-04)                     */
/* -------------------------------------------------------------------------- */

import { list } from "../db.js";
import { groupsOfSection, ref } from "./engine.js";

/** Sections d'une matière (la spécialité porte ses sections). */
export function sectionsOfCourse(course) {
  return list("sections").filter((s) => s.specialtyId === course.specialtyId);
}

export function groupsOfCourse(course) {
  return sectionsOfCourse(course).flatMap((s) => groupsOfSection(s.id));
}

/**
 * Déplie les besoins d'une campagne en unités d'affectation :
 * CM → une unité par section, TD/TP → une unité par groupe.
 */
export function expandNeeds(campaign) {
  const units = [];
  for (const need of campaign.needs ?? []) {
    const course = ref.course(need.courseId);
    if (!course) continue;
    const targets =
      need.type === "CM"
        ? sectionsOfCourse(course).map((s) => ({ id: s.id, kind: "section" }))
        : groupsOfCourse(course).map((g) => ({ id: g.id, kind: "group" }));
    targets.slice(0, Number(need.count) || 0).forEach((target) => {
      units.push({
        courseId: course.id,
        type: need.type,
        targetId: target.id,
        targetKind: target.kind,
        weekly: Number(course.weekly?.[need.type] ?? 1),
      });
    });
  }
  return units;
}

export function unitKey(unit) {
  return `${unit.courseId}|${unit.type}|${unit.targetId}`;
}

/**
 * Proposition automatique : privilégie les premiers choix et équilibre les
 * charges. Les besoins sans aucun vœu restent « non couverts » (vacataires).
 */
export function proposeAssignments(campaign, wishes) {
  const units = expandNeeds(campaign);
  const submitted = wishes.filter((w) => w.campaignId === campaign.id && w.submittedAt);
  const candidatesOf = (unit) =>
    submitted
      .map((wish) => {
        const choice = wish.choices.find((c) => c.courseId === unit.courseId && c.type === unit.type);
        return choice ? { teacherId: wish.teacherId, rank: Number(choice.rank) } : null;
      })
      .filter(Boolean);

  const ordered = units
    .map((unit, index) => ({ unit, index, candidates: candidatesOf(unit) }))
    .sort((a, b) => a.candidates.length - b.candidates.length || a.index - b.index);

  const load = new Map();
  const assignments = [];
  const uncovered = [];
  for (const { unit, candidates } of ordered) {
    if (candidates.length === 0) {
      uncovered.push(unit);
      continue;
    }
    const best = [...candidates].sort((a, b) => {
      const score = (c) => c.rank * 2 + (load.get(c.teacherId) ?? 0);
      return score(a) - score(b) || a.teacherId.localeCompare(b.teacherId);
    })[0];
    load.set(best.teacherId, (load.get(best.teacherId) ?? 0) + unit.weekly);
    assignments.push({ ...unit, teacherId: best.teacherId, origin: "voeu", rank: best.rank });
  }
  return { units, assignments, uncovered };
}

/** Couverture : chaque unité est couverte ou signalée « non couverte » (V-04). */
export function coverage(campaign) {
  const units = expandNeeds(campaign);
  const active = list("assignments").filter((a) => a.campaignId === campaign.id && a.status !== "annulee");
  return units.map((unit) => {
    const assignment = active.find((a) => unitKey(a) === unitKey(unit)) ?? null;
    return { ...unit, assignment, covered: Boolean(assignment) };
  });
}
