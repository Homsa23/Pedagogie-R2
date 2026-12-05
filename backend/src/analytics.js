/**
 * Indicateurs pédagogiques (rapports hebdomadaires, statistiques, PDF).
 * Fonctions pures, sans accès à la base : le backend leur passe les
 * collections, le frontend (Pedagogie-R2/src/analytics.js, copie identique)
 * les réutilise en mode hors ligne.
 */

export const SLOT_HOURS = 1.5;
export const WEEK_DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi"];
export const SLOT_IDS = ["08:00", "09:30", "11:00", "13:00", "14:30", "16:00"];
export const WEEKLY_SLOTS = WEEK_DAYS.length * SLOT_IDS.length; // 30 créneaux
export const WEEKLY_HOURS = WEEKLY_SLOTS * SLOT_HOURS; // 45 h
export const DEFAULT_WEIGHTS = { pondTD: 0.75, pondTP: 0.5 };
export const SESSION_TYPES = ["CM", "TD", "TP"];

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

export const round1 = (value) => Math.round((Number(value) || 0) * 10) / 10;
const pct = (part, total) => (total > 0 ? round1((part / total) * 100) : 0);

/* ------------------------------- Semaines -------------------------------- */

function parseIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ""));
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function toIso(date) {
  return date.toISOString().slice(0, 10);
}

/** Date locale (AAAA-MM-JJ) d'un objet Date. */
export function localIsoDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Dimanche (début de semaine universitaire) de la semaine contenant la date. */
export function weekStart(value = new Date()) {
  const date = value instanceof Date ? parseIsoDate(localIsoDate(value)) : parseIsoDate(value);
  if (!date) return weekStart(new Date());
  date.setUTCDate(date.getUTCDate() - date.getUTCDay());
  return toIso(date);
}

export function addDays(iso, days) {
  const date = parseIsoDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return toIso(date);
}

/** Dates (AAAA-MM-JJ) des jours ouvrés de la semaine. */
export function weekDates(start) {
  return Object.fromEntries(WEEK_DAYS.map((day, index) => [day, addDays(start, index)]));
}

