import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// Surchargeables (tests automatisés : base et fichiers isolés dans un dossier temporaire).
export const DATA_DIR = process.env.PUI_DATA_DIR || path.join(ROOT, "..", "data");
export const UPLOAD_DIR = process.env.PUI_UPLOAD_DIR || path.join(ROOT, "..", "uploads");
export const DB_FILE = path.join(DATA_DIR, "db.json");

export const COLLECTIONS = [
  "users",
  "faculties",
  "departments",
  "groups",
  "modules",
  "levels",
  "rooms",
  "sessions",
  "absences",
  "exclusions",
  "announcements",
  "resources",
  "makeups",
  "notifications",
  "audit",
  "qrSessions",
  "attendance",
  "idempotency",
  "transmissions",
  "grades",
  "messages",
  "meta",
  // CDC v2.0 — R2 Pédagogie (kit de démarrage, M0–M6)
  "specialties",
  "sections",
  "studyGroups",
  "students",
  "teachers",
  "courses",
  "classrooms",
  "roomAllocations",
  "calendar",
  "deptSettings",
  "campaigns",
  "wishes",
  "assignments",
  "templateSessions",
  "exams",
  "datedSessions",
  "presences",
  "debtEnrollments",
  "studentAbsences",
  "justifications",
  "teacherAbsences",
  "alertLog",
];

export const store = {
  mode: "json",
  data: Object.fromEntries(COLLECTIONS.map((name) => [name, []])),
};

let firestore = null;
let sequence = 0;

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function loadJson() {
  ensureDirs();
  if (!fs.existsSync(DB_FILE)) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    for (const name of COLLECTIONS) {
      store.data[name] = Array.isArray(parsed[name]) ? parsed[name] : [];
    }
    return true;
  } catch (error) {
    console.warn("[db] Fichier JSON illisible, réinitialisation :", error.message);
    return false;
  }
}

function writeJson() {
  ensureDirs();
  fs.writeFileSync(DB_FILE, JSON.stringify(store.data, null, 2), "utf8");
}

async function loadFirestore() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) return false;

  try {
    const adminModule = await import("firebase-admin");
    const admin = adminModule.default ?? adminModule;
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert({ projectId, clientEmail, privateKey }),
      });
    }
    firestore = admin.firestore();
    for (const name of COLLECTIONS) {
      const snapshot = await firestore.collection(name).get();
      store.data[name] = snapshot.docs.map((doc) => doc.data());
    }
    store.mode = "firestore";
    console.log(`[db] Firestore connecté (${projectId}).`);
    return true;
  } catch (error) {
    console.warn(
      "[db] Firestore indisponible, bascule sur le stockage JSON local :",
      error.message,
    );
    firestore = null;
    return false;
  }
}

export async function initStore() {
  ensureDirs();
  const useFirestore = await loadFirestore();
  if (!useFirestore) {
    const loaded = loadJson();
    store.mode = "json";
    console.log(
      loaded
        ? `[db] Stockage JSON chargé (${DB_FILE}).`
        : "[db] Stockage JSON vide, prêt pour l'amorçage.",
    );
  }
  return store;
}

async function persistFirestore(name) {
  if (!firestore) return;
  const documents = store.data[name] ?? [];
  const existing = await firestore.collection(name).get();
  const batch = firestore.batch();
  const keep = new Set(documents.map((doc) => String(doc.id)));
  existing.docs.forEach((doc) => {
    if (!keep.has(doc.id)) batch.delete(doc.ref);
  });
  documents.forEach((doc) => {
    if (doc.id === undefined || doc.id === null) return;
    batch.set(firestore.collection(name).doc(String(doc.id)), doc);
  });
  await batch.commit();
}

export function persist(name) {
  if (firestore) {
    persistFirestore(name).catch((error) =>
      console.warn(`[db] Écriture Firestore impossible (${name}) :`, error.message),
    );
    return;
  }
  writeJson();
}

export function flush() {
  if (store.mode === "json") writeJson();
}

export function list(name) {
  return store.data[name] ?? [];
}

export function find(name, predicate) {
  return list(name).find(predicate) ?? null;
}

export function filter(name, predicate) {
  return list(name).filter(predicate);
}

export function insert(name, document) {
  const id =
    document.id ??
    `${name.slice(0, 3)}-${Date.now().toString(36)}-${(sequence += 1)}`;
  const record = { ...document, id };
  store.data[name] = [record, ...(store.data[name] ?? [])];
  persist(name);
  return record;
}

export function update(name, id, patch) {
  let updated = null;
  store.data[name] = (store.data[name] ?? []).map((item) => {
    if (String(item.id) !== String(id)) return item;
    updated = { ...item, ...patch };
    return updated;
  });
  if (updated) persist(name);
  return updated;
}

export function remove(name, id) {
  const before = (store.data[name] ?? []).length;
  store.data[name] = (store.data[name] ?? []).filter(
    (item) => String(item.id) !== String(id),
  );
  const changed = store.data[name].length !== before;
  if (changed) persist(name);
  return changed;
}

export function replaceCollection(name, documents) {
  store.data[name] = documents;
  persist(name);
  return documents;
}

