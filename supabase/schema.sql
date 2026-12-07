-- HELO cloud database schema
-- Run once in Supabase SQL Editor. Never expose the service-role key in the browser.

create table if not exists public.helo_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique check (username = lower(username) and username ~ '^[a-z0-9_]{3,24}$'),
  display text not null default '',
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.helo_states (
  user_id uuid primary key references public.helo_users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated bigint not null default 0,
  xp integer not null default 0 check (xp >= 0),
  level integer not null default 1 check (level >= 1),
  updated_at timestamptz not null default now()
);

create index if not exists helo_states_leaderboard_idx
  on public.helo_states (xp desc, level desc);

create or replace function public.helo_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists helo_states_touch_updated_at on public.helo_states;
create trigger helo_states_touch_updated_at
before update on public.helo_states
for each row execute function public.helo_touch_updated_at();

alter table public.helo_users enable row level security;
alter table public.helo_states enable row level security;

-- Intentionally no anon/authenticated policies.
-- All reads/writes go through the server using SUPABASE_SERVICE_ROLE_KEY.