export function frShortDate(iso) {
  const date = parseIsoDate(iso);
  if (!date) return iso ?? "";
  return `${String(date.getUTCDate()).padStart(2, "0")} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function weekLabel(start) {
  return `Semaine du ${frShortDate(start)} au ${frShortDate(addDays(start, 4))}`;
}

export function dayOfIso(iso) {
  const date = parseIsoDate(iso);
  return date ? ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"][date.getUTCDay()] : null;
}

/* ---------------------------- Volumes horaires --------------------------- */

export function weightsFrom(meta = []) {
  const read = (key, fallback) => {
    const entry = meta.find((item) => item.key === key);
    const value = Number(entry?.value);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return { pondTD: read("pondTD", DEFAULT_WEIGHTS.pondTD), pondTP: read("pondTP", DEFAULT_WEIGHTS.pondTP) };
}

/** Comptes CM / TD / TP, heures brutes et pondérées : (CM + TD×pondTD + TP×pondTP) × 1,5. */
export function breakdown(items, weights = DEFAULT_WEIGHTS) {
  const counts = { CM: 0, TD: 0, TP: 0 };
  items.forEach((item) => {
    const type = SESSION_TYPES.includes(item.type) ? item.type : "CM";
    counts[type] += 1;
  });
  const sessions = counts.CM + counts.TD + counts.TP;
  return {
    ...counts,
    sessions,
    rawHours: round1(sessions * SLOT_HOURS),
    weightedHours: round1((counts.CM + counts.TD * weights.pondTD + counts.TP * weights.pondTP) * SLOT_HOURS),
  };
}

function teacherList(teachers, sessions) {
  const map = new Map();
  teachers.forEach((item) => map.set(item.name, { name: item.name, matricule: item.matricule ?? null }));
  sessions.forEach((session) => {
    if (session.teacher && !map.has(session.teacher)) map.set(session.teacher, { name: session.teacher, matricule: null });
  });
  return [...map.values()];
}

/* ----------------------- Rapport hebdomadaire (N1) ----------------------- */

const ABSENT_STATUSES = new Set(["presumee", "confirmee"]);

/**
 * Activité et absences de chaque enseignant pour une semaine.
 * Enseigné = séances planifiées − absences (présumées / confirmées) + rattrapages validés.
 */
export function weeklyTeacherReport({
  week,
  sessions,
  teachers = [],
  teacherAbsences = [],
  makeups = [],
  weights = DEFAULT_WEIGHTS,
}) {
  const start = weekStart(week);
  const end = addDays(start, 4);
  const dates = weekDates(start);
  const inWeek = (iso) => iso >= start && iso <= end;
  const regular = sessions.filter((item) => WEEK_DAYS.includes(item.day) && item.status !== "rattrapage");

  const rows = teacherList(teachers, regular)
    .map((teacher) => {
      const planned = regular.filter((item) => item.teacher === teacher.name);
      const absences = teacherAbsences.filter(
        (item) =>
          inWeek(item.date) &&
          (item.teacherName === teacher.name || (teacher.matricule && item.teacherMatricule === teacher.matricule)),
      );
      const missed = absences.filter((item) => ABSENT_STATUSES.has(item.status));
      const missedIds = new Set(missed.map((item) => `${item.sessionId}:${item.date}`));
      const extra = makeups.filter(
        (item) => item.teacher === teacher.name && item.status === "approved" && inWeek(item.date),
      );
      const taughtSessions = [
        ...planned.filter((item) => !missedIds.has(`${item.id}:${dates[item.day]}`)),
        ...extra,
      ];

      const modules = new Map();
      taughtSessions.forEach((item) => {
        const entry = modules.get(item.module) ?? { module: item.module, groups: new Set(), CM: 0, TD: 0, TP: 0 };
        entry.groups.add(item.group);
        entry[SESSION_TYPES.includes(item.type) ? item.type : "CM"] += 1;
        modules.set(item.module, entry);
      });

      const absenceItems = absences
        .map((item) => ({
          id: item.id,
          date: item.date,
          day: item.day,
          slot: item.slot,
          module: item.module,
          group: item.group,
          type: item.type,
          source: item.source,
          status: item.status,
          makeUpStatus: item.makeUpStatus,
        }))
        .sort((a, b) => `${a.date}${a.slot}`.localeCompare(`${b.date}${b.slot}`));

      return {
        teacherMatricule: teacher.matricule,
        teacherName: teacher.name,
        modules: [...modules.values()].map((entry) => ({ ...entry, groups: [...entry.groups].sort() })),
        planned: breakdown(planned, weights),
        taught: breakdown(taughtSessions, weights),
        makeups: extra.length,
        absences: {
          count: missed.length,
          hours: round1(missed.length * SLOT_HOURS),
          presumed: absences.filter((item) => item.status === "presumee").length,
          confirmed: absences.filter((item) => item.status === "confirmee").length,
          lifted: absences.filter((item) => item.status === "levee").length,
          items: absenceItems,
        },
        toMakeUp: absenceItems.filter(
          (item) => ABSENT_STATUSES.has(item.status) && item.makeUpStatus !== "rattrapee",
        ),
        status: missed.length === 0 ? "complet" : "absences",
      };
    })
    .filter((row) => row.planned.sessions > 0 || row.absences.items.length > 0 || row.makeups > 0)
    .sort((a, b) => a.teacherName.localeCompare(b.teacherName));

  const sum = (key, sub) => round1(rows.reduce((total, row) => total + row[key][sub], 0));
  return {
    week: start,
    weekEnd: end,
    label: weekLabel(start),
    weights,
    teachers: rows,
    totals: {
      teachers: rows.length,
      CM: sum("taught", "CM"),
      TD: sum("taught", "TD"),
      TP: sum("taught", "TP"),
      sessions: sum("taught", "sessions"),
      rawHours: sum("taught", "rawHours"),
      weightedHours: sum("taught", "weightedHours"),
      absences: sum("absences", "count"),
      absenceHours: sum("absences", "hours"),
      toMakeUp: rows.reduce((total, row) => total + row.toMakeUp.length, 0),
    },
  };
}

/* -------------------- Volume horaire enseignant (PDF) -------------------- */

export function teacherLoad({
  sessions,
  teachers = [],
  teacherAbsences = [],
  makeups = [],
  weights = DEFAULT_WEIGHTS,
  weeks = 14,
  teacher = null,
}) {
  const regular = sessions.filter((item) => WEEK_DAYS.includes(item.day) && item.status !== "rattrapage");
  return teacherList(teachers, regular)
    .filter((item) => !teacher || item.name === teacher || item.matricule === teacher)
    .map((item) => {
      const weekly = breakdown(regular.filter((session) => session.teacher === item.name), weights);
      const missed = teacherAbsences.filter(
        (absence) =>
          (absence.teacherName === item.name || (item.matricule && absence.teacherMatricule === item.matricule)) &&
          ABSENT_STATUSES.has(absence.status),
      );
      const madeUp = makeups.filter((makeup) => makeup.teacher === item.name && makeup.status === "approved");
      const plannedRaw = round1(weekly.rawHours * weeks);
      const absenceHours = round1(missed.length * SLOT_HOURS);
      const makeupHours = round1(madeUp.length * SLOT_HOURS);
      return {
        teacherMatricule: item.matricule,
        teacherName: item.name,
        weeks,
        weekly,
        semester: {
          CM: weekly.CM * weeks,
          TD: weekly.TD * weeks,
          TP: weekly.TP * weeks,
          sessions: weekly.sessions * weeks,
          rawHours: plannedRaw,
          weightedHours: round1(weekly.weightedHours * weeks),
        },
        absenceSessions: missed.length,
        absenceHours,
        makeupHours,
        netHours: round1(plannedRaw - absenceHours + makeupHours),
      };
    })
    .filter((row) => row.weekly.sessions > 0 || row.absenceSessions > 0)
    .sort((a, b) => a.teacherName.localeCompare(b.teacherName));
}

/* ------------------------- Répartition des heures ------------------------ */

function shareRow(label, items, weights, extra = {}) {
  const b = breakdown(items, weights);
  const hours = (count) => round1(count * SLOT_HOURS);
  return {
    label,
    ...extra,
    CM: { sessions: b.CM, hours: hours(b.CM), pct: pct(b.CM, b.sessions) },
    TD: { sessions: b.TD, hours: hours(b.TD), pct: pct(b.TD, b.sessions) },
    TP: { sessions: b.TP, hours: hours(b.TP), pct: pct(b.TP, b.sessions) },
    sessions: b.sessions,
    rawHours: b.rawHours,
    weightedHours: b.weightedHours,
  };
}

export function hoursDistribution(sessions, modules = [], weights = DEFAULT_WEIGHTS) {
  const regular = sessions.filter((item) => WEEK_DAYS.includes(item.day) && item.status !== "rattrapage");
  const group = (keyOf) => {
    const map = new Map();
    regular.forEach((item) => {
      const key = keyOf(item);
      map.set(key, [...(map.get(key) ?? []), item]);
    });
    return map;
  };
  const byTeacher = [...group((item) => item.teacher)].map(([name, items]) => shareRow(name, items, weights));
  const byModule = [...group((item) => `${item.module}::${item.promo}`)].map(([key, items]) => {
    const [module, promo] = key.split("::");
    const meta = modules.find((entry) => entry.name === module);
    return shareRow(module, items, weights, { year: promo || meta?.promo || "", code: meta?.code ?? "" });
  });
  const byYear = [...group((item) => item.promo)].map(([year, items]) => shareRow(year, items, weights));
  const sortByHours = (a, b) => b.rawHours - a.rawHours || a.label.localeCompare(b.label);
  return {
    weights,
    totals: shareRow("Total", regular, weights),
    byTeacher: byTeacher.sort(sortByHours),
    byModule: byModule.sort(sortByHours),
    byYear: byYear.sort((a, b) => a.label.localeCompare(b.label)),
  };
}

/* ------------------------- Occupation des salles ------------------------- */

export function roomOccupancy(rooms, sessions) {
  // Semaine type uniquement : les rattrapages datés (séances uniques) n'occupent pas la salle chaque semaine.
  const regular = sessions.filter(
    (item) => WEEK_DAYS.includes(item.day) && SLOT_IDS.includes(item.slot) && item.status !== "rattrapage" && !item.date,
  );
  const rows = rooms.map((room) => {
    const reserved = new Map();
    regular
      .filter((item) => item.room === room.code)
      .forEach((item) => {
        const key = `${item.day}:${item.slot}`;
        if (!reserved.has(key)) reserved.set(key, { day: item.day, slot: item.slot, module: item.module, group: item.group, type: item.type });
      });
    const slots = [...reserved.values()].sort(
      (a, b) => WEEK_DAYS.indexOf(a.day) - WEEK_DAYS.indexOf(b.day) || a.slot.localeCompare(b.slot),
    );
    const maintenance = room.status === "maintenance";
    return {
      code: room.code,
      type: room.type,
      building: room.building ?? "",
      capacity: room.capacity ?? null,
      status: maintenance ? "maintenance" : "available",
      note: room.note ?? "",
      reservedSlots: slots.length,
      totalSlots: WEEKLY_SLOTS,
      reservedHours: round1(slots.length * SLOT_HOURS),
      availableHours: WEEKLY_HOURS,
      rate: pct(slots.length, WEEKLY_SLOTS),
      slots,
    };
  });
  const active = rows.filter((row) => row.status !== "maintenance");
  const reserved = active.reduce((total, row) => total + row.reservedSlots, 0);
  const available = active.length * WEEKLY_SLOTS;
  const byType = ["Amphi", "TD", "TP"].map((type) => {
    const items = active.filter((row) => row.type === type);
    const used = items.reduce((total, row) => total + row.reservedSlots, 0);
    return { type, rooms: items.length, reservedSlots: used, totalSlots: items.length * WEEKLY_SLOTS, rate: pct(used, items.length * WEEKLY_SLOTS) };
  });
  return {
    rooms: rows,
    byType,
    global: {
      rooms: rows.length,
      activeRooms: active.length,
      maintenanceRooms: rows.length - active.length,
      reservedSlots: reserved,
      availableSlots: available,
      reservedHours: round1(reserved * SLOT_HOURS),
      availableHours: round1(available * SLOT_HOURS),
      rate: pct(reserved, available),
    },
  };
}

/* --------------------------- Absentéisme moyen --------------------------- */

export function absenceStats({
  absences,
  modules,
  students,
  sessions,
  threshold = 5,
  countCmAbsences = false,
  teacherAbsences = [],
  weights = DEFAULT_WEIGHTS,
  weeks = 1,
}) {
  const isCountedForThreshold = (item) => {
    const mod = modules.find((entry) => entry.name === item.module);
    if (mod && mod.countsAbsences === false) return false;
    if (!countCmAbsences) {
      const type = item.type ?? sessions.find((s) => s.id === item.sessionId)?.type;
      if (type === "CM") return false;
    }
    return true;
  };
  const pairs = new Map();
  sessions
    .filter((item) => WEEK_DAYS.includes(item.day))
    .forEach((item) => pairs.set(`${item.module}::${item.promo}::${item.group}`, { module: item.module, promo: item.promo, group: item.group }));

  const rows = [...pairs.values()]
    .map((pair) => {
      const roster = students.filter((student) => student.group === pair.group && (!student.promo || student.promo === pair.promo));
      const meta = modules.find((item) => item.name === pair.module);
      const totalSessions = meta?.totalSessions ?? 12;
      const unjustified = absences.filter(
        (item) => item.module === pair.module && item.group === pair.group && item.status !== "justifiee",
      );
      const perStudent = new Map();
      unjustified
        .filter(isCountedForThreshold)
        .forEach((item) => perStudent.set(item.studentMatricule, (perStudent.get(item.studentMatricule) ?? 0) + 1));
      const avg = roster.length ? unjustified.length / roster.length : 0;
      return {
        module: pair.module,
        promo: pair.promo,
        group: pair.group,
        students: roster.length,
        totalSessions,
        unjustified: unjustified.length,
        avgPerStudent: round1(avg),
        rate: pct(avg, totalSessions),
        aboveThreshold: [...perStudent.values()].filter((count) => count > threshold).length, // RG-12 : au-delà du seuil
        exposure: roster.length * totalSessions,
      };
    })
    .sort((a, b) => a.module.localeCompare(b.module) || a.group.localeCompare(b.group));

  const aggregate = (keyOf) => {
    const map = new Map();
    rows.forEach((row) => {
      const key = keyOf(row);
      const entry = map.get(key) ?? { label: key, unjustified: 0, exposure: 0, students: 0, aboveThreshold: 0 };
      entry.unjustified += row.unjustified;
      entry.exposure += row.exposure;
      entry.students += row.students;
      entry.aboveThreshold += row.aboveThreshold;
      map.set(key, entry);
    });
    return [...map.values()].map(({ exposure, ...entry }) => ({ ...entry, rate: pct(entry.unjustified, exposure) }));
  };

  const totalUnjustified = rows.reduce((total, row) => total + row.unjustified, 0);
  const exposure = rows.reduce((total, row) => total + row.exposure, 0);
  const weekly = breakdown(sessions.filter((item) => WEEK_DAYS.includes(item.day) && item.status !== "rattrapage"), weights);
  const plannedTeacherSessions = weekly.sessions * weeks;
  const missedTeacher = teacherAbsences.filter((item) => ABSENT_STATUSES.has(item.status)).length;

  return {
    threshold,
    countCmAbsences,
    global: {
      rate: pct(totalUnjustified, exposure),
      unjustified: totalUnjustified,
      studentsAboveThreshold: new Set(
        absences
          .filter((item) => item.status !== "justifiee" && isCountedForThreshold(item))
          .map((item) => `${item.studentMatricule}::${item.module}`)
          .filter((key, _index, all) => all.filter((other) => other === key).length > threshold)
          .map((key) => key.split("::")[0]),
      ).size,
    },
    byModuleGroup: rows.map(({ exposure: _e, ...row }) => row),
    byModule: aggregate((row) => row.module),
    byGroup: aggregate((row) => `${row.promo} · ${row.group}`),
    teachers: {
      weeks,
      plannedSessions: plannedTeacherSessions,
      missedSessions: missedTeacher,
      missedHours: round1(missedTeacher * SLOT_HOURS),
      rate: pct(missedTeacher, plannedTeacherSessions),
    },
  };
}

/** Nombre de semaines écoulées depuis le début du semestre (borné 1 – 15). */
export function elapsedWeeks(semesterStart, now = new Date()) {
  const start = parseIsoDate(weekStart(semesterStart ?? "2026-09-20"));
  const current = parseIsoDate(weekStart(now));
  if (!start || !current) return 1;
  const weeks = Math.floor((current - start) / (7 * 86400000)) + 1;
  return Math.min(15, Math.max(1, weeks));
}

/* -------------------- Contrôles bloquants RG-04 à RG-07 -------------------- */

export const SECTION_WIDE_GROUP = "Tous les groupes";
/** RG-07 : CM → amphi ; TD → salle de TD ; TP → salle de TP ou laboratoire. */
export const ROOM_TYPES_FOR_SESSION = { CM: ["Amphi"], TD: ["TD"], TP: ["TP", "Labo"] };
const ROOM_TYPE_LABELS = { CM: "un amphi", TD: "une salle de TD", TP: "une salle de TP ou un laboratoire" };

/** RG-06 : un CM (ou une séance « Tous les groupes ») concerne toute la section. */
export function isSectionWide(session) {
  return session?.type === "CM" || session?.type === "EMD" || session?.group === SECTION_WIDE_GROUP;
}

function sharesStudents(a, b) {
  if (a.promo && b.promo && a.promo !== b.promo) return false;
  return a.group === b.group || isSectionWide(a) || isSectionWide(b);
}

/**
 * Premier conflit bloquant d'une séance candidate, ou { ok: true }.
 * Le message nomme la règle, la ressource et la séance déjà en place (E-02).
 *  - headcountOf(candidate) : effectif concerné (RG-07), null si inconnu ;
 *  - une séance datée (rattrapage) ne se heurte qu'aux séances de ce jour-là.
 */
export function sessionConflict(candidate, sessions, rooms, { headcountOf = () => null, allowSameGroup = false } = {}) {
  const room = rooms.find((item) => item.code === candidate.room);
  if (!room) return { ok: false, rule: "E-06", error: "Salle introuvable dans le référentiel R13." };
  if (room.status === "maintenance") {
    return { ok: false, rule: "E-06", error: `Refus R13 (E-06) : ${room.code} est marquée « Maintenance » (${room.note || "indisponible"}).` };
  }
  const allowed = ROOM_TYPES_FOR_SESSION[candidate.type];
  if (allowed && room.type && !allowed.includes(room.type)) {
    return {
      ok: false,
      rule: "RG-07",
      error: `Type de salle inadapté (RG-07) : un ${candidate.type} exige ${ROOM_TYPE_LABELS[candidate.type]} ; ${room.code} est de type ${room.type}.`,
    };
  }
  const headcount = headcountOf(candidate);
  if (headcount && room.capacity && headcount > room.capacity) {
    const who = isSectionWide(candidate) ? `la section ${candidate.promo ?? ""}`.trim() : candidate.group;
    return {
      ok: false,
      rule: "RG-07",
      error: `Capacité insuffisante (RG-07) : ${room.code} compte ${room.capacity} places pour ${headcount} étudiants (${who}).`,
    };
  }

  const when = `le ${candidate.day}${candidate.date ? ` ${candidate.date}` : ""} à ${candidate.slot}`;
  const describe = (item) => `${item.module} (${item.type ?? "—"} · ${item.group} · ${item.room} · ${item.teacher})`;
  const sameSlot = sessions.filter(
    (item) =>
      String(item.id) !== String(candidate.id ?? "__new__") &&
      item.day === candidate.day &&
      item.slot === candidate.slot &&
      (!candidate.date || !item.date || item.date === candidate.date),
  );
  const teacherClash = sameSlot.find((item) => item.teacher === candidate.teacher);
  if (teacherClash) {
    return { ok: false, rule: "RG-04", error: `Conflit enseignant (RG-04) : ${candidate.teacher} assure déjà ${describe(teacherClash)} ${when}.` };
  }
  const roomClash = sameSlot.find((item) => item.room === candidate.room);
  if (roomClash) {
    return { ok: false, rule: "RG-05", error: `Conflit salle (RG-05) : ${candidate.room} est déjà occupée par ${describe(roomClash)} ${when}.` };
  }
  const groupClash = allowSameGroup ? null : sameSlot.find((item) => sharesStudents(item, candidate));
  if (groupClash) {
    const scope = isSectionWide(candidate) || isSectionWide(groupClash)
      ? `la section ${candidate.promo ?? groupClash.promo} (un CM bloque tous ses groupes)`
      : candidate.group;
    return { ok: false, rule: "RG-06", error: `Conflit groupe (RG-06) : ${scope} a déjà ${describe(groupClash)} ${when}.` };
  }
  return { ok: true };
}

/* ------------------------ Semaine de cours affichée ------------------------ */

const FR_MONTHS_LONG = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const FR_MONTHS_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** RG-01 : semaine dimanche → jeudi en cours, ou la suivante le vendredi et le samedi. */
export function teachingWeekStart(value = new Date()) {
  const date = value instanceof Date ? value : new Date(`${value}T12:00:00`);
  const start = weekStart(date);
  return date.getDay() >= 5 ? addDays(start, 7) : start;
}

/** Jours de la semaine de cours : date ISO, numéro du jour, mois court et long. */
export function teachingWeekDays(value = new Date()) {
  const start = teachingWeekStart(value);
  return WEEK_DAYS.map((id, index) => {
    const iso = addDays(start, index);
    const month = Number(iso.slice(5, 7)) - 1;
    return { id, iso, numeric: iso.slice(8, 10), monthShort: FR_MONTHS_SHORT[month], monthLong: FR_MONTHS_LONG[month], year: iso.slice(0, 4) };
  });
}

/** « 06 au 10 décembre 2026 » (ou « 27 décembre 2026 au 01 janvier 2027 »). */
export function teachingWeekRange(value = new Date()) {
  const days = teachingWeekDays(value);
  const first = days[0];
  const last = days[days.length - 1];
  const tail = `${last.numeric} ${last.monthLong} ${last.year}`;
  if (first.year !== last.year) return `${first.numeric} ${first.monthLong} ${first.year} au ${tail}`;
  if (first.monthLong !== last.monthLong) return `${first.numeric} ${first.monthLong} au ${tail}`;
  return `${first.numeric} au ${tail}`;
}

/* ---------------- Grille horaire des séances (RG-02, P-00) ---------------- */
/*
 * Une séance garde l'identifiant de sa POSITION dans la journée (1re séance
 * « 08:00 », 2e « 09:30 »… = SLOT_IDS) : passer en horaire Ramadan ou changer
 * la durée décale les heures affichées de tout l'EDT sans le reconstruire.
 * Les positions au-delà de la 6e prennent leur heure de début pour identifiant.
 */
export const DEFAULT_TIME_GRID = {
  mode: "normal",
  dayStart: "08:00",
  dayEnd: "17:30",
  normalDurationMinutes: 90,
  lunchBreak: { enabled: true, start: "12:30", durationMinutes: 30 },
  ramadanDurationMinutes: 75,
};
export const TIME_GRID_LIMITS = { normal: [45, 180], ramadan: [45, 120], lunch: [10, 120] };

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
export function timeToMinutes(value) {
  const match = HHMM.exec(String(value ?? "").trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}
export function minutesToTime(total) {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Complète une grille partielle avec les valeurs par défaut (08:00 → 17:30, 1h30, pause 12:30). */
export function normalizeTimeGrid(grid = {}) {
  const source = grid && typeof grid === "object" ? grid : {};
  return {
    mode: source.mode === "ramadan" ? "ramadan" : "normal",
    dayStart: source.dayStart ?? DEFAULT_TIME_GRID.dayStart,
    dayEnd: source.dayEnd ?? DEFAULT_TIME_GRID.dayEnd,
    normalDurationMinutes: Number(source.normalDurationMinutes ?? DEFAULT_TIME_GRID.normalDurationMinutes),
    lunchBreak: {
      enabled: source.lunchBreak?.enabled ?? DEFAULT_TIME_GRID.lunchBreak.enabled,
      start: source.lunchBreak?.start ?? DEFAULT_TIME_GRID.lunchBreak.start,
      durationMinutes: Number(source.lunchBreak?.durationMinutes ?? DEFAULT_TIME_GRID.lunchBreak.durationMinutes),
    },
    ramadanDurationMinutes: Number(source.ramadanDurationMinutes ?? DEFAULT_TIME_GRID.ramadanDurationMinutes),
  };
}

/** Message d'erreur (français) si la grille est invalide, sinon null. */
export function validateTimeGrid(input) {
  const grid = normalizeTimeGrid(input);
  if (input?.mode !== undefined && !["normal", "ramadan"].includes(input.mode)) return "Mode d'horaire invalide (normal ou ramadan).";
  const start = timeToMinutes(grid.dayStart);
  const end = timeToMinutes(grid.dayEnd);
  if (start === null || end === null) return "Heures de début et de fin au format HH:MM.";
  if (start >= end) return "L'heure de début doit précéder l'heure de fin.";
  const inRange = (value, [min, max]) => Number.isInteger(value) && value >= min && value <= max;
  if (!inRange(grid.normalDurationMinutes, TIME_GRID_LIMITS.normal)) {
    return `Durée des séances (horaire normal) : entier entre ${TIME_GRID_LIMITS.normal[0]} et ${TIME_GRID_LIMITS.normal[1]} minutes.`;
  }
  if (!inRange(grid.ramadanDurationMinutes, TIME_GRID_LIMITS.ramadan)) {
    return `Durée des séances (horaire Ramadan) : entier entre ${TIME_GRID_LIMITS.ramadan[0]} et ${TIME_GRID_LIMITS.ramadan[1]} minutes.`;
  }
  if (typeof grid.lunchBreak.enabled !== "boolean") return "Pause déjeuner : « enabled » doit être un booléen.";
  if (grid.mode === "normal" && grid.lunchBreak.enabled) {
    const breakStart = timeToMinutes(grid.lunchBreak.start);
    if (breakStart === null) return "Début de la pause déjeuner au format HH:MM.";
    if (!inRange(grid.lunchBreak.durationMinutes, TIME_GRID_LIMITS.lunch)) {
      return `Durée de la pause déjeuner : entier entre ${TIME_GRID_LIMITS.lunch[0]} et ${TIME_GRID_LIMITS.lunch[1]} minutes.`;
    }
    if (breakStart <= start || breakStart + grid.lunchBreak.durationMinutes >= end) {
      return "La pause déjeuner doit se situer entre l'heure de début et l'heure de fin.";
    }
  }
  if (generateTimeSlots(grid).filter((slot) => !slot.isBreak).length === 0) {
    return "Aucune séance ne tient entre l'heure de début et l'heure de fin.";
  }
  return null;
}

/**
 * Créneaux de la journée : [{ id, start, end, isBreak?, position? }].
 * Normal : séances de `normalDurationMinutes` + pause déjeuner ; Ramadan :
 * séances contiguës de `ramadanDurationMinutes`, jamais de pause.
 */
export function generateTimeSlots(input = DEFAULT_TIME_GRID) {
  const grid = normalizeTimeGrid(input);
  const start = timeToMinutes(grid.dayStart);
  const end = timeToMinutes(grid.dayEnd);
  const ramadan = grid.mode === "ramadan";
  const duration = ramadan ? grid.ramadanDurationMinutes : grid.normalDurationMinutes;
  if (start === null || end === null || start >= end || !Number.isInteger(duration) || duration <= 0) return [];
  const breakStart = !ramadan && grid.lunchBreak.enabled ? timeToMinutes(grid.lunchBreak.start) : null;
  const breakEnd = breakStart === null ? null : breakStart + grid.lunchBreak.durationMinutes;
  const slots = [];
  let cursor = start;
  let breakDone = breakStart === null || breakStart <= start || breakEnd >= end;
  let position = 0;
  while (cursor < end && slots.length < 40) {
    if (!breakDone && cursor + duration > breakStart) {
      slots.push({ id: "pause", start: minutesToTime(breakStart), end: minutesToTime(breakEnd), isBreak: true });
      cursor = Math.max(cursor, breakEnd);
      breakDone = true;
      continue;
    }
    if (cursor + duration > end) break;
    const startLabel = minutesToTime(cursor);
    const id = position < SLOT_IDS.length ? SLOT_IDS[position] : SLOT_IDS.includes(startLabel) ? `${startLabel}#${position + 1}` : startLabel;
    slots.push({ id, start: startLabel, end: minutesToTime(cursor + duration), position });
    position += 1;
    cursor += duration;
  }
  return slots;
}

