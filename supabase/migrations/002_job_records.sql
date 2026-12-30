-- ============================================================================
-- Permanent job records (see records.py)
-- Run this once in the Supabase SQL Editor. It only adds; nothing is deleted.
--
-- This is also the switch: until job_sightings exists the watcher lists jobs
-- the old way. On its next run after this, it merges the copies already in
-- `jobs` and carries passes and applications over to the surviving row.
-- ============================================================================

begin;

-- jobs.id is now permanent: the id of the first listing seen for a job.
alter table public.jobs
  add column if not exists reposted_ts bigint not null default 0,
  add column if not exists openings jsonb not null default '[]'::jsonb,
  add column if not exists merged_into text references public.jobs(id) on delete set null;

-- One source's copy of a job. `listing` is that copy as last fetched, so a job
-- can still be shown while its board is down.
create table if not exists public.job_sightings (
  listing_id text primary key,
  job_id text not null references public.jobs(id) on delete cascade,
  source_key text not null default '',
  listing jsonb not null,
  posted_ts bigint not null default 0,
  first_seen_ts bigint not null default 0,
  last_seen_ts bigint not null default 0,
  misses int not null default 0,
  is_open boolean not null default true
);

create index if not exists job_sightings_job_id_idx on public.job_sightings (job_id);

alter table public.job_sightings enable row level security;

drop policy if exists "Owner can read job_sightings" on public.job_sightings;
create policy "Owner can read job_sightings"
  on public.job_sightings for select
  using (public.is_owner());

grant select, insert, update, delete on public.job_sightings to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
