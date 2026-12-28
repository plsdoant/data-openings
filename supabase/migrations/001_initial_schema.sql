-- ============================================================================
-- Data Openings — Personal Workspace Schema & Single-User RLS
-- Run this once in the Supabase SQL Editor.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Single-user workspace lock
-- ----------------------------------------------------------------------------
create table if not exists public.workspace_owner (
  id int primary key default 1 check (id = 1),
  email text not null,
  created_at timestamptz not null default now()
);

alter table public.workspace_owner enable row level security;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.role() = 'authenticated'
    and exists (
      select 1
      from public.workspace_owner o
      where o.id = 1
        and lower(o.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    );
$$;

-- Claims the workspace for the first authenticated user if no owner exists yet.
-- You can also pre-lock it in SQL:
--   insert into public.workspace_owner (id, email) values (1, 'you@gmail.com')
--   on conflict (id) do update set email = excluded.email;
create or replace function public.claim_workspace_if_unclaimed()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
begin
  if auth.role() <> 'authenticated' then
    return false;
  end if;
  v_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  if v_email = '' then
    return false;
  end if;

  insert into public.workspace_owner (id, email)
  values (1, v_email)
  on conflict (id) do nothing;

  return exists (
    select 1 from public.workspace_owner where id = 1 and lower(email) = v_email
  );
end;
$$;

create policy "Owner can view workspace_owner"
  on public.workspace_owner for select
  using (public.is_owner());

-- ----------------------------------------------------------------------------
-- 2. Watcher state & details cache (replaces seen.json & details.json in git)
-- ----------------------------------------------------------------------------
create table if not exists public.watcher_meta (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.seen_keys (
  key text primary key,
  first_seen_at timestamptz not null default now()
);

create table if not exists public.job_details_cache (
  job_id text primary key,
  fetched_at bigint not null default 0,
  ok boolean not null default false,
  tries int not null default 0,
  via text,
  error text,
  details jsonb
);

alter table public.watcher_meta enable row level security;
alter table public.seen_keys enable row level security;
alter table public.job_details_cache enable row level security;

create policy "Owner can read watcher_meta"
  on public.watcher_meta for select
  using (public.is_owner());

create policy "Owner can read seen_keys"
  on public.seen_keys for select
  using (public.is_owner());

create policy "Owner can read job_details_cache"
  on public.job_details_cache for select
  using (public.is_owner());

-- ----------------------------------------------------------------------------
-- 3. Jobs feed (populated by job_bot.py + details.py every 15 minutes)
-- ----------------------------------------------------------------------------
create table if not exists public.jobs (
  id text primary key,
  dedupe_key text,
  req_id text,
  title text not null,
  company text not null,
  company_key text not null,
  locations text[] not null default '{}',
  terms text[] not null default '{}',
  url text not null,
  posted_ts bigint not null default 0,
  updated_ts bigint not null default 0,
  first_seen_ts bigint not null default 0,
  last_seen_ts bigint not null default 0,
  source text not null,
  board text,
  category text,
  sponsorship text,
  degrees text[] not null default '{}',
  company_url text,
  details jsonb,
  seen_keys text[] not null default '{}',
  is_active boolean not null default true
);

create index if not exists jobs_active_posted_idx on public.jobs (is_active, posted_ts desc);
create index if not exists jobs_active_first_seen_idx on public.jobs (is_active, first_seen_ts desc);
create index if not exists jobs_company_key_idx on public.jobs (company_key);
create index if not exists jobs_req_id_idx on public.jobs (req_id) where req_id is not null and req_id <> '';

alter table public.jobs enable row level security;

create policy "Owner full access on jobs"
  on public.jobs for all
  using (public.is_owner())
  with check (public.is_owner());

-- ----------------------------------------------------------------------------
-- 4. Company rules (explicit Prefer / Hide) & Dismissed individual postings
-- ----------------------------------------------------------------------------
create table if not exists public.company_rules (
  company_key text primary key,
  company_name text not null,
  rule text not null check (rule in ('prefer', 'hide')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dismissed_jobs (
  job_id text primary key,
  company text,
  title text,
  dismissed_at timestamptz not null default now()
);

alter table public.company_rules enable row level security;
alter table public.dismissed_jobs enable row level security;

create policy "Owner full access on company_rules"
  on public.company_rules for all
  using (public.is_owner())
  with check (public.is_owner());

create policy "Owner full access on dismissed_jobs"
  on public.dismissed_jobs for all
  using (public.is_owner())
  with check (public.is_owner());

-- ----------------------------------------------------------------------------
-- 5. Application tracker (aligned with Google Sheet + Claude Mailbox Agent)
-- ----------------------------------------------------------------------------
create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  job_id text references public.jobs(id) on delete set null,
  company text not null,
  company_key text not null,
  role text not null,
  req_id text not null default '',
  status text not null default 'Waiting response' check (
    status in (
      'Saved',
      'Waiting response',
      'No response',
      'Assessment',
      'Interviewing',
      'Offer',
      'Rejected',
      'Withdrawn'
    )
  ),
  applied_date date not null default current_date,
  last_update date not null default current_date,
  latest_email text not null default '',
  job_url text not null default '',
  locations text[] not null default '{}',
  source text not null default 'manual',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists applications_status_update_idx on public.applications (status, last_update desc, applied_date desc);
create index if not exists applications_company_key_idx on public.applications (company_key);
create index if not exists applications_req_id_idx on public.applications (req_id) where req_id <> '';
create index if not exists applications_job_id_idx on public.applications (job_id) where job_id is not null;

create table if not exists public.application_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  actor text not null default 'manual' check (actor in ('manual', 'agent', 'sheet_import')),
  from_status text,
  to_status text,
  note text not null default '',
  email_url text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists application_events_app_idx on public.application_events (application_id, created_at desc);

alter table public.applications enable row level security;
alter table public.application_events enable row level security;

create policy "Owner full access on applications"
  on public.applications for all
  using (public.is_owner())
  with check (public.is_owner());

create policy "Owner full access on application_events"
  on public.application_events for all
  using (public.is_owner())
  with check (public.is_owner());

-- Keep updated_at current automatically
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_applications_updated_at on public.applications;
create trigger trg_applications_updated_at
  before update on public.applications
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_company_rules_updated_at on public.company_rules;
create trigger trg_company_rules_updated_at
  before update on public.company_rules
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 6. API Role Grants (RLS still restricts authenticated access solely to owner)
-- ----------------------------------------------------------------------------
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on function public.is_owner() to authenticated, service_role;
grant execute on function public.claim_workspace_if_unclaimed() to authenticated, service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated, service_role;

notify pgrst, 'reload schema';

