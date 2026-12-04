/* -------------------------------------------------------------------------- */
/*  Moteur métier R2 Pédagogie — CDC v2.0                                      */
/*  Fonctions pures (sauf lecture du store) : grilles horaires, conflits       */
/*  RG-04 à RG-08, propositions E-04, séances datées RG-20, charges RG-15/18,  */
/*  compteurs d'absences RG-11/12.                                            */
/* -------------------------------------------------------------------------- */

import { find, list } from "../db.js";

export const WEEK_DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi"]; // RG-01
const JS_DAY = { dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4 };

export const DEFAULT_GRID = {
  slots: [
    { n: 1, start: "08:00", end: "09:30" },
    { n: 2, start: "09:40", end: "11:10" },
    { n: 3, start: "11:20", end: "12:50" },
    { n: 4, start: "13:00", end: "14:30" },
    { n: 5, start: "14:40", end: "16:10" },
    { n: 6, start: "16:20", end: "17:50" },
  ],
  pause: { start: "12:50", duration: 10 },
};

/* ------------------------------ Horloge ----------------------------------- */

/** Horloge de démonstration : décalage persistant (bouton « avancer l'horloge »). */
export function clockOffsetMs() {
  return Number(find("meta", (item) => item.key === "r2ClockOffsetMs")?.value ?? 0);
}

export function now() {
  return new Date(Date.now() + clockOffsetMs());
}

/* ------------------------------ Outils ------------------------------------ */

export function toMinutes(hhmm) {
  const [h, m] = String(hhmm).split(":").map(Number);
  return h * 60 + m;
}

