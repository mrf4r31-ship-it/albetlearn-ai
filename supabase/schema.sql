-- ============================================================================
-- AlbetLearn.ai v2.0 — Supabase Database & Storage Schema (Idempotent)
-- Paste & Run di Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. Tabel Profil Pengguna (`profiles`)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null default '',
  full_name text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles
  for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- 2. Tabel Sinkronisasi Cloud (`user_sync_state`)
create table if not exists public.user_sync_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_sync_state enable row level security;

drop policy if exists "Users can select own sync state" on public.user_sync_state;
create policy "Users can select own sync state"
  on public.user_sync_state
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can upsert own sync state" on public.user_sync_state;
create policy "Users can upsert own sync state"
  on public.user_sync_state
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own sync state" on public.user_sync_state;
create policy "Users can update own sync state"
  on public.user_sync_state
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 3. Pool API Key AI Server-Side (`ai_provider_keys`)
-- RLS aktif tanpa policy publik -> HANYA dapat diakses oleh SUPABASE_SERVICE_ROLE_KEY di server.
create table if not exists public.ai_provider_keys (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('gemini', 'groq', 'openrouter')),
  api_key text not null,
  model_id text,
  priority integer not null default 10,
  usage_count bigint not null default 0,
  is_active boolean not null default true,
  cooldown_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_provider_keys_active_order
  on public.ai_provider_keys (is_active, priority asc, usage_count asc)
  where is_active = true;

alter table public.ai_provider_keys enable row level security;

-- 4. Log Kuota Harian AI (`ai_usage_logs`)
-- Server-only (service_role) untuk batas 40 req/24j (login) & 10 req/24j (tamu).
create table if not exists public.ai_usage_logs (
  id bigint generated always as identity primary key,
  actor_key text not null,
  user_id uuid references auth.users (id) on delete set null,
  endpoint text not null,
  engine_used text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_usage_logs_actor_created
  on public.ai_usage_logs (actor_key, created_at desc);

alter table public.ai_usage_logs enable row level security;

-- 5. Cache Respon AI (`ai_cache`)
-- Server-only (service_role) berbasis SHA-256 agar ekstraksi/penjelasan identik tidak potong kuota.
create table if not exists public.ai_cache (
  cache_key text primary key,
  endpoint text not null,
  response_payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_cache_created_at
  on public.ai_cache (created_at desc);

alter table public.ai_cache enable row level security;

-- 6. Storage Bucket `module-files` (Arsip PDF/DOCX/Foto maks 10MB per user)
insert into storage.buckets (id, name, public, file_size_limit)
values ('module-files', 'module-files', false, 10485760)
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit;

drop policy if exists "Users manage own module files" on storage.objects;
create policy "Users manage own module files"
  on storage.objects
  for all
  to authenticated
  using (
    bucket_id = 'module-files'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  )
  with check (
    bucket_id = 'module-files'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );

-- ============================================================================
-- Contoh menambah key ke pool (opsional, jalankan manual dengan key asli Anda):
-- insert into public.ai_provider_keys (provider, api_key, priority)
-- values ('gemini', 'AIzaSy_KEY_ANDA_DISINI', 1);
-- ============================================================================
