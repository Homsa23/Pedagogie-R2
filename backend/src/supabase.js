/**
 * Stockage Supabase — deux façons de se connecter (la première trouvée gagne) :
 *  1. DATABASE_URL : connexion PostgreSQL directe (la table est créée au démarrage) ;
 *  2. SUPABASE_URL (ou NEXT_PUBLIC_SUPABASE_URL) + SUPABASE_SECRET_KEY (sb_secret_…
 *     ou l'ancienne clé service_role) : API REST de Supabase. La table doit
 *     exister : exécuter une fois backend/supabase/schema.sql dans le SQL Editor.
 *
 * Le backend garde toutes les données en mémoire (lectures synchrones) et
 * écrit chaque modification dans la table pui_documents(collection, id, data jsonb).
 * Seuls les documents modifiés sont écrits (upsert) ou supprimés, et les
 * écritures d'une même collection sont sérialisées (pas de course).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TABLE = "pui_documents";
export const SCHEMA_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "supabase", "schema.sql");

let driver = null;
// Dernier état écrit par collection : id → JSON (pour n'écrire que les différences).
const saved = new Map();
const queues = new Map();

const restUrl = () => process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const restKey = () => process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

export function supabaseConfigured() {
  return Boolean(process.env.DATABASE_URL || (restUrl() && restKey()));
}

export function databaseLabel() {
  try {
    if (process.env.DATABASE_URL) {
      const parsed = new URL(process.env.DATABASE_URL);
      return `${parsed.hostname}/${parsed.pathname.replace(/^\//, "")}`;
    }
    return `${new URL(restUrl()).hostname} (API REST)`;
  } catch {
    return "Supabase";
  }
}

/* ---------------------------- Pilote PostgreSQL ---------------------------- */
async function pgDriver() {
  const { default: pg } = await import("pg");
  const url = process.env.DATABASE_URL;
  const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new pg.Pool({
    connectionString: url,
    // Supabase exige TLS ; le certificat du pooler n'est pas dans le magasin Node.
    ssl: local || process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false },
    max: 5,
  });
  await pool.query(fs.readFileSync(SCHEMA_FILE, "utf8"));
  return {
    async loadAll() {
      return (await pool.query(`select collection, id, data from ${TABLE}`)).rows;
    },
    async write(name, changed, removed) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        for (let i = 0; i < changed.length; i += 500) {
          const chunk = changed.slice(i, i + 500);
          await client.query(
            `insert into ${TABLE} (collection, id, data, updated_at)
             select $1, x.id, x.data::jsonb, now() from unnest($2::text[], $3::text[]) as x(id, data)
             on conflict (collection, id) do update set data = excluded.data, updated_at = now()`,
            [name, chunk.map(([id]) => id), chunk.map(([, json]) => json)],
          );
        }
        if (removed.length > 0) {
          await client.query(`delete from ${TABLE} where collection = $1 and id = any($2::text[])`, [name, removed]);
        }
        await client.query("commit");
      } catch (error) {
        await client.query("rollback").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

/* ------------------------------ Pilote REST ------------------------------- */
async function restDriver() {
  const key = restKey();
  if (/^sb_publishable_/.test(key) || /^eyJ/.test(key) && JSON.parse(Buffer.from(key.split(".")[1] ?? "", "base64url").toString() || "{}").role === "anon") {
    throw new Error("clé publique (publishable / anon) refusée : utilisez la clé secrète sb_secret_… (Project Settings → API Keys)");
  }
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(restUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } });
  const check = await client.from(TABLE).select("id", { head: true, count: "exact" });
  if (check.error) {
    const missing = check.error.code === "PGRST205" || check.error.code === "42P01" || /does not exist|schema cache/i.test(check.error.message);
    throw new Error(
      missing
        ? `table ${TABLE} absente — exécutez une fois ${path.relative(process.cwd(), SCHEMA_FILE)} dans Supabase → SQL Editor, puis redémarrez`
        : check.error.message,
    );
  }
  return {
    async loadAll() {
      const rows = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await client.from(TABLE).select("collection, id, data").order("collection").order("id").range(from, from + 999);
        if (error) throw new Error(error.message);
        rows.push(...data);
        if (data.length < 1000) return rows;
      }
    },
    async write(name, changed, removed) {
      for (let i = 0; i < changed.length; i += 500) {
        const now = new Date().toISOString();
        const rows = changed.slice(i, i + 500).map(([id, json]) => ({ collection: name, id, data: JSON.parse(json), updated_at: now }));
        const { error } = await client.from(TABLE).upsert(rows, { onConflict: "collection,id" });
        if (error) throw new Error(error.message);
      }
      for (let i = 0; i < removed.length; i += 200) {
        const { error } = await client.from(TABLE).delete().eq("collection", name).in("id", removed.slice(i, i + 200));
        if (error) throw new Error(error.message);
      }
    },
    async close() {},
  };
}

/* --------------------------------- Commun --------------------------------- */
export async function connectSupabase(collections) {
  driver = process.env.DATABASE_URL ? await pgDriver() : await restDriver();
  const rows = await driver.loadAll();
  const data = Object.fromEntries(collections.map((name) => [name, []]));
  for (const name of collections) saved.set(name, new Map());
  for (const row of rows) {
    if (!data[row.collection]) continue;
    data[row.collection].push(row.data);
    saved.get(row.collection).set(row.id, JSON.stringify(row.data));
  }
  // Ordre d'insertion conservé : les plus récents en tête (comme en mémoire).
  for (const name of collections) {
    data[name] = data[name]
      .sort((a, b) => String(b._order ?? "").localeCompare(String(a._order ?? "")))
      .map(({ _order, ...doc }) => doc);
  }
  return { data, empty: rows.length === 0 };
}

async function writeCollection(name, documents) {
  const previous = saved.get(name) ?? new Map();
  const next = new Map();
  documents.forEach((doc, index) => {
    if (doc.id === undefined || doc.id === null) return;
    // _order : position dans la collection (0 = plus ancien), pour la recharger dans le même ordre.
    const order = String(documents.length - index).padStart(10, "0");
    next.set(String(doc.id), JSON.stringify({ ...doc, _order: order }));
  });
  const changed = [...next].filter(([id, json]) => previous.get(id) !== json);
  const removed = [...previous.keys()].filter((id) => !next.has(id));
  if (changed.length === 0 && removed.length === 0) return;
  await driver.write(name, changed, removed);
  saved.set(name, next);
}

/** Planifie l'écriture d'une collection (sérialisée, dernier état gagnant). */
export function persistSupabase(name, documents) {
  const previous = queues.get(name) ?? Promise.resolve();
  const job = previous
    .catch(() => {})
    .then(() => writeCollection(name, documents))
    .catch((error) => console.warn(`[db] Écriture Supabase impossible (${name}) :`, error.message));
  queues.set(name, job);
  return job;
}

/** Attend toutes les écritures en cours (amorçage CLI, arrêt du serveur). */
export async function flushSupabase() {
  await Promise.all([...queues.values()]);
}

export async function closeSupabase() {
  await flushSupabase();
  await driver?.close();
  driver = null;
}