export function fromMinutes(total) {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function isoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseDate(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, days) {
  const date = parseDate(iso);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

export function dayNameOf(iso) {
  return Object.keys(JS_DAY).find((key) => JS_DAY[key] === parseDate(iso).getDay()) ?? null;
}

function inRange(iso, range) {
  return range && iso >= range.start && iso <= range.end;
}

/* ------------------------------ Référentiel -------------------------------- */

export const ref = {
  department: (id) => find("departments", (d) => d.id === id),
  group: (id) => find("studyGroups", (g) => g.id === id),
  section: (id) => find("sections", (s) => s.id === id),
  specialty: (id) => find("specialties", (s) => s.id === id),
  course: (id) => find("courses", (c) => c.id === id),
  teacher: (id) => find("teachers", (t) => t.id === id),
  room: (id) => find("classrooms", (r) => r.id === id),
  student: (id) => find("students", (s) => s.id === id),
};

export function settingsOf(departmentId) {
  return find("deptSettings", (s) => s.departmentId === departmentId);
}

export function calendar() {
  return find("calendar", (c) => c.id === "calendar-current");
}

export function gridOf(departmentId, kind = "normale") {
  const settings = settingsOf(departmentId);
  if (kind === "ramadan" && settings?.gridRamadan?.slots?.length) return settings.gridRamadan;
  return settings?.gridNormal ?? DEFAULT_GRID;
}

export function slotTimes(departmentId, slot, kind = "normale") {
  const grid = gridOf(departmentId, kind);
  return grid.slots.find((item) => item.n === Number(slot)) ?? null;
}

/** E-00 / RG-02 : créneaux qui se chevauchent ou chevauchent la pause → refus. */
export function validateGrid(grid) {
  const errors = [];
  const slots = Array.isArray(grid?.slots) ? grid.slots : [];
  if (slots.length === 0) errors.push("La grille doit contenir au moins un créneau.");
  const intervals = slots.map((slot, index) => {
    const start = toMinutes(slot.start);
    const end = toMinutes(slot.end);
    if (!/^\d{2}:\d{2}$/.test(slot.start ?? "") || !/^\d{2}:\d{2}$/.test(slot.end ?? "")) {
      errors.push(`Créneau ${index + 1} : horaires invalides (format HH:MM).`);
    } else if (end <= start) {
      errors.push(`Créneau ${index + 1} : la fin doit suivre le début.`);
    }
    return { n: index + 1, start, end };
  });
  for (let i = 0; i < intervals.length; i += 1) {
    for (let j = i + 1; j < intervals.length; j += 1) {
      const a = intervals[i];
      const b = intervals[j];
      if (a.start < b.end && b.start < a.end) {
        errors.push(`Le créneau ${a.n} chevauche le créneau ${b.n}.`);
      }
    }
  }
  if (grid?.pause?.start) {
    const ps = toMinutes(grid.pause.start);
    const pe = ps + Number(grid.pause.duration || 0);
    intervals.forEach((slot) => {
      if (slot.start < pe && ps < slot.end) {
        errors.push(`Le créneau ${slot.n} chevauche la pause (${grid.pause.start}, ${grid.pause.duration} min).`);
      }
    });
  }
  return errors;
}

export function normalizeGrid(grid) {
  return {
    slots: [...grid.slots]
      .map((slot) => ({ start: slot.start, end: slot.end }))
      .sort((a, b) => toMinutes(a.start) - toMinutes(b.start))
      .map((slot, index) => ({ n: index + 1, ...slot })),
    pause: grid.pause?.start
      ? { start: grid.pause.start, duration: Number(grid.pause.duration || 0) }
      : null,
  };
}

/* ------------------------------ Effectifs ---------------------------------- */

export function groupsOfSection(sectionId) {
  return list("studyGroups").filter((g) => g.sectionId === sectionId);
}

export function studentsOfGroup(groupId) {
  return list("students").filter((s) => s.groupId === groupId);
}

/** Groupes touchés par une séance : CM/EMD de section = tous ses groupes (RG-06). */
export function groupIdsOf(session) {
  if (session.groupId) return [session.groupId];
  if (session.sectionId) return groupsOfSection(session.sectionId).map((g) => g.id);
  return [];
}

export function cohortSize(session) {
  if (session.groupId) return studentsOfGroup(session.groupId).length;
  return groupsOfSection(session.sectionId).reduce(
    (sum, g) => sum + studentsOfGroup(g.id).length,
    0,
  );
}

export function targetLabel(session) {
  if (session.groupId) {
    const group = ref.group(session.groupId);
    const section = group && ref.section(group.sectionId);
    return `${section?.label ?? ""} · ${group?.name ?? ""}`.trim();
  }
  return ref.section(session.sectionId)?.label ?? "—";
}

export function describeSession(session) {
  const course = ref.course(session.courseId);
  const teacher = ref.teacher(session.teacherId);
  const room = ref.room(session.roomId);
  return `${course?.name ?? "?"} ${session.type} (${targetLabel(session)}) — ${session.day} créneau ${session.slot}, ${room?.code ?? "?"}, ${teacher?.name ?? "?"}`;
}

/* ------------------------------ Salles ------------------------------------- */

const ROOM_TYPES_FOR = {
  CM: ["amphi", "grande"],
  EMD: ["amphi", "grande", "td"],
  TD: ["td"],
  TP: ["tp", "labo"],
};

export function roomTypeAccepts(sessionType, roomType) {
  return (ROOM_TYPES_FOR[sessionType] ?? []).includes(roomType);
}

export function semesterKey() {
  return calendar()?.currentSemester ?? "S1";
}

export function allocatedRoomIds(departmentId, semester = semesterKey()) {
  return list("roomAllocations")
    .filter((a) => a.departmentId === departmentId && a.semester === semester)
    .map((a) => a.roomId);
}

/** Mock R13 : statut de disponibilité d'une salle (E-06). */
export function r13Status(room) {
  return room?.r13Status === "maintenance"
    ? { available: false, status: "maintenance", note: room.r13Note || "Indisponibilité signalée par R13" }
    : { available: true, status: "disponible" };
}

/* ------------------------------ Conflits ----------------------------------- */

/** Séances « vivantes » de la faculté (tous départements) pour un même jour/créneau. */
function weeklyPool(excludeId) {
  return list("templateSessions").filter((s) => s.id !== excludeId && s.status !== "supprimee");
}

/**
 * E-02 : contrôle bloquant RG-04 à RG-07 (+ R13 / E-06).
 * Retourne la liste des conflits : { rule, resource, message, existing }.
 */
export function blockingConflicts(candidate, { pool } = {}) {
  const conflicts = [];
  const room = ref.room(candidate.roomId);
  const others = (pool ?? weeklyPool(candidate.id)).filter(
    (s) => s.id !== candidate.id && s.day === candidate.day && Number(s.slot) === Number(candidate.slot),
  );
  const candidateGroups = groupIdsOf(candidate);

  // RG-04 : enseignant déjà pris (tous départements confondus).
  const teacherClash = others.find((s) => s.teacherId && s.teacherId === candidate.teacherId);
  if (teacherClash) {
    const teacher = ref.teacher(candidate.teacherId);
    conflicts.push({
      rule: "RG-04",
      kind: "enseignant",
      resource: teacher?.name ?? candidate.teacherId,
      existing: teacherClash.id,
      existingLabel: describeSession(teacherClash),
      message: `RG-04 — Conflit enseignant : ${teacher?.name} a déjà une séance sur ce créneau (${describeSession(teacherClash)}${teacherClash.departmentId !== candidate.departmentId ? `, ${ref.department(teacherClash.departmentId)?.short ?? "autre département"}` : ""}).`,
    });
  }

  // RG-05 : salle attribuée, libre sur toute la faculté, non signalée par R13.
  if (!room) {
    conflicts.push({ rule: "RG-05", kind: "salle", resource: candidate.roomId, message: "RG-05 — Salle introuvable." });
  } else {
    if (!allocatedRoomIds(candidate.departmentId).includes(room.id)) {
      conflicts.push({
        rule: "RG-05",
        kind: "salle",
        resource: room.code,
        message: `RG-05 — ${room.code} n'est pas attribuée à votre département pour ce semestre.`,
      });
    }
    const status = r13Status(room);
    if (!status.available) {
      conflicts.push({
        rule: "RG-05",
        kind: "r13",
        resource: room.code,
        message: `RG-05 / R13 — ${room.code} est en maintenance (${status.note}).`,
      });
    }
    const roomClash = others.find((s) => s.roomId === room.id);
    if (roomClash) {
      conflicts.push({
        rule: "RG-05",
        kind: "salle",
        resource: room.code,
        existing: roomClash.id,
        existingLabel: describeSession(roomClash),
        message: `RG-05 — Conflit salle : ${room.code} accueille déjà ${describeSession(roomClash)}.`,
      });
    }
  }

  // RG-06 : groupe pris ; un CM/EMD de section bloque tous ses groupes.
  const groupClash = others.find((s) => groupIdsOf(s).some((g) => candidateGroups.includes(g)));
  if (groupClash) {
    conflicts.push({
      rule: "RG-06",
      kind: "groupe",
      resource: targetLabel(candidate),
      existing: groupClash.id,
      existingLabel: describeSession(groupClash),
      message: `RG-06 — Conflit groupe : ${targetLabel(candidate)} a déjà ${describeSession(groupClash)}.`,
    });
  }

  // RG-07 : capacité et type de salle.
  if (room) {
    const size = cohortSize(candidate);
    if (size > room.capacity) {
      conflicts.push({
        rule: "RG-07",
        kind: "capacite",
        resource: room.code,
        message: `RG-07 — Capacité insuffisante : ${size} étudiants pour ${room.code} (${room.capacity} places).`,
      });
    }
    if (!roomTypeAccepts(candidate.type, room.type)) {
      conflicts.push({
        rule: "RG-07",
        kind: "type",
        resource: room.code,
        message: `RG-07 — Type de salle incompatible : ${candidate.type} dans ${room.code} (${ROOM_LABEL[room.type] ?? room.type}).`,
      });
    }
  }
  return conflicts;
}

export const ROOM_LABEL = {
  amphi: "amphithéâtre",
  grande: "grande salle",
  td: "salle de TD",
  tp: "salle de TP",
  labo: "laboratoire",
};

/** Étudiants endettés qui ont une séance en chevauchement (RG-21). */
export function debtOverlaps(candidate, pool) {
  const sessions = pool ?? weeklyPool(candidate.id);
  const sameSlot = sessions.filter(
    (s) => s.id !== candidate.id && s.day === candidate.day && Number(s.slot) === Number(candidate.slot),
  );
  const candidateGroups = groupIdsOf(candidate);
  const affected = [];
  for (const debt of list("debtEnrollments")) {
    const student = ref.student(debt.studentId);
    if (!student) continue;
    const debtGroups = [debt.groupId];
    const candidateIsDebt =
      candidate.courseId === debt.courseId && candidateGroups.some((g) => debtGroups.includes(g));
    const candidateIsHome = candidateGroups.includes(student.groupId);
    if (!candidateIsDebt && !candidateIsHome) continue;
    const clash = sameSlot.find((s) => {
      const groups = groupIdsOf(s);
      return candidateIsDebt
        ? groups.includes(student.groupId)
        : s.courseId === debt.courseId && groups.some((g) => debtGroups.includes(g));
    });
    if (clash) {
      affected.push({ studentId: student.id, name: student.name, matricule: student.matricule, debtId: debt.id, clash: clash.id });
    }
  }
  return affected;
}

/** E-03 / RG-08 : avertissements non bloquants. */
export function warnings(candidate, { pool } = {}) {
  const sessions = pool ?? weeklyPool(candidate.id);
  const out = [];
  const sameDay = sessions.filter((s) => s.id !== candidate.id && s.day === candidate.day);
  const teacherDay = sameDay.filter((s) => s.teacherId === candidate.teacherId).length + 1;
  if (teacherDay > 4) {
    out.push({ rule: "RG-08", message: `RG-08 — ${ref.teacher(candidate.teacherId)?.name} aurait ${teacherDay} séances le ${candidate.day} (plus de 4).` });
  }
  for (const groupId of groupIdsOf(candidate)) {
    const count = sameDay.filter((s) => groupIdsOf(s).includes(groupId)).length + 1;
    if (count > 5) {
      out.push({ rule: "RG-08", message: `RG-08 — ${targetLabel({ groupId })} aurait ${count} séances le ${candidate.day} (plus de 5).` });
      break;
    }
  }
  const wish = list("wishes").find((w) => w.teacherId === candidate.teacherId && w.submittedAt);
  if (wish?.unavailableSlots?.some((u) => u.day === candidate.day && Number(u.slot) === Number(candidate.slot))) {
    out.push({ rule: "RG-08", message: `RG-08 — Créneau déclaré indisponible par ${ref.teacher(candidate.teacherId)?.name} dans sa fiche de vœux.` });
  }
  const debts = debtOverlaps(candidate, sessions);
  if (debts.length > 0) {
    out.push({
      rule: "RG-21",
      message: `RG-08 / RG-21 — Chevauchement pour ${debts.length} étudiant(s) endetté(s) : ${debts.map((d) => d.name).join(", ")}.`,
      debtStudents: debts,
    });
  }
  return out;
}

/** V-07 : l'enseignant doit être affecté à ce (module, type, section/groupe). */
export function assignmentCheck(candidate) {
  const teacher = ref.teacher(candidate.teacherId);
  if (!teacher) return "Enseignant introuvable.";
  const target = candidate.groupId ?? candidate.sectionId;
  const ok = list("assignments").some(
    (a) =>
      a.teacherId === candidate.teacherId &&
      a.courseId === candidate.courseId &&
      a.type === candidate.type &&
      a.targetId === target &&
      a.status !== "annulee",
  );
  return ok
    ? null
    : `V-07 — ${teacher.name} n'est pas affecté(e) à ${ref.course(candidate.courseId)?.name} ${candidate.type} (${targetLabel(candidate)}). Seuls les enseignants affectés lors de M0 peuvent être placés.`;
}

/* ------------------------------ Propositions E-04 -------------------------- */

/**
 * Au moins 3 propositions sans conflit quand elles existent :
 *   1. même trio enseignant-groupe-salle sur un autre créneau (préférés d'abord) ;
 *   2. autre salle attribuée, libre, de capacité et de type convenables, même créneau.
 */
export function proposals(candidate, limit = 6) {
  const out = [];
  const seen = new Set();
  const add = (patch, reason) => {
    const next = { ...candidate, ...patch };
    const key = `${next.day}|${next.slot}|${next.roomId}`;
    if (seen.has(key)) return;
    if (blockingConflicts(next).length > 0) return;
    seen.add(key);
    out.push({ day: next.day, slot: Number(next.slot), roomId: next.roomId, roomCode: ref.room(next.roomId)?.code, reason });
  };

  const rooms = allocatedRoomIds(candidate.departmentId)
    .map((id) => ref.room(id))
    .filter((room) => room && roomTypeAccepts(candidate.type, room.type) && room.capacity >= cohortSize(candidate) && r13Status(room).available)
    .sort((a, b) => a.capacity - b.capacity);

  // Salles libres sur le même créneau.
  for (const room of rooms) {
    if (out.length >= limit) break;
    if (room.id !== candidate.roomId) add({ roomId: room.id }, `Même créneau, salle ${room.code} (${room.capacity} places)`);
  }

  const grid = gridOf(candidate.departmentId);
  const wish = list("wishes").find((w) => w.teacherId === candidate.teacherId);
  const preferred = (wish?.preferredSlots ?? []).map((p) => `${p.day}|${p.slot}`);
  const slots = WEEK_DAYS.flatMap((day) => grid.slots.map((s) => ({ day, slot: s.n })))
    .filter((s) => !(s.day === candidate.day && s.slot === Number(candidate.slot)))
    .sort((a, b) => Number(!preferred.includes(`${a.day}|${a.slot}`)) - Number(!preferred.includes(`${b.day}|${b.slot}`)));

  const roomCandidates = [ref.room(candidate.roomId), ...rooms].filter(Boolean);
  for (const s of slots) {
    if (out.length >= limit) break;
    for (const room of roomCandidates) {
      const before = out.length;
      add(
        { day: s.day, slot: s.slot, roomId: room.id },
        `${s.day} créneau ${s.slot}${preferred.includes(`${s.day}|${s.slot}`) ? " (créneau préféré)" : ""}, ${room.code}`,
      );
      if (out.length > before) break;
    }
  }
  return out.slice(0, limit);
}

/* ------------------------------ Rapport E-05 ------------------------------- */

export function conflictReport(departmentId) {
  const sessions = list("templateSessions").filter((s) => s.departmentId === departmentId && s.status !== "supprimee");
  const blocking = [];
  const warns = [];
  const seenPairs = new Set();
  for (const session of sessions) {
    for (const conflict of blockingConflicts(session)) {
      const key = conflict.existing
        ? `${conflict.rule}|${conflict.kind}|${[session.id, conflict.existing].sort().join("|")}`
        : `${conflict.rule}|${conflict.kind}|${session.id}`;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      blocking.push({ sessionId: session.id, sessionLabel: describeSession(session), ...conflict });
    }
    for (const warning of warnings(session)) {
      warns.push({ sessionId: session.id, sessionLabel: describeSession(session), ...warning });
    }
  }
  const uniqueWarnings = [];
  const seenW = new Set();
  for (const w of warns) {
    const key = w.message;
    if (seenW.has(key)) continue;
    seenW.add(key);
    uniqueWarnings.push(w);
  }
  return { total: sessions.length, blocking, warnings: uniqueWarnings };
}

/* ------------------------------ Séances datées RG-20 ----------------------- */

export function isTeachingDay(iso) {
  const cal = calendar();
  if (!cal) return { ok: true };
  const holiday = (cal.holidays ?? []).find((h) => h.date === iso);
  if (holiday) return { ok: false, reason: `Jour férié : ${holiday.label}` };
  const vacation = (cal.vacations ?? []).find((v) => inRange(iso, v));
  if (vacation) return { ok: false, reason: `Vacances : ${vacation.label}` };
  return { ok: true };
}

export function isRamadan(iso) {
  return inRange(iso, calendar()?.ramadan);
}

export function semesterRange(key = semesterKey()) {
  return calendar()?.semesters?.find((s) => s.key === key) ?? null;
}

/** Génère les dates d'une séance type sur la période [from, to]. */
export function datesFor(templateSession, from, to) {
  const out = [];
  let cursor = from;
  while (dayNameOf(cursor) !== templateSession.day && cursor <= to) cursor = addDays(cursor, 1);
  for (; cursor <= to; cursor = addDays(cursor, 7)) {
    if (!isTeachingDay(cursor).ok) continue;
    out.push(cursor);
  }
  return out;
}

export function datedTimes(departmentId, slot, iso) {
  const kind = isRamadan(iso) && settingsOf(departmentId)?.gridRamadan?.slots?.length ? "ramadan" : "normale";
  const times = slotTimes(departmentId, slot, kind) ?? slotTimes(departmentId, slot, "normale");
  return { kind, start: times?.start ?? "08:00", end: times?.end ?? "09:30" };
}

export function sessionStartDate(dated) {
  const [h, m] = dated.start.split(":").map(Number);
  const date = parseDate(dated.date);
  date.setHours(h, m, 0, 0);
  return date;
}

/* ------------------------------ Charges RG-15 / RG-18 ---------------------- */

export function teacherLoad(teacherId, departmentId = null) {
  const items = list("assignments").filter(
    (a) => a.teacherId === teacherId && a.status !== "annulee" && (!departmentId || a.departmentId === departmentId),
  );
  const counts = { CM: 0, TD: 0, TP: 0 };
  items.forEach((a) => {
    counts[a.type] = (counts[a.type] ?? 0) + Number(a.weekly ?? 1);
  });
  const teacher = ref.teacher(teacherId);
  const settings = settingsOf(departmentId ?? teacher?.departmentIds?.[0]);
  const wTd = Number(settings?.weightTD ?? 1);
  const wTp = Number(settings?.weightTP ?? 1);
  const hours = Math.round((counts.CM + counts.TD * wTd + counts.TP * wTp) * 1.5 * 100) / 100;
  const reference = settings?.referenceLoads?.[teacher?.grade] ?? null;
  let status = "non_defini";
  if (teacher?.type === "vacataire") status = "vacataire";
  else if (reference !== null && reference !== undefined && reference !== "") {
    const ref_ = Number(reference);
    status = hours < ref_ ? "sous_charge" : hours > ref_ ? "surcharge" : "equilibre";
  }
  return {
    teacherId,
    counts,
    weightTD: settings?.weightTD ?? null,
    weightTP: settings?.weightTP ?? null,
    weightsSet: settings?.weightTD != null && settings?.weightTP != null,
    hours,
    reference: reference === undefined || reference === "" ? null : reference,
    delta: reference == null || reference === "" ? null : Math.round((hours - Number(reference)) * 100) / 100,
    status,
  };
}

/* ------------------------------ Absences RG-11 / RG-12 --------------------- */

export function isCounted(departmentId, courseId, type) {
  const settings = settingsOf(departmentId);
  const course = ref.course(courseId);
  const courseCounted = settings?.countedCourses?.[courseId] ?? course?.absencesComptees ?? true;
  if (!courseCounted) return false;
  if (type === "CM" && !settings?.countCM) return false;
  return true;
}

/** P-04 : compteur par étudiant et par matière (justifiées / non justifiées / comptées). */
export function studentCounters(studentId) {
  const student = ref.student(studentId);
  if (!student) return [];
  const absences = list("studentAbsences").filter((a) => a.studentId === studentId);
  const byCourse = new Map();
  for (const absence of absences) {
    const entry = byCourse.get(absence.courseId) ?? {
      courseId: absence.courseId,
      courseName: ref.course(absence.courseId)?.name ?? absence.courseId,
      departmentId: absence.departmentId,
      total: 0,
      justified: 0,
      unjustified: 0,
      counted: 0,
      byType: { CM: 0, TD: 0, TP: 0 },
    };
    entry.total += 1;
    entry.byType[absence.type] = (entry.byType[absence.type] ?? 0) + 1;
    if (absence.status === "justifiee") entry.justified += 1;
    else {
      entry.unjustified += 1;
      if (isCounted(absence.departmentId, absence.courseId, absence.type)) entry.counted += 1;
    }
    byCourse.set(absence.courseId, entry);
  }
  const threshold = Number(settingsOf(student.departmentId)?.absenceThreshold ?? 5);
  return [...byCourse.values()].map((entry) => ({
    ...entry,
    courseCounted: isCounted(entry.departmentId, entry.courseId, "TD"),
    threshold,
    state: entry.counted > threshold ? "depasse" : entry.counted === threshold ? "preavis" : "normal",
  }));
}

/** TB-01 : étudiants au-delà du seuil dans une matière comptée. */
export function studentsBeyondThreshold(departmentId) {
  const ids = new Set(
    list("studentAbsences").filter((a) => a.departmentId === departmentId).map((a) => a.studentId),
  );
  const out = [];
  for (const id of ids) {
    for (const counter of studentCounters(id)) {
      if (counter.departmentId === departmentId && counter.state === "depasse") {
        const student = ref.student(id);
        out.push({
          studentId: id,
          name: student?.name,
          matricule: student?.matricule,
          group: targetLabel({ groupId: student?.groupId }),
          courseId: counter.courseId,
          courseName: counter.courseName,
          counted: counter.counted,
          threshold: counter.threshold,
        });
      }
    }
  }
  return out.sort((a, b) => b.counted - a.counted);
}

/** RG-13 : 3 jours ouvrés (dimanche–jeudi) après la séance. */
export function justificationDeadline(sessionDateIso, days = 3) {
  let cursor = sessionDateIso;
  let remaining = days;
  while (remaining > 0) {
    cursor = addDays(cursor, 1);
    if (WEEK_DAYS.includes(dayNameOf(cursor)) && isTeachingDay(cursor).ok) remaining -= 1;
  }
  return cursor;
}
