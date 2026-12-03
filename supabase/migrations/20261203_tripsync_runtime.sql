-- TripSync runtime foundation. Safe to apply to an existing project: this migration
-- creates only TripSync tables and does not alter or delete other application data.

create extension if not exists pgcrypto;

create table if not exists public.trip_requests (
  id uuid primary key default gen_random_uuid(),
  traveler_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  destination text not null check (char_length(btrim(destination)) between 2 and 120),
  origin text not null check (char_length(btrim(origin)) between 2 and 120),
  start_date date not null,
  end_date date not null,
  travelers integer not null check (travelers between 1 and 12),
  budget numeric(12,2) not null check (budget > 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  transport text not null,
  lodging text not null,
  interests text not null,
  constraints text not null default '',
  status text not null default 'draft' check (status in ('draft','valid','held','approved','changes_requested','stopped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create table if not exists public.travel_option_snapshots (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trip_requests(id) on delete cascade,
  provider text not null check (provider in ('serpapi','duffel_test','google_places','sample_data')),
  category text not null check (category in ('flight','lodging','transportation','restaurant','attraction')),
  external_id text not null,
  name text not null,
  estimated_price numeric(12,2),
  currency text not null default 'USD',
  source_url text,
  availability_note text not null default '',
  payload jsonb not null default '{}'::jsonb,
  retrieved_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (trip_id, provider, category, external_id)
);

create table if not exists public.itineraries (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trip_requests(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft','held','approved','rejected','replaced')),
  itinerary jsonb not null default '{}'::jsonb,
  estimated_total numeric(12,2) not null default 0 check (estimated_total >= 0),
  evidence text[] not null default '{}',
  lessons_used text[] not null default '{}',
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.itinerary_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trip_requests(id) on delete cascade,
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  dedupe_key text not null,
  category text not null,
  title text not null,
  starts_at timestamptz,
  ends_at timestamptz,
  estimated_cost numeric(12,2) not null default 0 check (estimated_cost >= 0),
  created_at timestamptz not null default now(),
  unique (trip_id, dedupe_key)
);

create table if not exists public.budget_entries (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trip_requests(id) on delete cascade,
  source_key text not null,
  category text not null,
  amount numeric(12,2) not null check (amount >= 0),
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (trip_id, source_key)
);

create table if not exists public.monitoring_preferences (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null unique references public.trip_requests(id) on delete cascade,
  categories text[] not null default '{}',
  threshold_amount numeric(12,2) check (threshold_amount >= 0),
  threshold_minutes integer check (threshold_minutes >= 0),
  monitor_until date,
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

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

create table if not exists public.agent_settings (
  key text primary key,
  label text not null,
  kind text not null check (kind in ('boolean','number','text')),
  value jsonb not null,
  reason text not null default '',
  changed_by uuid references auth.users(id),
  changed_at timestamptz not null default now()
);

create table if not exists public.decision_evidence (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trip_requests(id) on delete cascade,
  decision_id uuid,
  knowledge_checked text[] not null default '{}',
  earlier_records_checked text[] not null default '{}',
  lessons_applied text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.human_decisions (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trip_requests(id) on delete cascade,
  decision_type text not null check (decision_type in ('itinerary','share','calendar','major_change','budget_exception')),
  decision_key text not null,
  decision text not null check (decision in ('approved','rejected','changes_requested')),
  reason text not null default '',
  decided_by uuid not null default auth.uid() references auth.users(id),
  decided_at timestamptz not null default now(),
  unique (trip_id, decision_type, decision_key)
);

create table if not exists public.problem_reports (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trip_requests(id) on delete cascade,
  reported_by uuid not null default auth.uid() references auth.users(id),
  note text not null check (char_length(btrim(note)) between 5 and 1000),
  resolution text,
  resolved_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.price_refreshes (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trip_requests(id) on delete cascade,
  provider text not null,
  refreshed_at timestamptz not null default now()
);

insert into public.agent_settings (key, label, kind, value, reason)
values
  ('paused', 'Pause TripSync', 'boolean', 'false'::jsonb, 'The owner can stop all autonomous work.'),
  ('minor_change_minutes', 'Minor schedule change window', 'number', '30'::jsonb, 'Reviewer-controlled limit.'),
  ('max_recommendations', 'Maximum recommendations per trip', 'number', '20'::jsonb, 'Reviewer-controlled limit.')
on conflict (key) do nothing;

alter table public.trip_requests enable row level security;
alter table public.travel_option_snapshots enable row level security;
alter table public.itineraries enable row level security;
alter table public.itinerary_items enable row level security;
alter table public.budget_entries enable row level security;
alter table public.monitoring_preferences enable row level security;
alter table public.trip_lessons enable row level security;
alter table public.agent_settings enable row level security;
alter table public.decision_evidence enable row level security;
alter table public.human_decisions enable row level security;
alter table public.problem_reports enable row level security;
alter table public.price_refreshes enable row level security;

revoke all on table public.trip_requests, public.travel_option_snapshots, public.itineraries, public.itinerary_items, public.budget_entries, public.monitoring_preferences, public.trip_lessons, public.agent_settings, public.decision_evidence, public.human_decisions, public.problem_reports, public.price_refreshes from anon, authenticated;

grant select, insert, update on public.trip_requests, public.itineraries, public.itinerary_items, public.budget_entries, public.monitoring_preferences, public.human_decisions, public.problem_reports to authenticated;
grant select on public.travel_option_snapshots, public.decision_evidence, public.price_refreshes, public.trip_lessons to authenticated;
grant select, update on public.agent_settings to authenticated;

create policy "traveler owns trip requests" on public.trip_requests for all to authenticated
  using ((select auth.uid()) = traveler_id) with check ((select auth.uid()) = traveler_id);

create policy "traveler reads option snapshots" on public.travel_option_snapshots for select to authenticated
  using (exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())));

create policy "traveler owns itineraries" on public.itineraries for all to authenticated
  using (exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())))
  with check (exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())));

create policy "traveler owns itinerary items" on public.itinerary_items for all to authenticated
  using (exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())))
  with check (exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())));

create policy "traveler owns budget entries" on public.budget_entries for all to authenticated
  using (exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())))
  with check (exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())));

create policy "traveler owns monitoring preferences" on public.monitoring_preferences for all to authenticated
  using (exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())))
  with check (exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())));

create policy "reviewers read TripSync lessons" on public.trip_lessons for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'reviewer');

create policy "reviewers manage settings" on public.agent_settings for all to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'reviewer')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'reviewer');

create policy "traveler reads decision evidence" on public.decision_evidence for select to authenticated
  using (exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())));

create policy "traveler owns human decisions" on public.human_decisions for all to authenticated
  using (exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())))
  with check ((select auth.uid()) = decided_by and exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())));

create policy "traveler reports problems" on public.problem_reports for insert to authenticated
  with check ((select auth.uid()) = reported_by and exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())));

create policy "reviewers read problem reports" on public.problem_reports for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'reviewer');

create policy "traveler reads refresh history" on public.price_refreshes for select to authenticated
  using (exists (select 1 from public.trip_requests t where t.id = trip_id and t.traveler_id = (select auth.uid())));
