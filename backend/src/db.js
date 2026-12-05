import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  connectSupabase,
  databaseLabel,
  flushSupabase,
  persistSupabase,
  supabaseConfigured,
} from "./supabase.js";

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
  "wishes",
  "moduleAssignments",
  "teacherAbsences",
  "rollCalls",
  "examSessions",
  "weeklyReports",
  "absenceNotices",
  "suggestedEdts",
  "meta",
];

export const store = {
  mode: "json",
  data: Object.fromEntries(COLLECTIONS.map((name) => [name, []])),
};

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

/** Supabase (PostgreSQL) : prioritaire si DATABASE_URL est défini. */
async function loadSupabase() {
  if (!supabaseConfigured()) return false;
  try {
    const { data, empty } = await connectSupabase(COLLECTIONS);
    store.mode = "supabase";
    if (empty && loadJson()) {
      // Première connexion : on reprend les données locales existantes (db.json).
      for (const name of COLLECTIONS) persistSupabase(name, store.data[name]);
      await flushSupabase();
      console.log(`[db] Supabase connecté (${databaseLabel()}) — données de ${DB_FILE} importées.`);
    } else {
      for (const name of COLLECTIONS) store.data[name] = data[name];
      console.log(`[db] Supabase connecté (${databaseLabel()}).`);
    }
    return true;
  } catch (error) {
    console.warn("[db] Supabase indisponible, bascule sur le stockage JSON local :", error.message);
    store.mode = "json";
    return false;
  }
}

export async function initStore() {
  ensureDirs();
  if (await loadSupabase()) return store;
  const loaded = loadJson();
  store.mode = "json";
  console.log(
    loaded
      ? `[db] Stockage JSON chargé (${DB_FILE}).`
      : "[db] Stockage JSON vide, prêt pour l'amorçage.",
  );
  return store;
}

export function persist(name) {
  if (store.mode === "supabase") {
    persistSupabase(name, store.data[name] ?? []);
    return;
  }
  writeJson();
}

export async function flush() {
  if (store.mode === "json") writeJson();
  if (store.mode === "supabase") await flushSupabase();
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

