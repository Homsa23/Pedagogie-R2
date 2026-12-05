/**
 * Stockage PostgreSQL (Supabase) — activé quand DATABASE_URL est défini.
 *
 * Le backend garde toutes les données en mémoire (lectures synchrones) et
 * écrit chaque modification dans une table PostgreSQL :
 *   pui_documents(collection, id, data jsonb, updated_at)
 * Seuls les documents modifiés sont écrits (upsert) ou supprimés, et les
 * écritures d'une même collection sont sérialisées (pas de course).
 */
import pg from "pg";

const TABLE = "pui_documents";

let pool = null;
// Dernier état écrit par collection : id → JSON (pour n'écrire que les différences).
const saved = new Map();
const queues = new Map();

export function supabaseConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

export function databaseLabel(url = process.env.DATABASE_URL) {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}/${parsed.pathname.replace(/^\//, "")}`;
  } catch {
    return "PostgreSQL";
  }
}

export async function connectSupabase(collections) {
  const url = process.env.DATABASE_URL;
  const local = /localhost|127\.0\.0\.1/.test(url);
  pool = new pg.Pool({
    connectionString: url,
    // Supabase exige TLS ; le certificat du pooler n'est pas dans le magasin Node.
    ssl: local || process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false },
    max: 5,
  });
  await pool.query(`
    create table if not exists ${TABLE} (
      collection text not null,
      id text not null,
      data jsonb not null,
      updated_at timestamptz not null default now(),
      primary key (collection, id)
    )`);
  // Table réservée au backend : aucune lecture directe via l'API publique Supabase.
  await pool.query(`alter table ${TABLE} enable row level security`);

  const { rows } = await pool.query(`select collection, id, data from ${TABLE}`);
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
    // _order : position dans la collection (0 = plus récent), pour la recharger dans le même ordre.
    const order = String(documents.length - index).padStart(10, "0");
    next.set(String(doc.id), JSON.stringify({ ...doc, _order: order }));
  });
  const changed = [...next].filter(([id, json]) => previous.get(id) !== json);
  const removed = [...previous.keys()].filter((id) => !next.has(id));
  if (changed.length === 0 && removed.length === 0) return;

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
    saved.set(name, next);
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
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
  await pool?.end();
  pool = null;
}