/** Identifiants de séance acceptés : grille active + positions historiques (SLOT_IDS). */
export function allowedSlotIds(slots) {
  return [...new Set([...slots.filter((slot) => !slot.isBreak).map((slot) => slot.id), ...SLOT_IDS])];
}

/** Ramène un créneau saisi (identifiant ou heure de début de la grille active) à son identifiant. */
export function canonicalSlotId(value, slots) {
  const raw = String(value ?? "").trim();
  const teaching = slots.filter((slot) => !slot.isBreak);
  if (teaching.some((slot) => slot.id === raw)) return raw;
  const byStart = teaching.find((slot) => slot.start === raw);
  if (byStart) return byStart.id;
  return SLOT_IDS.includes(raw) ? raw : null;
}

/* ------------- Couverture enseignante : départements → promos → modules ------------- */
const DEFAULT_COVERAGE_DEPARTMENT = "Département Informatique";
const PROMO_ORDER = ["Licence 1", "Licence 2", "Licence 3", "Master 1", "Master 2"];
const promoRank = (name) => {
  const index = PROMO_ORDER.findIndex((item) => String(name).startsWith(item));
  return index < 0 ? PROMO_ORDER.length : index;
};

/**
 * Vue doyen (N2) / recteur (N3) : chaque département, chacune de ses promos,
 * chaque module de la promo, avec l'enseignant attribué (M0, `moduleAssignments`)
 * et les enseignants programmés à l'EDT (`sessions`). Un module sans l'un ni
 * l'autre est marqué `missingTeacher: true` (« Enseignant manquant »).
 */
