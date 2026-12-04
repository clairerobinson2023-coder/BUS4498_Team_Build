-- TripSync use-case completion records: T8 final delivery and T9 monitoring.
-- Additive only; existing trip, itinerary, and monitoring rows remain intact.

create table if not exists public.final_itinerary_deliveries (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null unique references public.trip_requests(id) on delete cascade,
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  package jsonb not null default '{}'::jsonb,
  delivered_at timestamptz not null default now()
);

alter table public.final_itinerary_deliveries enable row level security;

revoke all on table public.final_itinerary_deliveries from anon, authenticated;
grant select on public.final_itinerary_deliveries to authenticated;

create policy "traveler reads final itinerary delivery" on public.final_itinerary_deliveries for select to authenticated
  using (exists (
    select 1 from public.trip_requests t
    where t.id = trip_id and t.traveler_id = (select auth.uid())
  ));
