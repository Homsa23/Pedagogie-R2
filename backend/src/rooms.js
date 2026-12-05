import { list } from "./db.js";
import { sameDepartment } from "./helpers.js";
import { departmentOfPromo } from "./scope.js";

/**
 * Attribution des salles aux départements (C-02 / RG-05) : le doyen (N2)
 * décide quels départements peuvent programmer une salle ; une salle peut être
 * partagée par plusieurs départements. Le contrôle de conflit (RG-05), lui,
 * reste global à la faculté : deux départements ne réservent jamais la même
 * salle partagée sur le même créneau.
 */
export const INFO = "Département Informatique";
export const MATH = "Département Mathématiques";

/** Attribution initiale : salles partagées par les deux départements, les autres réservées à l'Informatique. */
export const DEFAULT_ROOM_DEPARTMENTS = {
  "Amphi A": [INFO, MATH],
  "Amphi B": [INFO, MATH],
  "Salle A-05": [INFO, MATH],
  "Salle A-12": [INFO, MATH],
  "Salle B-04": [INFO],
  "Salle B-06": [INFO, MATH],
  "Salle S-10": [INFO],
  "Salle C-03": [INFO, MATH],
  "Labo C-05": [INFO, MATH],
  "Labo C-07": [INFO],
};

export const ROOM_NOT_ALLOCATED = "Salle non attribuée à votre département par le Doyen.";

export function roomDepartments(room) {
  return Array.isArray(room?.departments) ? room.departments : [];
}

export function roomServesDepartment(room, department) {
  return roomDepartments(room).some((dep) => sameDepartment(dep, department));
}

/** N1 : uniquement les salles attribuées à son département ; les autres profils voient tout le parc. */
export function visibleRooms(user, rooms = list("rooms")) {
  return user?.role === "N1" ? rooms.filter((room) => roomServesDepartment(room, user.department)) : rooms;
}

/** Vrai si l'utilisateur peut programmer cette salle (toujours vrai hors N1). */
export function canUseRoom(user, roomCode, rooms = list("rooms")) {
  if (user?.role !== "N1") return true;
  const room = rooms.find((item) => item.code === roomCode);
  return !room || roomServesDepartment(room, user.department); // salle inconnue : refus R13 plus loin
}

/**
 * État en direct des salles sur (jour, créneau), toutes séances de la faculté
 * confondues : maintenance R13, occupée (par qui) ou disponible.
 */
export function roomAvailability({ rooms, sessions, day, slot, date = null, excludeId = null }) {
  const occupants = new Map();
  sessions.forEach((item) => {
    if (excludeId && String(item.id) === String(excludeId)) return;
    if (item.day !== day || item.slot !== slot || !item.room) return;
    // Une séance datée (rattrapage) n'occupe la salle que le jour prévu.
    if (item.date && (!date || item.date !== date)) return;
    if (!occupants.has(item.room)) occupants.set(item.room, item);
  });
  return rooms.map((room) => {
    const occupant = occupants.get(room.code) ?? null;
    const departments = roomDepartments(room);
    const status = room.status === "maintenance" ? "maintenance" : occupant ? "occupied" : "available";
    return {
      ...room,
      roomStatus: room.status,
      status,
      departments,
      shared: departments.length > 1,
      occupiedBy: occupant
        ? {
            sessionId: occupant.id,
            module: occupant.module,
            type: occupant.type,
            promo: occupant.promo,
            group: occupant.group,
            teacher: occupant.teacher,
            department: departmentOfPromo(occupant.promo),
          }
        : null,
    };
  });
}
