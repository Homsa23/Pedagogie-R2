-- PUI — R2 Pédagogie : table de stockage du backend (Supabase / PostgreSQL).
-- Avec DATABASE_URL, le backend l'exécute lui-même au démarrage.
-- Avec SUPABASE_URL + SUPABASE_SECRET_KEY : exécuter une fois ce fichier dans
-- Supabase → SQL Editor → New query → Run.
create table if not exists public.pui_documents (
  collection text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (collection, id)
);

-- Réservée au backend : RLS activé sans aucune politique, donc aucun accès avec
-- la clé publique (publishable / anon). La clé secrète du backend contourne RLS.
alter table public.pui_documents enable row level security;
