-- Allow Yelp restaurant evidence to be stored alongside the existing TripSync providers.
-- This migration changes only the provider allow-list; row ownership remains enforced by RLS.

alter table public.travel_option_snapshots
  drop constraint if exists travel_option_snapshots_provider_check;

alter table public.travel_option_snapshots
  add constraint travel_option_snapshots_provider_check
  check (provider in ('serpapi', 'duffel_test', 'google_places', 'yelp', 'sample_data'));
