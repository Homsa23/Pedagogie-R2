import { insert } from "./db.js";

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

export function createNotification({
  targetRoles,
  targetMatricule = null,
  recipientMatricule = null,
  title,
  message,
}) {
  const now = new Date();
  return insert("notifications", {
    targetRoles,
    targetMatricule,
    // Destinataire nominatif, quel que soit le rôle (ex. message à un enseignant).
    recipientMatricule,
    title,
    message,
    createdAt: frTimestamp(now),
    createdAtIso: now.toISOString(),
    readBy: [],
  });
}

export function validateSessionCandidate(candidate, allSessions, rooms, options = {}) {
  const room = rooms.find((item) => item.code === candidate.room);
  if (!room) {
    return { ok: false, error: "Salle introuvable dans le référentiel R13." };
  }
  if (room.status === "maintenance") {
    return {
      ok: false,
      error: `Refus R13 : ${room.code} est marquée « Maintenance » (${room.note || "indisponible"}).`,
    };
  }

  const sameSlot = allSessions.filter(
    (item) =>
      String(item.id) !== String(candidate.id ?? "__new__") &&
      item.day === candidate.day &&
      item.slot === candidate.slot,
  );

  const teacherConflict = sameSlot.find(
    (item) => item.teacher === candidate.teacher,
  );
  if (teacherConflict) {
    return {
      ok: false,
      error: `Conflit enseignant (E-02) : ${candidate.teacher} enseigne déjà (${teacherConflict.module} · ${teacherConflict.group}) le ${dayLabel(candidate.day)} à ${slotRangeLabel(candidate.slot)}.`,
    };
  }

  const roomConflict = sameSlot.find(
    (item) => item.room === candidate.room,
  );
  if (roomConflict) {
    return {
      ok: false,
      error: `Conflit salle (E-02) : ${candidate.room} est déjà occupée par ${roomConflict.module} (${roomConflict.group}) sur ce créneau.`,
    };
  }

  const groupConflict = sameSlot.find(
    (item) =>
      item.group === candidate.group && item.promo === candidate.promo,
  );
  if (groupConflict && !options.allowSameGroup) {
    return {
      ok: false,
      error: `Conflit groupe (E-02) : ${candidate.group} a déjà ${groupConflict.module} (${groupConflict.room}) sur ce créneau.`,
    };
  }

  return { ok: true };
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
