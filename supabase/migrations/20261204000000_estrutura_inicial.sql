-- LIFE OS · estrutura do banco (16 tabelas)
--
-- Reconstruída a partir do código do app (index.html) e das funções (supabase/functions)
-- em 2026-12-04. Serve para recriar o banco do zero num projeto novo do Supabase.
-- É idempotente: rodar de novo não apaga nem duplica nada.
--
-- Regras de segurança: cada pessoa só vê e mexe nas próprias linhas (user_id = auth.uid()).
-- As funções do servidor usam a service role e passam por cima dessas regras.
--
-- Pendente: comparar com a estrutura real do projeto (consulta exportar-estrutura-banco.sql)
-- e ajustar nomes de restrições, padrões e índices que o código não revela.

-- ============ preferências ============
create table if not exists public.user_prefs (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,       -- tema, visão, ligações das metas, link do calendário
  updated_at timestamptz not null default now()
);

-- ============ agenda ============
create table if not exists public.day_plans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  plan_date   date not null,
  status      text not null default 'rascunho',         -- rascunho | aprovado | arquivado
  approved_at timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists day_plans_user_date on public.day_plans (user_id, plan_date);

create table if not exists public.plan_items (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null default auth.uid() references auth.users(id) on delete cascade,
  plan_id               uuid not null references public.day_plans(id) on delete cascade,
  title                 text not null,
  starts_at             timestamptz,
  ends_at               timestamptz,
  deadline_at           timestamptz,
  is_fixed              boolean not null default false,
  duration_is_estimate  boolean not null default false,
  done_at               timestamptz,
  created_at            timestamptz not null default now()
);
create index if not exists plan_items_plan on public.plan_items (plan_id, starts_at);
create index if not exists plan_items_user_start on public.plan_items (user_id, starts_at);

-- ============ metas, hábitos, livros ============
create table if not exists public.goals (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title         text not null,
  target_value  numeric not null check (target_value > 0),
  current_value numeric not null default 0,
  unit          text not null default '%',
  due_on        date,
  note          text,
  completed_at  timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists public.habits (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title       text not null,
  emoji       text,
  per_week    smallint not null default 7 check (per_week between 1 and 7),
  archived_at timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists public.habit_checks (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  habit_id   uuid not null references public.habits(id) on delete cascade,
  day        date not null,
  created_at timestamptz not null default now(),
  primary key (habit_id, day)
);
create index if not exists habit_checks_user_day on public.habit_checks (user_id, day);

create table if not exists public.books (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title        text not null,
  author       text,
  total_pages  integer not null check (total_pages > 0),
  current_page integer not null default 0,
  finished_at  timestamptz,
  created_at   timestamptz not null default now()
);

-- ============ finanças e saúde ============
create table if not exists public.fin_entries (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind         text not null check (kind in ('receita', 'despesa')),
  amount_cents bigint not null check (amount_cents >= 0),
  category     text not null default 'Geral',
  note         text,
  occurred_on  date not null default current_date,
  created_at   timestamptz not null default now()
);
create index if not exists fin_entries_user_date on public.fin_entries (user_id, occurred_on desc);

create table if not exists public.health_logs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text not null,                              -- agua, sono, peso, treino...
  value      numeric not null,
  log_date   date not null default current_date,
  note       text,
  created_at timestamptz not null default now()
);
create index if not exists health_logs_user_date on public.health_logs (user_id, log_date desc);

-- ============ ideias e Mac (LZN DOT) ============
create table if not exists public.ideas (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body        text not null,
  source      text not null default 'web',               -- web | lzn-dot | claude
  external_id text,
  created_at  timestamptz not null default now(),
  unique (user_id, external_id)
);

create table if not exists public.videos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  project     text,
  source      text not null default 'lzn-dot',
  external_id text,
  created_at  timestamptz not null default now(),
  unique (user_id, external_id)
);

create table if not exists public.edit_projects (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day     date not null,
  project text not null,
  primary key (user_id, day, project)
);

create table if not exists public.app_usage (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day        date not null,
  app        text not null,
  category   text not null default 'Outros',
  seconds    integer not null default 0 check (seconds between 0 and 86400),
  updated_at timestamptz not null default now(),
  primary key (user_id, day, app)
);

create table if not exists public.day_stats (
  user_id               uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day                   date not null,
  active_seconds        integer not null default 0,
  longest_focus_seconds integer not null default 0,
  updated_at            timestamptz not null default now(),
  primary key (user_id, day)
);

create table if not exists public.dot_pairing_codes (
  code       text primary key check (code ~ '^[A-Z2-9]{8}$'),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at    timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.dot_devices (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  name         text not null default 'Mac',
  token_hash   text not null unique,                     -- só o SHA-256; o token nunca é guardado
  last_seen_at timestamptz,
  created_at   timestamptz not null default now()
);

-- ============ segurança: cada um só vê o que é seu ============
do $$
declare t text;
begin
  foreach t in array array[
    'user_prefs','day_plans','plan_items','goals','habits','habit_checks','books',
    'fin_entries','health_logs','ideas','videos','edit_projects','app_usage','day_stats',
    'dot_pairing_codes','dot_devices'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'dono') then
      execute format(
        'create policy dono on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    end if;
  end loop;
end $$;

-- o app só lê e apaga aparelhos; quem cria é a função lzn-dot (com o hash do token)
revoke insert, update on public.dot_devices from authenticated;