export function facultyCoverage({ departments = [], levels = [], modules = [], assignments = [], sessions = [], heads = {} }) {
  const departmentOf = (level) => level.department ?? DEFAULT_COVERAGE_DEPARTMENT;
  const names = [...new Set([...departments, ...levels.map(departmentOf)])];
  const result = names.map((department) => {
    const promos = levels
      .filter((level) => departmentOf(level) === department)
      .sort((a, b) => promoRank(a.name) - promoRank(b.name) || a.name.localeCompare(b.name, "fr"))
      .map((level) => {
        const moduleNames = [
          ...new Set([...modules.filter((mod) => mod.promo === level.name).map((mod) => mod.name), ...(level.modules ?? [])]),
        ];
        const promoSessions = sessions.filter((item) => item.promo === level.name);
        const rows = moduleNames.map((name) => {
          const catalogue = modules.find((mod) => mod.name === name && mod.promo === level.name) ?? modules.find((mod) => mod.name === name) ?? null;
          const own = promoSessions.filter((item) => item.module === name);
          const assignment = assignments.find((item) => item.moduleName === name && item.teacherName) ?? null;
          const scheduledTeachers = [...new Set(own.map((item) => item.teacher).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
          const types = catalogue?.types?.length ? catalogue.types : [...new Set(own.map((item) => item.type).filter(Boolean))];
          const missingTeacher = !assignment && scheduledTeachers.length === 0;
          return {
            moduleId: catalogue?.id ?? null,
            code: catalogue?.code ?? null,
            name,
            types: ["CM", "TD", "TP"].filter((type) => types.includes(type)),
            assignedTeacher: assignment?.teacherName ?? null,
            assignedTeacherMatricule: assignment?.teacherMatricule ?? null,
            scheduledTeachers,
            sessions: own.length,
            missingTeacher,
            status: missingTeacher ? "missing" : "assigned",
          };
        });
        const missingCount = rows.filter((row) => row.missingTeacher).length;
        return {
          promo: level.name,
          levelId: level.id ?? null,
          totalModules: rows.length,
          coveredCount: rows.length - missingCount,
          missingCount,
          modules: rows,
        };
      });
    const totalModules = promos.reduce((sum, promo) => sum + promo.totalModules, 0);
    const missingCount = promos.reduce((sum, promo) => sum + promo.missingCount, 0);
    return {
      department,
      head: heads[department] ?? null,
      totalPromos: promos.length,
      totalModules,
      coveredCount: totalModules - missingCount,
      missingCount,
      promos,
    };
  });
  const totalModules = result.reduce((sum, dep) => sum + dep.totalModules, 0);
  const missingCount = result.reduce((sum, dep) => sum + dep.missingCount, 0);
  return {
    departments: result,
    totals: { departments: result.length, totalModules, coveredCount: totalModules - missingCount, missingCount },
  };
}
