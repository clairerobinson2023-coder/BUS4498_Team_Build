-- Private server-side state for the Google Calendar OAuth flow.
-- Tokens and OAuth state are never exposed through the Supabase Data API.
create table if not exists public.google_calendar_connections (
  id uuid primary key default gen_random_uuid(),
  traveler_id uuid not null unique references auth.users(id) on delete cascade,
  google_account_email text not null,
  google_account_sub text,
  refresh_token text not null,
  scope text not null default '',
  calendar_id text not null default 'primary',
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_synced_at timestamptz
);

create table if not exists public.google_calendar_oauth_states (
  id uuid primary key default gen_random_uuid(),
  traveler_id uuid not null references auth.users(id) on delete cascade,
  state_hash text not null unique,
  return_to text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.google_calendar_event_links (
  id uuid primary key default gen_random_uuid(),
  traveler_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references public.trip_requests(id) on delete cascade,
  item_key text not null,
  google_calendar_id text not null default 'primary',
  google_event_id text,
  google_event_etag text,
  category text not null default 'other',
  title text not null,
  event_payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'active', 'deleted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (traveler_id, trip_id, item_key)
);

alter table public.google_calendar_connections enable row level security;
alter table public.google_calendar_oauth_states enable row level security;
alter table public.google_calendar_event_links enable row level security;

revoke all on table public.google_calendar_connections, public.google_calendar_oauth_states, public.google_calendar_event_links from anon, authenticated;
