-- The shared Supabase project already has an unrelated public.lessons table.
-- Keep that application untouched and give TripSync its own lessons table.

create table if not exists public.trip_lessons (
  id uuid primary key default gen_random_uuid(),
  topic text not null,
  lesson text not null check (char_length(btrim(lesson)) between 5 and 300),
  learned_from uuid not null,
  outcome text not null check (outcome in ('rejected','corrected','check_failed')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  unique (learned_from, outcome)
);

alter table public.trip_lessons enable row level security;
revoke all on table public.trip_lessons from anon, authenticated;
grant select on public.trip_lessons to authenticated;

create policy "reviewers read TripSync lessons" on public.trip_lessons for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'reviewer');
