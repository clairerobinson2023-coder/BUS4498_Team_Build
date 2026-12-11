import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2.117.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

type Trip = {
  destination?: string;
  origin?: string;
  startDate?: string;
  endDate?: string;
  travelers?: string | number;
  budget?: string | number;
  transport?: string;
  lodging?: string;
  interests?: string;
  constraints?: string;
};

type Option = {
  provider: string;
  category: "flight" | "lodging" | "transportation" | "restaurant" | "attraction";
  external_id: string;
  name: string;
  estimated_price: number;
  currency: string;
  source_url: string | null;
  availability_note: string;
  payload: Record<string, unknown>;
  expires_at: string;
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function secret(name: string): string | undefined {
  if (name === "SUPABASE_SERVICE_ROLE_KEY") {
    const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed?.default) return parsed.default;
      } catch (_) {
        // Fall through to the compatibility variable.
      }
    }
  }
  return Deno.env.get(name) || (name === "SUPABASE_SERVICE_ROLE_KEY" ? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") : undefined);
}

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const serverKey = secret("SUPABASE_SERVICE_ROLE_KEY") || "";
const publishableKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
const server = createClient(supabaseUrl, serverKey);

async function signedInUser(request: Request): Promise<User | null> {
  const authorization = request.headers.get("Authorization");
  if (!authorization || !publishableKey) return null;
  const client = createClient(supabaseUrl, publishableKey, { global: { headers: { Authorization: authorization } } });
  const { data } = await client.auth.getUser();
  return data.user || null;
}

type CalendarDatePart = { date?: string; dateTime?: string; timeZone?: string };
type CalendarEventInput = { summary: string; description?: string; location?: string; category?: string; item_key?: string; start: CalendarDatePart; end: CalendarDatePart };

function calendarAppUrl(): string {
  return Deno.env.get("TRIPSYNC_APP_URL") || "https://clairerobinson2023-coder.github.io/BUS4498_Team_Build/";
}

function calendarRedirectUri(): string {
  return Deno.env.get("GOOGLE_CALENDAR_REDIRECT_URI") || `${supabaseUrl}/functions/v1/agent?calendar=callback`;
}

function googleCalendarConfig(): { clientId: string; clientSecret: string; redirectUri: string } {
  return { clientId: Deno.env.get("GOOGLE_CLIENT_ID") || "", clientSecret: Deno.env.get("GOOGLE_CLIENT_SECRET") || "", redirectUri: calendarRedirectUri() };
}

function safeCalendarReturnTo(value: unknown): string {
  const fallback = new URL(calendarAppUrl());
  try {
    const candidate = new URL(String(value || fallback.href), fallback.href);
    return candidate.origin === fallback.origin ? candidate.href : fallback.href;
  } catch (_) {
    return fallback.href;
  }
}

async function hashValue(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function calendarRedirect(returnTo: string, params: Record<string, string>): Response {
  const destination = new URL(safeCalendarReturnTo(returnTo));
  Object.entries(params).forEach(([key, value]) => destination.searchParams.set(key, value));
  return new Response(null, { status: 302, headers: { Location: destination.href, ...corsHeaders } });
}

function calendarConfigError(): string | null {
  const config = googleCalendarConfig();
  if (!config.clientId || !config.clientSecret) return "Google Calendar is not configured on the server yet.";
  return null;
}

async function handleCalendarConnectUrl(request: Request, body: Record<string, unknown>): Promise<Response> {
  const user = await signedInUser(request);
  if (!user) return json({ ok: false, status: "unauthorized", message: "Sign in to TripSync before connecting Google Calendar." }, 401);
  const configurationError = calendarConfigError();
  if (configurationError) return json({ ok: false, status: "configuration_required", message: configurationError }, 503);
  const rawState = `${crypto.randomUUID()}.${crypto.randomUUID()}`;
  const { error } = await server.from("google_calendar_oauth_states").insert({ traveler_id: user.id, state_hash: await hashValue(rawState), return_to: safeCalendarReturnTo(body.return_to), expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
  if (error) return json({ ok: false, status: "error", message: "Could not start the Google Calendar authorization flow." }, 500);
  const config = googleCalendarConfig();
  const params = new URLSearchParams({ client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code", access_type: "offline", prompt: "consent", include_granted_scopes: "true", scope: "openid email profile https://www.googleapis.com/auth/calendar.events", state: rawState });
  return json({ ok: true, authorization_url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
}

async function handleCalendarCallback(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const rawState = url.searchParams.get("state") || "";
  const stateHash = rawState ? await hashValue(rawState) : "";
  const { data: oauthState } = await server.from("google_calendar_oauth_states").select("id,traveler_id,return_to").eq("state_hash", stateHash).gt("expires_at", new Date().toISOString()).maybeSingle();
  const fallback = safeCalendarReturnTo(oauthState?.return_to);
  if (url.searchParams.get("error")) return calendarRedirect(fallback, { calendar: "error", reason: "Google authorization was cancelled." });
  if (!oauthState || !url.searchParams.get("code")) return calendarRedirect(fallback, { calendar: "error", reason: "The Google authorization response was not valid." });
  await server.from("google_calendar_oauth_states").delete().eq("id", oauthState.id);
  const config = googleCalendarConfig();
  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code: url.searchParams.get("code") || "", client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirectUri, grant_type: "authorization_code" }) });
    if (!tokenResponse.ok) return calendarRedirect(fallback, { calendar: "error", reason: "Google did not return an authorization token." });
    const token = await tokenResponse.json();
    const { data: previous } = await server.from("google_calendar_connections").select("refresh_token,google_account_sub").eq("traveler_id", oauthState.traveler_id).maybeSingle();
    const refreshToken = String(token.refresh_token || previous?.refresh_token || "");
    if (!refreshToken) return calendarRedirect(fallback, { calendar: "error", reason: "Google did not grant offline calendar access. Try connecting again." });
    const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${String(token.access_token || "")}` } });
    const profile = profileResponse.ok ? await profileResponse.json() : {};
    const accountSub = String(profile.sub || "");
    if (previous?.google_account_sub && accountSub && previous.google_account_sub !== accountSub) await server.from("google_calendar_event_links").delete().eq("traveler_id", oauthState.traveler_id);
    const { error } = await server.from("google_calendar_connections").upsert({ traveler_id: oauthState.traveler_id, google_account_email: String(profile.email || "Google account"), google_account_sub: accountSub || null, refresh_token: refreshToken, scope: String(token.scope || "https://www.googleapis.com/auth/calendar.events"), calendar_id: "primary", updated_at: new Date().toISOString() }, { onConflict: "traveler_id" });
    if (error) return calendarRedirect(fallback, { calendar: "error", reason: "TripSync could not save the Google Calendar connection." });
    return calendarRedirect(fallback, { calendar: "connected" });
  } catch (_) {
    return calendarRedirect(fallback, { calendar: "error", reason: "TripSync could not finish the Google Calendar connection." });
  }
}

async function calendarConnection(userId: string) {
  const { data, error } = await server.from("google_calendar_connections").select("traveler_id,google_account_email,google_account_sub,refresh_token,scope,calendar_id,connected_at,updated_at,last_synced_at").eq("traveler_id", userId).maybeSingle();
  if (error) throw new Error("Could not read the Google Calendar connection.");
  return data;
}

async function googleAccessToken(connection: Record<string, unknown>): Promise<string> {
  const config = googleCalendarConfig();
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: String(connection.refresh_token), grant_type: "refresh_token" }) });
  if (!response.ok) throw new Error("Google Calendar authorization expired. Disconnect and connect the account again.");
  const token = await response.json();
  return String(token.access_token || "");
}

async function googleCalendarFetch(connection: Record<string, unknown>, path: string, init: RequestInit = {}): Promise<Response> {
  const accessToken = await googleAccessToken(connection);
  const headers = new Headers(init.headers || {}); headers.set("Authorization", `Bearer ${accessToken}`); headers.set("Content-Type", "application/json");
  const response = await fetch(`https://www.googleapis.com/calendar/v3${path}`, { ...init, headers });
  if (response.status === 401) throw new Error("Google Calendar authorization expired. Disconnect and connect the account again.");
  return response;
}

function normalizedGoogleEvent(event: Record<string, unknown>): Record<string, unknown> {
  const extended = (event.extendedProperties || {}) as Record<string, unknown>;
  const privateProperties = (extended.private || {}) as Record<string, unknown>;
  return { id: event.id, etag: event.etag, summary: event.summary || "Untitled event", description: event.description || "", location: event.location || "", status: event.status || "confirmed", start: event.start || {}, end: event.end || {}, htmlLink: event.htmlLink || "", category: privateProperties.tripsync_category || "other", tripId: privateProperties.tripsync_trip_id || null, itemKey: privateProperties.tripsync_item_key || null, source: "google" };
}

function validCalendarPart(part: unknown): CalendarDatePart {
  if (!part || typeof part !== "object") throw new Error("Calendar events need a start and end.");
  const value = part as CalendarDatePart;
  if (!value.date && !value.dateTime) throw new Error("Calendar events need a start and end.");
  return value.date ? { date: String(value.date) } : { dateTime: String(value.dateTime), timeZone: value.timeZone ? String(value.timeZone) : undefined };
}

function safeCalendarEvent(input: unknown): CalendarEventInput {
  if (!input || typeof input !== "object") throw new Error("Calendar event details are missing.");
  const value = input as CalendarEventInput;
  const summary = String(value.summary || "").trim();
  if (!summary || summary.length > 180) throw new Error("Calendar event names must be between 1 and 180 characters.");
  return { summary, description: String(value.description || "").slice(0, 4000), location: String(value.location || "").slice(0, 500), category: String(value.category || "other").slice(0, 40), item_key: String(value.item_key || "").slice(0, 220), start: validCalendarPart(value.start), end: validCalendarPart(value.end) };
}

async function calendarApproval(userId: string, tripId: string, decisionKey: string): Promise<boolean> {
  const { data } = await server.from("human_decisions").select("id").eq("trip_id", tripId).eq("decision_type", "calendar").eq("decision_key", decisionKey).eq("decision", "approved").eq("decided_by", userId).maybeSingle();
  return Boolean(data);
}

async function ownsTrip(userId: string, tripId: string): Promise<boolean> {
  const { data } = await server.from("trip_requests").select("id").eq("id", tripId).eq("traveler_id", userId).maybeSingle();
  return Boolean(data);
}

async function reserveCalendarLink(userId: string, tripId: string, itemKey: string, event: CalendarEventInput) {
  const { data: existing } = await server.from("google_calendar_event_links").select("*").eq("traveler_id", userId).eq("trip_id", tripId).eq("item_key", itemKey).maybeSingle();
  if (existing) return { existing, reserved: false };
  const { data, error } = await server.from("google_calendar_event_links").insert({ traveler_id: userId, trip_id: tripId, item_key: itemKey, category: event.category || "other", title: event.summary, event_payload: event, status: "pending" }).select("*").single();
  if (error?.code === "23505") {
    const { data: duplicate } = await server.from("google_calendar_event_links").select("*").eq("traveler_id", userId).eq("trip_id", tripId).eq("item_key", itemKey).maybeSingle();
    return { existing: duplicate, reserved: false };
  }
  if (error) throw new Error("Could not reserve this event without creating a duplicate.");
  return { existing: data, reserved: true };
}

async function createCalendarEvent(userId: string, tripId: string, itemKey: string, eventInput: unknown, connection: Record<string, unknown>): Promise<Record<string, unknown>> {
  const event = safeCalendarEvent(eventInput); const reservation = await reserveCalendarLink(userId, tripId, itemKey, event);
  if (!reservation.reserved && reservation.existing?.status === "active") return { created: false, duplicate: true, event_id: reservation.existing.google_event_id, item_key: itemKey };
  if (!reservation.reserved && reservation.existing?.status === "pending") return { created: false, pending: true, item_key: itemKey };
  const calendarId = encodeURIComponent(String(connection.calendar_id || "primary"));
  const googleEvent = { summary: event.summary, description: event.description, location: event.location, start: event.start, end: event.end, extendedProperties: { private: { tripsync: "true", tripsync_trip_id: tripId, tripsync_item_key: itemKey, tripsync_category: event.category || "other" } } };
  const response = await googleCalendarFetch(connection, `/calendars/${calendarId}/events?sendUpdates=none`, { method: "POST", body: JSON.stringify(googleEvent) });
  if (!response.ok) { await server.from("google_calendar_event_links").delete().eq("id", reservation.existing.id); throw new Error("Google Calendar did not create the event."); }
  const created = await response.json();
  await server.from("google_calendar_event_links").update({ google_event_id: created.id, google_event_etag: created.etag || null, status: "active", event_payload: event, updated_at: new Date().toISOString() }).eq("id", reservation.existing.id);
  return { created: true, duplicate: false, item_key: itemKey, event: normalizedGoogleEvent(created) };
}

async function handleCalendarStatus(request: Request): Promise<Response> {
  const user = await signedInUser(request); if (!user) return json({ ok: false, status: "unauthorized", message: "Sign in to TripSync first." }, 401);
  const connection = await calendarConnection(user.id); return json({ ok: true, connected: Boolean(connection), account: connection?.google_account_email || null, calendar_id: connection?.calendar_id || null, connected_at: connection?.connected_at || null, last_synced_at: connection?.last_synced_at || null });
}

async function handleCalendarEvents(request: Request, body: Record<string, unknown>): Promise<Response> {
  const user = await signedInUser(request); if (!user) return json({ ok: false, status: "unauthorized", message: "Sign in to TripSync first." }, 401);
  const connection = await calendarConnection(user.id); if (!connection) return json({ ok: false, status: "not_connected", message: "Connect Google Calendar before loading events." }, 409);
  const start = String(body.time_min || new Date(Date.now() - 30 * 86400000).toISOString()); const end = String(body.time_max || new Date(Date.now() + 365 * 86400000).toISOString()); const params = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", showDeleted: "false", maxResults: "250", timeMin: start, timeMax: end });
  const response = await googleCalendarFetch(connection, `/calendars/${encodeURIComponent(String(connection.calendar_id || "primary"))}/events?${params.toString()}`);
  if (!response.ok) return json({ ok: false, status: "google_error", message: "Google Calendar could not return events." }, response.status);
  const result = await response.json(); await server.from("google_calendar_connections").update({ last_synced_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("traveler_id", user.id); return json({ ok: true, events: (result.items || []).map(normalizedGoogleEvent), time_min: start, time_max: end });
}

async function handleCalendarInsert(request: Request, body: Record<string, unknown>): Promise<Response> {
  const user = await signedInUser(request); if (!user) return json({ ok: false, status: "unauthorized", message: "Sign in to TripSync first." }, 401);
  const tripId = String(body.trip_id || ""); const itemKey = String(body.item_key || ""); const decisionKey = String(body.decision_key || `add:${itemKey}`); if (!tripId || !itemKey || !await ownsTrip(user.id, tripId)) return json({ ok: false, status: "invalid", message: "This calendar item is not attached to the signed-in traveler’s trip." }, 400); if (!await calendarApproval(user.id, tripId, decisionKey)) return json({ ok: false, status: "approval_required", message: "Traveler approval is required before writing to Google Calendar." }, 403);
  const connection = await calendarConnection(user.id); if (!connection) return json({ ok: false, status: "not_connected", message: "Connect Google Calendar before adding events." }, 409);
  try { return json({ ok: true, ...(await createCalendarEvent(user.id, tripId, itemKey, body.event, connection)) }); } catch (error) { return json({ ok: false, status: "error", message: error instanceof Error ? error.message : "Could not add the event." }, 500); }
}

async function handleCalendarBatch(request: Request, body: Record<string, unknown>): Promise<Response> {
  const user = await signedInUser(request); if (!user) return json({ ok: false, status: "unauthorized", message: "Sign in to TripSync first." }, 401);
  const tripId = String(body.trip_id || ""); const decisionKey = String(body.decision_key || `batch:${tripId}`); if (!tripId || !await ownsTrip(user.id, tripId)) return json({ ok: false, status: "invalid", message: "This trip is not owned by the signed-in traveler." }, 400); if (!await calendarApproval(user.id, tripId, decisionKey)) return json({ ok: false, status: "approval_required", message: "Traveler approval is required before writing to Google Calendar." }, 403);
  const connection = await calendarConnection(user.id); if (!connection) return json({ ok: false, status: "not_connected", message: "Connect Google Calendar before adding events." }, 409);
  const events = Array.isArray(body.events) ? body.events : []; const results: Record<string, unknown>[] = []; for (const value of events) { const item = value as Record<string, unknown>; const itemKey = String(item.item_key || ""); if (!itemKey) continue; try { results.push(await createCalendarEvent(user.id, tripId, itemKey, item.event, connection)); } catch (error) { results.push({ item_key: itemKey, created: false, error: error instanceof Error ? error.message : "Could not add this event." }); } } return json({ ok: true, results });
}

async function handleCalendarUpdate(request: Request, body: Record<string, unknown>): Promise<Response> {
  const user = await signedInUser(request); if (!user) return json({ ok: false, status: "unauthorized", message: "Sign in to TripSync first." }, 401);
  const googleEventId = String(body.google_event_id || ""); const { data: link } = await server.from("google_calendar_event_links").select("*").eq("traveler_id", user.id).eq("google_event_id", googleEventId).maybeSingle(); if (!link) return json({ ok: false, status: "not_found", message: "TripSync can only edit events it created." }, 404);
  const decisionKey = String(body.decision_key || `edit:${googleEventId}`); if (!await calendarApproval(user.id, link.trip_id, decisionKey)) return json({ ok: false, status: "approval_required", message: "Traveler confirmation is required before editing Google Calendar." }, 403); const connection = await calendarConnection(user.id); if (!connection) return json({ ok: false, status: "not_connected", message: "Connect Google Calendar before editing events." }, 409);
  try { const event = safeCalendarEvent(body.event); const response = await googleCalendarFetch(connection, `/calendars/${encodeURIComponent(String(connection.calendar_id || "primary"))}/events/${encodeURIComponent(googleEventId)}`, { method: "PUT", body: JSON.stringify({ summary: event.summary, description: event.description, location: event.location, start: event.start, end: event.end, extendedProperties: { private: { tripsync: "true", tripsync_trip_id: link.trip_id, tripsync_item_key: link.item_key, tripsync_category: event.category || link.category } } }) }); if (!response.ok) return json({ ok: false, status: "google_error", message: "Google Calendar did not update the event." }, response.status); const updated = await response.json(); await server.from("google_calendar_event_links").update({ title: event.summary, category: event.category || link.category, event_payload: event, google_event_etag: updated.etag || null, updated_at: new Date().toISOString() }).eq("id", link.id); return json({ ok: true, event: normalizedGoogleEvent(updated) }); } catch (error) { return json({ ok: false, status: "error", message: error instanceof Error ? error.message : "Could not update the event." }, 500); }
}

async function handleCalendarDelete(request: Request, body: Record<string, unknown>): Promise<Response> {
  const user = await signedInUser(request); if (!user) return json({ ok: false, status: "unauthorized", message: "Sign in to TripSync first." }, 401);
  const googleEventId = String(body.google_event_id || ""); const { data: link } = await server.from("google_calendar_event_links").select("*").eq("traveler_id", user.id).eq("google_event_id", googleEventId).maybeSingle(); if (!link) return json({ ok: false, status: "not_found", message: "TripSync can only delete events it created." }, 404);
  const decisionKey = String(body.decision_key || `delete:${googleEventId}`); if (!await calendarApproval(user.id, link.trip_id, decisionKey)) return json({ ok: false, status: "approval_required", message: "Traveler confirmation is required before deleting a Google Calendar event." }, 403); const connection = await calendarConnection(user.id); if (!connection) return json({ ok: false, status: "not_connected", message: "Connect Google Calendar before deleting events." }, 409);
  try { const response = await googleCalendarFetch(connection, `/calendars/${encodeURIComponent(String(connection.calendar_id || "primary"))}/events/${encodeURIComponent(googleEventId)}`, { method: "DELETE" }); if (!response.ok && response.status !== 410 && response.status !== 404) return json({ ok: false, status: "google_error", message: "Google Calendar did not delete the event." }, response.status); await server.from("google_calendar_event_links").update({ status: "deleted", updated_at: new Date().toISOString() }).eq("id", link.id); return json({ ok: true, deleted: true, google_event_id: googleEventId }); } catch (error) { return json({ ok: false, status: "error", message: error instanceof Error ? error.message : "Could not delete the event." }, 500); }
}

async function handleCalendarDisconnect(request: Request): Promise<Response> {
  const user = await signedInUser(request); if (!user) return json({ ok: false, status: "unauthorized", message: "Sign in to TripSync first." }, 401); const connection = await calendarConnection(user.id); if (!connection) return json({ ok: true, connected: false });
  try { await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(String(connection.refresh_token))}`, { method: "POST" }); } catch (_) { /* Local disconnect still removes TripSync's stored token. */ }
  await server.from("google_calendar_connections").delete().eq("traveler_id", user.id); await server.from("google_calendar_event_links").delete().eq("traveler_id", user.id); return json({ ok: true, connected: false });
}

async function handleCalendarAction(request: Request, body: Record<string, unknown>): Promise<Response> {
  const action = String(body.action || "");
  if (action === "calendar_connect_url") return handleCalendarConnectUrl(request, body);
  if (action === "calendar_status") return handleCalendarStatus(request);
  if (action === "calendar_events") return handleCalendarEvents(request, body);
  if (action === "calendar_insert") return handleCalendarInsert(request, body);
  if (action === "calendar_insert_batch") return handleCalendarBatch(request, body);
  if (action === "calendar_update") return handleCalendarUpdate(request, body);
  if (action === "calendar_delete") return handleCalendarDelete(request, body);
  if (action === "calendar_disconnect") return handleCalendarDisconnect(request);
  return json({ ok: false, status: "invalid", message: "Unknown Google Calendar action." }, 400);
}

async function settings(): Promise<Record<string, unknown>> {
  const { data } = await server.from("agent_settings").select("key,value");
  return Object.fromEntries((data || []).map((row) => [row.key, row.value]));
}

function validateTrip(trip: Trip): string[] {
  const reasons: string[] = [];
  if (!trip.destination || !trip.origin) reasons.push("destination and origin are required");
  if (!trip.startDate || !trip.endDate) reasons.push("start and end dates are required");
  if (trip.startDate && trip.endDate && trip.endDate < trip.startDate) reasons.push("end date must be on or after start date");
  if (!Number(trip.budget) || Number(trip.budget) <= 0) reasons.push("budget must be a positive number");
  if (!trip.interests) reasons.push("at least one interest is required");
  return reasons;
}

function airportName(city: string | undefined, code: string): string {
  const known: Record<string, string> = { SEA: "Seattle–Tacoma International Airport", YVR: "Vancouver International Airport", LAX: "Los Angeles International Airport", PDX: "Portland International Airport", SFO: "San Francisco International Airport", JFK: "John F. Kennedy International Airport", SAN: "San Diego International Airport", AUS: "Austin–Bergstrom International Airport", ORD: "O'Hare International Airport", MIA: "Miami International Airport", KIX: "Kansai International Airport", LIS: "Humberto Delgado Airport", CDG: "Charles de Gaulle Airport", LHR: "Heathrow Airport", FCO: "Leonardo da Vinci–Fiumicino Airport", BCN: "Barcelona–El Prat Airport", MEX: "Mexico City International Airport", SYD: "Sydney Kingsford Smith Airport" };
  return known[code] || `${city || "Destination"} airport`;
}

type RestaurantProfile = { name: string; address: string; averagePrice?: number; sourceUrl?: string };
type StayProfile = { name: string; address: string; nightlyPrice: number; sourceUrl?: string };
const specificRestaurantProfiles: Record<string, RestaurantProfile[]> = {
  "los angeles": [{ name: "République", address: "624 S La Brea Ave, Los Angeles, CA 90036", averagePrice: 42, sourceUrl: "https://republiquela.com/" }, { name: "Grand Central Market", address: "317 S Broadway, Los Angeles, CA 90013", averagePrice: 24, sourceUrl: "https://grandcentralmarket.com/" }, { name: "Bestia", address: "2121 E 7th Pl, Los Angeles, CA 90021", averagePrice: 68, sourceUrl: "https://bestiala.com/" }],
  vancouver: [{ name: "Jam Cafe", address: "556 Beatty St, Vancouver, BC V6B 2L3", averagePrice: 24, sourceUrl: "https://jamcafes.com/" }, { name: "Miku Vancouver", address: "200 Granville St, Vancouver, BC V6C 1S4", averagePrice: 62, sourceUrl: "https://mikurestaurant.com/" }, { name: "Phnom Penh", address: "244 E Georgia St, Vancouver, BC V6A 1Z7", averagePrice: 31, sourceUrl: "https://phnompenhrestaurant.ca/" }],
  portland: [{ name: "Pine State Biscuits", address: "2204 NE Alberta St, Portland, OR 97211", averagePrice: 18, sourceUrl: "https://pinestatebiscuits.com/" }, { name: "Nong's Khao Man Gai", address: "609 SE Ankeny St, Portland, OR 97214", averagePrice: 22, sourceUrl: "https://www.nongskhaomangai.com/" }, { name: "Le Pigeon", address: "738 E Burnside St, Portland, OR 97214", averagePrice: 82, sourceUrl: "https://lepigeon.com/" }],
  "new york": [{ name: "Russ & Daughters Cafe", address: "127 Orchard St, New York, NY 10002", averagePrice: 28, sourceUrl: "https://www.russanddaughterscafe.com/" }, { name: "Chelsea Market", address: "75 9th Ave, New York, NY 10011", averagePrice: 24, sourceUrl: "https://www.chelseamarket.com/" }, { name: "Los Tacos No. 1", address: "75 9th Ave, New York, NY 10011", averagePrice: 18, sourceUrl: "https://www.lostacos1.com/location/los-tacos-chelsea-market/" }],
  "san diego": [{ name: "Morning Glory", address: "550 W Date St, San Diego, CA 92101", averagePrice: 32, sourceUrl: "https://morninggloryrestaurant.com/" }, { name: "Liberty Public Market", address: "2820 Historic Decatur Rd, San Diego, CA 92106", averagePrice: 24, sourceUrl: "https://libertypublicmarkets.com/" }, { name: "Ironside Fish & Oyster", address: "1654 India St, San Diego, CA 92101", averagePrice: 58, sourceUrl: "https://ironsidefishandoyster.com/" }],
  austin: [{ name: "Jo's Coffee", address: "1300 S Congress Ave, Austin, TX 78704", averagePrice: 12, sourceUrl: "https://www.joscoffee.com/" }, { name: "Veracruz All Natural", address: "1704 E Cesar Chavez St, Austin, TX 78702", averagePrice: 18, sourceUrl: "https://veracruzallnatural.com/" }, { name: "Franklin Barbecue", address: "900 E 11th St, Austin, TX 78702", averagePrice: 38, sourceUrl: "https://franklinbbq.com/" }],
  chicago: [{ name: "Lou Mitchell's", address: "565 W Jackson Blvd, Chicago, IL 60661", averagePrice: 20, sourceUrl: "https://www.loumitchellsrestaurant.com/" }, { name: "Time Out Market Chicago", address: "916 W Fulton Market, Chicago, IL 60607", averagePrice: 32, sourceUrl: "https://www.timeoutmarket.com/chicago/" }, { name: "Pequod's Pizza", address: "2207 N Clybourn Ave, Chicago, IL 60614", averagePrice: 38, sourceUrl: "https://pequodspizza.com/" }],
  miami: [{ name: "Zak the Baker", address: "295 NW 26th St, Miami, FL 33127", averagePrice: 18, sourceUrl: "https://zakthebaker.com/" }, { name: "Versailles Restaurant", address: "3555 SW 8th St, Miami, FL 33135", averagePrice: 28, sourceUrl: "https://www.versaillesrestaurant.com/" }, { name: "Joe's Stone Crab", address: "11 Washington Ave, Miami Beach, FL 33139", averagePrice: 85, sourceUrl: "https://joesstonecrab.com/" }],
  kyoto: [{ name: "Nishiki Market food stalls", address: "Nishikikoji-dori, Nakagyo Ward, Kyoto", averagePrice: 16, sourceUrl: "https://www.kyoto-nishiki.or.jp/en/" }, { name: "Omen Ginkakuji", address: "36 Ginkakuji-cho, Sakyo Ward, Kyoto", averagePrice: 24, sourceUrl: "https://omen.co.jp/" }, { name: "Izuu", address: "367 Kiyamachi, Shimogyo Ward, Kyoto", averagePrice: 55, sourceUrl: "https://www.izuu.jp/" }],
  lisbon: [{ name: "Pastéis de Belém", address: "Rua de Belém 84-92, Lisbon", averagePrice: 10, sourceUrl: "https://pasteisdebelem.pt/" }, { name: "Time Out Market Lisboa", address: "Av. 24 de Julho 49, Lisbon", averagePrice: 24, sourceUrl: "https://www.timeoutmarket.com/lisboa/" }, { name: "Cervejaria Ramiro", address: "Av. Alm. Reis 1 H, Lisbon", averagePrice: 48, sourceUrl: "https://www.cervejariaramiro.com/" }],
  paris: [{ name: "Café de Flore", address: "172 Boulevard Saint-Germain, Paris", averagePrice: 24, sourceUrl: "https://cafedeflore.fr/" }, { name: "Bouillon Pigalle", address: "22 Boulevard de Clichy, Paris", averagePrice: 22, sourceUrl: "https://bouillonlesite.com/" }, { name: "L'As du Fallafel", address: "34 Rue des Rosiers, Paris", averagePrice: 15, sourceUrl: "https://www.lasdufallafel.fr/" }],
  london: [{ name: "Dishoom Shoreditch", address: "7 Boundary St, London E2 7JE", averagePrice: 28, sourceUrl: "https://www.dishoom.com/shoreditch/" }, { name: "Borough Market", address: "8 Southwark St, London SE1 1TL", averagePrice: 24, sourceUrl: "https://boroughmarket.org.uk/" }, { name: "Padella", address: "6 Southwark St, London SE1 1TQ", averagePrice: 38, sourceUrl: "https://www.padella.co/" }],
  rome: [{ name: "Pizzarium Bonci", address: "Via della Meloria 43, Rome", averagePrice: 18, sourceUrl: "https://www.bonci.it/" }, { name: "Mercato Testaccio", address: "Via Beniamino Franklin, Rome", averagePrice: 22, sourceUrl: "https://www.mercatoditestaccio.it/" }, { name: "Roscioli Salumeria con Cucina", address: "Via dei Giubbonari 21/22, Rome", averagePrice: 58, sourceUrl: "https://salumeriaroscioli.com/" }],
  barcelona: [{ name: "Granja M. Viader", address: "Carrer d'en Xuclà 4-6, Barcelona", averagePrice: 14, sourceUrl: "https://granjaviader.cat/" }, { name: "La Boqueria", address: "La Rambla 91, Barcelona", averagePrice: 22, sourceUrl: "https://www.boqueria.barcelona/" }, { name: "Can Culleretes", address: "Carrer d'en Quintana 5, Barcelona", averagePrice: 42, sourceUrl: "https://culleretes.com/" }],
  "mexico city": [{ name: "Panadería Rosetta", address: "Colima 179, Roma Norte, Mexico City", averagePrice: 18, sourceUrl: "https://panaderiarosetta.com/" }, { name: "Mercado de Coyoacán", address: "Ignacio Allende s/n, Coyoacán, Mexico City", averagePrice: 16, sourceUrl: "https://www.mexicocity.gob.mx/" }, { name: "Contramar", address: "Durango 200, Roma Norte, Mexico City", averagePrice: 55, sourceUrl: "https://contramar.com.mx/" }],
  sydney: [{ name: "Bills Surry Hills", address: "433-435 Elizabeth St, Surry Hills NSW", averagePrice: 32, sourceUrl: "https://www.bills.com.au/" }, { name: "The Rocks Market", address: "George St, The Rocks NSW", averagePrice: 26, sourceUrl: "https://www.therocks.com/whats-on/the-rocks-markets" }, { name: "The Apollo", address: "44 Macleay St, Potts Point NSW", averagePrice: 62, sourceUrl: "https://www.theapollo.com.au/" }],
};
function specificRestaurants(city: string, fallback: RestaurantProfile[] = []): RestaurantProfile[] { return specificRestaurantProfiles[city.toLowerCase()] || fallback; }

const specificStayProfiles: Record<string, StayProfile[]> = {
  "los angeles": [{ name: "The Hoxton, DTLA", address: "1060 S Broadway, Los Angeles, CA 90015", nightlyPrice: 285, sourceUrl: "https://thehoxton.com/los-angeles/downtown-la/" }, { name: "Shutters on the Beach", address: "1 Pico Blvd, Santa Monica, CA 90405", nightlyPrice: 625, sourceUrl: "https://www.shuttersonthebeach.com/" }, { name: "Palihotel Melrose", address: "7950 Melrose Ave, Los Angeles, CA 90046", nightlyPrice: 248, sourceUrl: "https://www.palihotel.com/melrose" }],
  vancouver: [{ name: "Fairmont Hotel Vancouver", address: "900 W Georgia St, Vancouver, BC V6C 2W6", nightlyPrice: 310, sourceUrl: "https://www.fairmont.com/hotel-vancouver/" }, { name: "The Sylvia Hotel", address: "1154 Gilford St, Vancouver, BC V6G 2P6", nightlyPrice: 205, sourceUrl: "https://www.sylviahotel.com/" }, { name: "OPUS Vancouver", address: "322 Davie St, Vancouver, BC V6B 5Z6", nightlyPrice: 265, sourceUrl: "https://www.opushotel.com/" }],
  portland: [{ name: "The Hoxton, Portland", address: "15 NW 4th Ave, Portland, OR 97209", nightlyPrice: 215, sourceUrl: "https://thehoxton.com/portland/" }, { name: "Hotel Lucia", address: "400 SW Broadway, Portland, OR 97205", nightlyPrice: 190, sourceUrl: "https://www.hotellucia.com/" }, { name: "Jupiter NEXT", address: "910 E Burnside St, Portland, OR 97214", nightlyPrice: 175, sourceUrl: "https://www.jupiterhotel.com/jupiter-next/" }],
  "new york": [{ name: "The Beekman, a Thompson Hotel", address: "123 Nassau St, New York, NY 10038", nightlyPrice: 465, sourceUrl: "https://www.hyatt.com/thompson-hotels/en-US/nycob-the-beekman" }, { name: "The Standard, High Line", address: "848 Washington St, New York, NY 10014", nightlyPrice: 395, sourceUrl: "https://www.standardhotels.com/new-york/properties/high-line" }, { name: "Lotte New York Palace", address: "455 Madison Ave, New York, NY 10022", nightlyPrice: 520, sourceUrl: "https://www.lottenypalace.com/" }],
  "san diego": [{ name: "The Pendry San Diego", address: "550 J St, San Diego, CA 92101", nightlyPrice: 365, sourceUrl: "https://www.pendry.com/san-diego/" }, { name: "Hotel del Coronado", address: "1500 Orange Ave, Coronado, CA 92118", nightlyPrice: 510, sourceUrl: "https://www.hoteldel.com/" }, { name: "The Pearl Hotel", address: "1410 Rosecrans St, San Diego, CA 92106", nightlyPrice: 185, sourceUrl: "https://thepearlhotel.com/" }],
  austin: [{ name: "South Congress Hotel", address: "1603 S Congress Ave, Austin, TX 78704", nightlyPrice: 320, sourceUrl: "https://southcongresshotel.com/" }, { name: "The LINE Austin", address: "111 E Cesar Chavez St, Austin, TX 78701", nightlyPrice: 245, sourceUrl: "https://www.thelinehotel.com/austin/" }, { name: "Hotel San Jose", address: "1316 S Congress Ave, Austin, TX 78704", nightlyPrice: 225, sourceUrl: "https://www.bunkhousehotels.com/hotel-san-jose" }],
  chicago: [{ name: "The Hoxton, Chicago", address: "200 N Green St, Chicago, IL 60607", nightlyPrice: 265, sourceUrl: "https://thehoxton.com/chicago/" }, { name: "The Langham, Chicago", address: "330 N Wabash Ave, Chicago, IL 60611", nightlyPrice: 545, sourceUrl: "https://www.langhamhotels.com/en/the-langham/chicago/" }, { name: "Freehand Chicago", address: "19 E Ohio St, Chicago, IL 60611", nightlyPrice: 145, sourceUrl: "https://freehandhotels.com/chicago/" }],
  miami: [{ name: "The Standard Spa, Miami Beach", address: "40 Island Ave, Miami Beach, FL 33139", nightlyPrice: 345, sourceUrl: "https://www.standardhotels.com/miami/properties/miami-beach" }, { name: "The Betsy Hotel", address: "1440 Ocean Dr, Miami Beach, FL 33139", nightlyPrice: 425, sourceUrl: "https://www.thebetsyhotel.com/" }, { name: "Life House, Little Havana", address: "528 SW 9th Ave, Miami, FL 33130", nightlyPrice: 170, sourceUrl: "https://www.lifehousehotels.com/hotels/little-havana" }],
  kyoto: [{ name: "The Ritz-Carlton, Kyoto", address: "Kamogawa Nijo-Ohashi Hotori, Nakagyo-ku, Kyoto", nightlyPrice: 690, sourceUrl: "https://www.ritzcarlton.com/en/hotels/japan/kyoto/" }, { name: "Ace Hotel Kyoto", address: "245-2 Kurumaya-cho, Nakagyo-ku, Kyoto", nightlyPrice: 285, sourceUrl: "https://acehotel.com/kyoto/" }, { name: "Hotel Kanra Kyoto", address: "190 Kitamachi, Shimogyo-ku, Kyoto", nightlyPrice: 240, sourceUrl: "https://www.hotelkanra.jp/en/" }],
  lisbon: [{ name: "Memmo Alfama", address: "Travessa das Merceeiras 27, Lisbon", nightlyPrice: 245, sourceUrl: "https://www.memmohotels.com/en/memmo-alfama" }, { name: "The Lumiares Hotel & Spa", address: "Rua do Diário de Notícias 142, Lisbon", nightlyPrice: 285, sourceUrl: "https://www.thelumiares.com/" }, { name: "Hotel da Baixa", address: "Rua da Prata 231, Lisbon", nightlyPrice: 175, sourceUrl: "https://www.hoteldabaixa.com/" }],
  paris: [{ name: "Hôtel des Grands Boulevards", address: "17 Boulevard Poissonnière, Paris", nightlyPrice: 330, sourceUrl: "https://www.grandsboulevardshotel.com/" }, { name: "Hôtel Providence", address: "90 Rue René Boulanger, Paris", nightlyPrice: 285, sourceUrl: "https://www.hotelprovidenceparis.com/" }, { name: "Hôtel Panache", address: "1 Rue du Faubourg Montmartre, Paris", nightlyPrice: 245, sourceUrl: "https://www.hotelpanache.com/" }],
  london: [{ name: "The Hoxton, Shoreditch", address: "199-206 High Holborn, London WC1V 7BD", nightlyPrice: 290, sourceUrl: "https://thehoxton.com/london/shoreditch/" }, { name: "The Resident Covent Garden", address: "51 Bedford St, London WC2E 9HA", nightlyPrice: 255, sourceUrl: "https://www.residenceshotels.com/hotel/the-resident-covent-garden/" }, { name: "The Savoy", address: "Strand, London WC2R 0EZ", nightlyPrice: 780, sourceUrl: "https://www.thesavoylondon.com/" }],
  rome: [{ name: "The Hoxton, Rome", address: "Largo Benedetto Marcello 220, Rome", nightlyPrice: 245, sourceUrl: "https://thehoxton.com/rome/" }, { name: "Hotel de Russie", address: "Via del Babuino 9, Rome", nightlyPrice: 620, sourceUrl: "https://www.roccofortehotels.com/hotels-and-resorts/hotel-de-russie/" }, { name: "The Fifteen Keys Hotel", address: "Via Urbana 6/7, Rome", nightlyPrice: 225, sourceUrl: "https://www.thefifteenkeys.com/" }],
  barcelona: [{ name: "The Barcelona EDITION", address: "Avinguda de Francesc Cambó 14, Barcelona", nightlyPrice: 390, sourceUrl: "https://www.editionhotels.com/barcelona/" }, { name: "Casa Bonay", address: "Gran Via de les Corts Catalanes 700, Barcelona", nightlyPrice: 235, sourceUrl: "https://www.casabonay.com/" }, { name: "Hotel Brummell", address: "Carrer Nou de la Rambla 174, Barcelona", nightlyPrice: 180, sourceUrl: "https://hotelbrummell.com/" }],
  "mexico city": [{ name: "Nima Local House Hotel", address: "Jalapa 208, Roma Norte, Mexico City", nightlyPrice: 290, sourceUrl: "https://nimalocalhouse.com/" }, { name: "Casa Polanco", address: "Luis G. Urbina 84, Polanco, Mexico City", nightlyPrice: 410, sourceUrl: "https://www.casapolanco.com/" }, { name: "Hotel Carlota", address: "Rio Amazonas 73, Cuauhtémoc, Mexico City", nightlyPrice: 145, sourceUrl: "https://www.hotelcarlota.com/" }],
  sydney: [{ name: "The Old Clare Hotel", address: "1 Kensington St, Chippendale NSW", nightlyPrice: 285, sourceUrl: "https://theoldclarehotel.com.au/" }, { name: "The Langham, Sydney", address: "89-113 Kent St, Millers Point NSW", nightlyPrice: 520, sourceUrl: "https://www.langhamhotels.com/en/the-langham/sydney/" }, { name: "Ovolo Woolloomooloo", address: "6 Cowper Wharf Road, Woolloomooloo NSW", nightlyPrice: 250, sourceUrl: "https://ovolohotels.com/ovolo/woolloomooloo/" }],
};
function specificStays(city: string, fallback: StayProfile[] = []): StayProfile[] { return specificStayProfiles[city.toLowerCase()] || fallback; }

type DestinationProfile = {
  city: string;
  airport: string;
  neighborhoods: string[];
  restaurants: RestaurantProfile[];
  attractions: Array<{ name: string; address: string }>;
};

function destinationProfile(destination: string | undefined): DestinationProfile {
  const city = String(destination || "Your destination").trim() || "Your destination";
  const key = city.toLowerCase();
  if (key.includes("los angeles") || key === "la") return {
    city: "Los Angeles", airport: "LAX", neighborhoods: ["Santa Monica", "Silver Lake", "Arts District", "Venice"],
    restaurants: specificRestaurants("Los Angeles"),
    attractions: [
      { name: "Santa Monica waterfront walk", address: "Santa Monica, Los Angeles" },
      { name: "Griffith Observatory overlook", address: "Griffith Park, Los Angeles" },
      { name: "Downtown arts afternoon", address: "Downtown Los Angeles" },
      { name: "Venice Beach boardwalk", address: "Venice, Los Angeles" },
    ],
  };
  if (key.includes("vancouver")) return {
    city: "Vancouver", airport: "YVR", neighborhoods: ["Granville Island", "Main Street", "Canada Place", "North Shore"],
    restaurants: specificRestaurants("Vancouver"),
    attractions: [
      { name: "Stanley Park seawall", address: "Stanley Park, Vancouver" },
      { name: "Museum and waterfront afternoon", address: "Vancouver waterfront" },
      { name: "Granville Island studios", address: "Granville Island, Vancouver" },
      { name: "North Shore lookout", address: "North Vancouver" },
    ],
  };
  return {
    city,
    airport: city.replace(/[^a-z]/gi, "").slice(0, 3).toUpperCase() || "DST",
    neighborhoods: ["central district", "waterfront district", "old town", "local market"],
    restaurants: specificRestaurants(city, [
      { name: `${city} neighborhood kitchen`, address: `Central district, ${city}`, averagePrice: 32 },
      { name: `${city} market hall`, address: `Local market, ${city}`, averagePrice: 24 },
      { name: `${city} local table`, address: `Waterfront district, ${city}`, averagePrice: 48 },
    ]),
    attractions: [
      { name: `${city} city walk`, address: `Central district, ${city}` },
      { name: `${city} cultural center`, address: `Arts district, ${city}` },
      { name: `${city} scenic lookout`, address: `Waterfront district, ${city}` },
      { name: `${city} local market`, address: `Old town, ${city}` },
    ],
  };
}

function optionDestination(option: Option): string {
  return String(option.payload?.destination || "").trim().toLowerCase();
}

function destinationKey(value: string | undefined): string {
  return destinationProfile(value).city.toLowerCase();
}

function optionBelongsToTrip(option: Option, trip: Trip): boolean {
  const marked = optionDestination(option);
  if (marked) return destinationKey(marked) === destinationKey(trip.destination);
  return !option.payload?.sample_fallback && !option.payload?.test_mode;
}

function sampleOptions(trip: Trip): Option[] {
  const profile = destinationProfile(trip.destination);
  const budget = Number(trip.budget || 0);
  const expiry = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
  const origin = String(trip.origin || "Origin").slice(0, 3).toUpperCase();
  const destination = profile.airport;
  const originAirport = airportName(trip.origin, origin);
  const destinationAirport = airportName(profile.city, destination);
  const slug = profile.city.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "destination";
  const flight = (id: string, name: string, price: number, outbound: string, inbound: string) => ({ provider: "duffel_test", category: "flight" as const, external_id: id, name, estimated_price: Math.round(price), currency: "USD", source_url: "https://duffel.com/docs/guides/test-mode", availability_note: "Made-up test data; not a real offer.", payload: { test_mode: true, destination: profile.city, airline: "Northstar Air", schedule: { outbound: { time: outbound, route: `${origin} → ${destination}`, from: `${origin} · ${originAirport}`, to: `${destination} · ${destinationAirport}`, duration: "55m · nonstop" }, return: { time: inbound, route: `${destination} → ${origin}`, from: `${destination} · ${destinationAirport}`, to: `${origin} · ${originAirport}`, duration: "50m · nonstop" } } }, expires_at: expiry });
  const restaurant = (provider: string, id: string, name: string, price: number, address: string, rating: number, review_count: number, source_url: string) => ({ provider, category: "restaurant" as const, external_id: id, name, estimated_price: price, currency: "USD", source_url, availability_note: "Estimated average per person; verify hours, menu pricing, and reservation availability.", payload: { sample_fallback: true, destination: profile.city, meal: "Dinner", address, rating, review_count, map_url: source_url, average_price: price, price_unit: "average per person" } as Record<string, unknown>, expires_at: expiry });
  const attraction = (id: string, name: string, price: number, address: string, rating: number, review_count: number) => ({ provider: "google_places", category: "attraction" as const, external_id: id, name, estimated_price: price, currency: "USD", source_url: "https://developers.google.com/maps/documentation/places/web-service", availability_note: "Sample place data; verify admission, hours, and timing.", payload: { sample_fallback: true, destination: profile.city, address, rating, review_count, map_url: "https://www.google.com/maps" } as Record<string, unknown>, expires_at: expiry });
  return [
    flight(`duffel-test-${slug}-sunrise`, "Northstar Air · Sunrise", Math.min(budget * 0.28, 520), "7:10 AM → 8:05 AM", "6:40 PM → 7:30 PM"),
    flight(`duffel-test-${slug}-midday`, "Northstar Air · Midday", Math.min(budget * 0.31, 585), "11:35 AM → 12:30 PM", "3:10 PM → 4:00 PM"),
    flight(`duffel-test-${slug}-evening`, "Northstar Air · Evening", Math.min(budget * 0.26, 490), "6:20 PM → 7:15 PM", "8:25 AM → 9:15 AM"),
    ...specificStays(profile.city, [
      { name: `${profile.city} central hotel`, address: `${profile.neighborhoods[0]}, ${profile.city}`, nightlyPrice: Math.min(budget * 0.34, 540), sourceUrl: "https://serpapi.com/" },
      { name: `${profile.city} boutique stay`, address: `${profile.neighborhoods[1]}, ${profile.city}`, nightlyPrice: Math.min(budget * 0.39, 620), sourceUrl: "https://serpapi.com/" },
      { name: `${profile.city} neighborhood guesthouse`, address: `${profile.neighborhoods[2]}, ${profile.city}`, nightlyPrice: Math.min(budget * 0.27, 460), sourceUrl: "https://serpapi.com/" },
    ]).map((stay, index) => ({ provider: "serpapi", category: "lodging" as const, external_id: `serpapi-sample-${slug}-hotel-${index + 1}`, name: stay.name, estimated_price: Math.round(stay.nightlyPrice), currency: "USD", source_url: stay.sourceUrl || "https://serpapi.com/", availability_note: "Estimated nightly price; verify before purchase.", payload: { sample_fallback: true, destination: profile.city, address: stay.address, nightly_price: stay.nightlyPrice, price_unit: "per night" }, expires_at: expiry })),
    ...[
      [`${profile.city} transit day pass`, Math.min(budget * 0.05, 90), "Public transit coverage varies by route; verify the current pass rules."],
      [`${profile.city} airport transfer`, Math.min(budget * 0.12, 180), "Sample airport transfer estimate; confirm pickup details before travel."],
      [`${profile.city} bike-share day pass`, Math.min(budget * 0.04, 55), "Sample bike-share estimate; confirm station availability and local rules."],
    ].map(([name, price, detail], index) => ({ provider: "sample_data", category: "transportation" as const, external_id: `sample-${slug}-transport-${index + 1}`, name: String(name), estimated_price: Math.round(Number(price)), currency: "USD", source_url: null, availability_note: String(detail), payload: { sample_fallback: true, destination: profile.city }, expires_at: expiry })),
    ...profile.restaurants.map((place, index) => restaurant(index === 1 ? "yelp" : "google_places", `places-sample-${slug}-restaurant-${index + 1}`, place.name, place.averagePrice || [32, 78, 64][index], place.address, [4.6, 4.5, 4.4][index], [1280, 890, 2140][index], place.sourceUrl || (index === 1 ? "https://www.yelp.com/" : "https://www.google.com/maps"))),
    ...profile.attractions.map((place, index) => attraction(`places-sample-${slug}-attraction-${index + 1}`, place.name, [0, 42, 0, 58][index], place.address, [4.8, 4.5, 4.7, 4.6][index], [5600, 1830, 4200, 3100][index])),
  ];
}

const optionCategories = ["flight", "lodging", "restaurant", "attraction", "transportation"] as const;
const refreshSkillName = "refresh-travel-options";

function ensureMinimumOptions(trip: Trip, options: Option[], minimum = 3): Option[] {
  const fallback = sampleOptions(trip);
  const result = [...options];
  for (const category of optionCategories) {
    const count = result.filter((option) => option.category === category).length;
    if (count >= minimum) continue;
    fallback.filter((option) => option.category === category && !result.some((existing) => existing.external_id === option.external_id)).slice(0, minimum - count).forEach((option) => result.push(option));
  }
  return result;
}

function limitOptions(options: Option[], limit: number): Option[] {
  const selected: Option[] = [];
  const seen = new Set<string>();
  for (const category of optionCategories) {
    options.filter((option) => option.category === category).slice(0, 3).forEach((option) => { if (!seen.has(option.external_id)) { selected.push(option); seen.add(option.external_id); } });
  }
  options.forEach((option) => { if (selected.length < limit && !seen.has(option.external_id)) { selected.push(option); seen.add(option.external_id); } });
  return selected.slice(0, limit);
}

async function readSavedOptions(tripId: string | undefined, trip: Trip): Promise<Option[]> {
  if (tripId) {
    const { data } = await server.from("travel_option_snapshots").select("provider,category,external_id,name,estimated_price,currency,source_url,availability_note,payload,expires_at").eq("trip_id", tripId).gt("expires_at", new Date().toISOString()).limit(20);
    if (data?.length) {
      const scoped = (data as Option[]).filter((option) => optionBelongsToTrip(option, trip));
      if (scoped.length) return scoped;
    }
  }
  const external = await retrieveConfiguredOptions(trip);
  return ensureMinimumOptions(trip, external.length ? external : sampleOptions(trip));
}

async function retrieveConfiguredOptions(trip: Trip): Promise<Option[]> {
  const options: Option[] = [];
  const expiry = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
  const serpApiKey = Deno.env.get("SERPAPI_KEY");
  if (serpApiKey && trip.origin && trip.destination) {
    try {
      const url = new URL("https://serpapi.com/search.json"); url.searchParams.set("engine", "google_flights"); url.searchParams.set("q", `Flights from ${trip.origin} to ${trip.destination} ${trip.startDate || ""} to ${trip.endDate || ""}`); url.searchParams.set("api_key", serpApiKey);
      const response = await fetch(url);
      if (response.ok) {
        const result = await response.json(); const flights = [...(result.best_flights || []), ...(result.other_flights || [])].slice(0, 3);
        flights.forEach((flight, index) => { const segments = flight.flights || []; const outbound = segments[0]; const inbound = segments[segments.length - 1]; options.push({ provider: "serpapi", category: "flight", external_id: String(flight.booking_token || flight.departure_token || `serpapi-flight-${index + 1}`), name: `${outbound?.airline || "Google Flights"} · ${outbound?.flight_number || "Flight option"}`, estimated_price: Number(flight.price || 0), currency: "USD", source_url: "https://serpapi.com/", availability_note: "Current Google Flights result returned by SerpApi; verify before purchase.", payload: { destination: trip.destination, result: flight, airline: outbound?.airline || "", schedule: { outbound: { time: `${outbound?.departure_airport?.time || "Time not supplied"} → ${outbound?.arrival_airport?.time || "Time not supplied"}`, route: `${outbound?.departure_airport?.id || trip.origin} → ${outbound?.arrival_airport?.id || trip.destination}`, from: `${outbound?.departure_airport?.id || trip.origin} · ${outbound?.departure_airport?.name || airportName(trip.origin, outbound?.departure_airport?.id || "ORG")}`, to: `${outbound?.arrival_airport?.id || trip.destination} · ${outbound?.arrival_airport?.name || airportName(trip.destination, outbound?.arrival_airport?.id || "DST")}`, duration: `${outbound?.duration || ""}m · ${outbound?.stops ? `${outbound.stops} stop(s)` : "nonstop"}` }, return: { time: `${inbound?.departure_airport?.time || "Time not supplied"} → ${inbound?.arrival_airport?.time || "Time not supplied"}`, route: `${inbound?.departure_airport?.id || trip.destination} → ${inbound?.arrival_airport?.id || trip.origin}`, from: `${inbound?.departure_airport?.id || trip.destination} · ${inbound?.departure_airport?.name || airportName(trip.destination, inbound?.departure_airport?.id || "DST")}`, to: `${inbound?.arrival_airport?.id || trip.origin} · ${inbound?.arrival_airport?.name || airportName(trip.origin, inbound?.arrival_airport?.id || "ORG")}`, duration: `${inbound?.duration || ""}m · ${inbound?.stops ? `${inbound.stops} stop(s)` : "nonstop"}` } } }, expires_at: expiry }); });
      }
    } catch (_) { /* Keep other provider paths available when SerpApi is unavailable. */ }
  }
  const placesKey = Deno.env.get("GOOGLE_PLACES_API_KEY");
  if (placesKey && trip.destination) {
    const searchPlaces = async (textQuery: string, category: "restaurant" | "attraction") => {
      try {
        const response = await fetch("https://places.googleapis.com/v1/places:searchText", { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": placesKey, "x-goog-fieldmask": "places.id,places.displayName,places.formattedAddress,places.googleMapsUri,places.rating,places.userRatingCount" }, body: JSON.stringify({ textQuery, maxResultCount: 4 }) });
        if (!response.ok) return;
        const result = await response.json();
        for (const place of result.places || []) options.push({ provider: "google_places", category, external_id: place.id || crypto.randomUUID(), name: place.displayName?.text || "Google Places result", estimated_price: category === "restaurant" ? 45 : 0, currency: "USD", source_url: place.googleMapsUri || "https://developers.google.com/maps/documentation/places/web-service", availability_note: category === "restaurant" ? "Google Places result; estimated average per person. Verify current hours, menu prices, and availability." : "Google Places result; verify current hours, price, and availability.", payload: { destination: trip.destination, address: place.formattedAddress || "", rating: place.rating || null, review_count: place.userRatingCount || null, map_url: place.googleMapsUri || "", average_price: category === "restaurant" ? 45 : 0, price_unit: category === "restaurant" ? "average per person" : "estimated" }, expires_at: expiry });
      } catch (_) { /* Keep sample data available when Google Places is unavailable. */ }
    };
    await searchPlaces(`restaurants in ${trip.destination}`, "restaurant"); await searchPlaces(`${trip.interests || "top attractions"} in ${trip.destination}`, "attraction");
  }
  const yelpKey = Deno.env.get("YELP_API_KEY");
  if (yelpKey && trip.destination) {
    try {
      const url = new URL("https://api.yelp.com/v3/businesses/search"); url.searchParams.set("location", trip.destination); url.searchParams.set("term", "restaurants"); url.searchParams.set("limit", "4"); url.searchParams.set("sort_by", "best_match");
      const response = await fetch(url, { headers: { Authorization: `Bearer ${yelpKey}` } });
      if (response.ok) { const result = await response.json(); for (const business of result.businesses || []) options.push({ provider: "yelp", category: "restaurant", external_id: business.id || crypto.randomUUID(), name: business.name || "Yelp restaurant", estimated_price: business.price ? business.price.length * 25 : 45, currency: "USD", source_url: business.url || "https://www.yelp.com/", availability_note: "Yelp result; verify current hours and reservation availability.", payload: { destination: trip.destination, address: business.location?.display_address?.join(", ") || "", rating: business.rating || null, review_count: business.review_count || null, map_url: business.url || "" }, expires_at: expiry }); }
    } catch (_) { /* Yelp is optional and never blocks the planning draft. */ }
  }
  return options;
}

async function aiJudgment(trip: Trip, options: Option[], lessons: string[], requestedModel?: string) {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  const model = requestedModel || Deno.env.get("ANTHROPIC_MODEL") || "claude-3-5-haiku-latest";
  if (!key) {
    return { text: "AI judgment is configured for deployment but no model key is present in this environment; the fixed rules held the plan for traveler review.", model, input_tokens: 0, output_tokens: 0 };
  }
  const prompt = [
    "Review this TripSync research set as a planning assistant.",
    "Use only the supplied evidence. Do not invent facts, book, pay, share, or approve.",
    `Trip: ${JSON.stringify(trip)}`,
    `Options: ${JSON.stringify(options)}`,
    `Relevant lessons: ${JSON.stringify(lessons)}`,
    "Return a short recommendation and the most important tradeoff.",
  ].join("\n");
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: 300, messages: [{ role: "user", content: prompt }] }),
  });
  if (!response.ok) throw new Error("AI judgment was unavailable.");
  const result = await response.json();
  const text = (result.content || []).map((part: { text?: string }) => part.text || "").join(" ").trim();
  return { text, model, input_tokens: result.usage?.input_tokens || 0, output_tokens: result.usage?.output_tokens || 0 };
}

function tripDates(trip: Trip): string[] {
  if (!trip.startDate || !trip.endDate) return [];
  const start = new Date(`${trip.startDate}T12:00:00Z`);
  const end = new Date(`${trip.endDate}T12:00:00Z`);
  const count = Math.max(1, Math.min(14, Math.round((end.getTime() - start.getTime()) / 86400000) + 1));
  return Array.from({ length: count }, (_, index) => { const date = new Date(start); date.setUTCDate(start.getUTCDate() + index); return date.toISOString().slice(0, 10); });
}

function estimateTripCost(trip: Trip, options: Option[]) {
  const selected = Object.fromEntries(optionCategories.map((category) => [category, options.find((option) => option.category === category)])) as Record<string, Option | undefined>;
  const travelers = Math.max(1, Number(trip.travelers || 1));
  const days = Math.max(1, tripDates(trip).length);
  const nights = Math.max(0, days - 1);
  const breakdown = {
    flight: Number(selected.flight?.estimated_price || 0) * travelers,
    lodging: Number(selected.lodging?.estimated_price || 0) * nights,
    transportation: Number(selected.transportation?.estimated_price || 0),
    food: Number(selected.restaurant?.estimated_price || 0) * travelers * days * 3,
    activities: Number(selected.attraction?.estimated_price || 0) * travelers,
  };
  const total = Object.values(breakdown).reduce((sum, value) => sum + value, 0);
  return { ...breakdown, total, travelers, days, nights };
}

function draftItinerary(trip: Trip, options: Option[], judgment: string) {
  const breakdown = estimateTripCost(trip, options);
  const total = breakdown.total;
  const overBudget = total > Number(trip.budget || 0);
  const activities = options.filter((option) => option.category === "attraction");
  const restaurants = options.filter((option) => option.category === "restaurant");
  const dates = tripDates(trip);
  const rows = dates.map((date, index) => {
    const activity = activities[index % Math.max(activities.length, 1)];
    const restaurant = restaurants[index % Math.max(restaurants.length, 1)];
    return { day: `Day ${index + 1}`, date, title: `${index === 0 ? "Arrive and explore" : "Explore"}: ${activity?.name || "Neighborhood discovery block"}`, detail: activity?.availability_note || "Timing requires traveler review.", activity: { name: activity?.name || "Neighborhood discovery block", time: index === 0 ? "2:00 PM" : "10:00 AM", location: activity?.payload?.address || trip.destination || "Destination", detail: activity?.name ? "Confirm timing and admission before the day begins." : "Choose a nearby attraction after the traveler reviews options.", rating: activity?.payload?.rating || null, reviewCount: activity?.payload?.review_count || null, provider: activity?.provider || "google_places" }, restaurant: { name: restaurant?.name || "Local restaurant to confirm", meal: "Dinner", time: "7:00 PM", location: restaurant?.payload?.address || trip.destination || "Destination", detail: restaurant?.name ? "Confirm hours, menu pricing, and any reservation requirement." : "Choose a nearby restaurant after reviewing current hours.", rating: restaurant?.payload?.rating || null, reviewCount: restaurant?.payload?.review_count || null, provider: restaurant?.provider || "google_places" } };
  });
  return { total, overBudget, breakdown, rows, judgment, status: "held" };
}

async function relevantLessons(topic: string): Promise<string[]> {
  const { data } = await server.from("trip_lessons").select("lesson,topic").eq("active", true).order("created_at", { ascending: false }).limit(10);
  const lowerTopic = topic.toLowerCase();
  return (data || []).filter((row) => row.topic === "general" || row.topic.toLowerCase().includes(lowerTopic)).slice(0, 10).map((row) => row.lesson);
}

async function refreshesToday(tripId: string | undefined): Promise<number> {
  if (!tripId) return 0;
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const { count } = await server.from("price_refreshes").select("id", { count: "exact", head: true }).eq("trip_id", tripId).gte("refreshed_at", since.toISOString());
  return count || 0;
}

async function savePlan(user: User, trip: Trip, options: Option[], itinerary: ReturnType<typeof draftItinerary>, lessons: string[]) {
  const { data: tripRow, error: tripError } = await server.from("trip_requests").insert({
    traveler_id: user.id,
    destination: trip.destination,
    origin: trip.origin,
    start_date: trip.startDate,
    end_date: trip.endDate,
    travelers: Number(trip.travelers || 1),
    budget: Number(trip.budget),
    transport: trip.transport || "Not specified",
    lodging: trip.lodging || "Not specified",
    interests: trip.interests,
    constraints: trip.constraints || "",
    status: "held",
  }).select("id").single();
  if (tripError) throw tripError;
  const tripId = tripRow.id as string;
  const { data: itineraryRow, error: itineraryError } = await server.from("itineraries").insert({ trip_id: tripId, status: "held", itinerary, estimated_total: itinerary.total, evidence: options.map((option) => `${option.provider}:${option.external_id}`), lessons_used: lessons }).select("id").single();
  if (itineraryError) throw itineraryError;
  await server.from("travel_option_snapshots").insert(options.map((option) => ({ ...option, trip_id: tripId, estimated_price: option.estimated_price })));
  await server.from("price_refreshes").insert({ trip_id: tripId, provider: options.map((option) => option.provider).join(",") || "sample_data" });
  await server.from("decision_evidence").insert({ trip_id: tripId, decision_id: itineraryRow.id, knowledge_checked: options.map((option) => option.provider), earlier_records_checked: [], lessons_applied: lessons });
  return { tripId, itineraryId: itineraryRow.id };
}

async function handlePlan(request: Request, body: Record<string, unknown>) {
  const trip = (body.trip || {}) as Trip;
  const dryRun = body.dry_run === true;
  const requestedModel = typeof body.model === "string" ? body.model : undefined;
  const allowedModels = (Deno.env.get("TRIPSYNC_TEST_MODELS") || "claude-3-5-haiku-latest,claude-3-5-sonnet-latest").split(",");
  if (requestedModel && (!dryRun || !allowedModels.includes(requestedModel))) return json({ ok: false, status: "invalid", reasons: ["model is allowed only in dry_run and must be on the configured test list"], dry_run: dryRun, ms: 0, usage: { model: requestedModel, input_tokens: 0, output_tokens: 0 } }, 400);
  const reasons = validateTrip(trip);
  if (reasons.length) return json({ ok: true, status: "held", reasons, dry_run: dryRun, ms: 0, usage: { model: requestedModel || "none", input_tokens: 0, output_tokens: 0 } });
  const currentSettings = await settings();
  if (currentSettings.paused === true || currentSettings.paused === "true") return json({ ok: true, status: "paused", reasons: ["TripSync is paused by its owner."], dry_run: dryRun, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } });
  const existingTripId = typeof body.trip_id === "string" ? body.trip_id : undefined;
  if (await refreshesToday(existingTripId) >= 10) return json({ ok: true, status: "held", reasons: ["The 10 automatic price refreshes allowed for this trip today have been used."], dry_run: dryRun, ms: 0, usage: { model: requestedModel || "none", input_tokens: 0, output_tokens: 0 } });
  const user = await signedInUser(request);
  if (!dryRun && !user) return json({ ok: false, status: "held", reasons: ["A signed-in traveler is required before saving a trip."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 401);
  const started = Date.now();
  const recommendationLimit = Math.max(1, Math.min(20, Number(currentSettings.max_recommendations || 20)));
  const options = limitOptions(ensureMinimumOptions(trip, await readSavedOptions(existingTripId, trip)), recommendationLimit);
  const lessons = await relevantLessons(trip.destination || "general");
  const judgment = await aiJudgment(trip, options, lessons, requestedModel);
  const itinerary = draftItinerary(trip, options, judgment.text);
  const saved = !dryRun && user ? await savePlan(user, trip, options, itinerary, lessons) : null;
  return json({ ok: true, status: "held", reasons: itinerary.overBudget ? ["Estimated total exceeds the traveler budget; approval is required."] : ["Draft is ready for traveler review."], dry_run: dryRun, ms: Date.now() - started, usage: { model: judgment.model, input_tokens: judgment.input_tokens, output_tokens: judgment.output_tokens }, options, itinerary, trip_id: saved?.tripId || null, skill: { name: refreshSkillName, applied: true, checked_saved_results_first: true, max_recommendations: recommendationLimit }, evidence: { providers: options.map((option) => option.provider), lessons }, human_checkpoint: "Traveler must approve before a major change, share, calendar write, booking, or payment." });
}

async function handleDecision(request: Request, body: Record<string, unknown>) {
  const user = await signedInUser(request);
  if (!user) return json({ ok: false, status: "held", reasons: ["A signed-in traveler must make this decision in the app."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 401);
  const action = String(body.action || "");
  if (["book", "purchase", "pay", "charge", "reserve"].some((word) => action.toLowerCase().includes(word))) return json({ ok: true, status: "rejected", reasons: ["TripSync never books, purchases, pays, charges, or reserves."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } });
  if (!["approve", "request_changes", "approve_share", "approve_calendar"].includes(action)) return json({ ok: false, status: "invalid", reasons: ["Unknown decision action."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 400);
  if (body.dry_run === true) return json({ ok: true, status: "held", reasons: ["Dry run did not save the decision."], dry_run: true, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } });
  const tripId = String(body.trip_id || "");
  const decisionType = action === "approve_share" ? "share" : action === "approve_calendar" ? "calendar" : "itinerary";
  const decision = action === "request_changes" ? "changes_requested" : "approved";
  const reason = String(body.reason || "Traveler decision recorded in the app.").trim().slice(0, 1000);
  const { data: savedDecision, error } = await server.from("human_decisions").insert({ trip_id: tripId, decision_type: decisionType, decision_key: String(body.decision_key || action), decision, reason, decided_by: user.id }).select("id").single();
  if (error) return json({ ok: false, status: "error", reasons: ["The decision could not be saved.", error.message], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 500);
  if (action === "approve" || action === "request_changes") await server.from("trip_requests").update({ status: decision === "approved" ? "approved" : "changes_requested", updated_at: new Date().toISOString() }).eq("id", tripId).eq("traveler_id", user.id);
  if (action === "request_changes" && savedDecision?.id) {
    const { data: trip } = await server.from("trip_requests").select("destination").eq("id", tripId).eq("traveler_id", user.id).maybeSingle();
    const lowerReason = reason.toLowerCase();
    const lesson = lowerReason.includes("budget") || lowerReason.includes("price")
      ? "Prioritize options that fit the traveler's stated budget before presenting higher-cost tradeoffs."
      : lowerReason.includes("time") || lowerReason.includes("schedule")
        ? "Preserve the traveler's timing constraints and hold uncertain schedule changes for review."
        : lowerReason.includes("hotel") || lowerReason.includes("stay")
          ? "Prefer lodging that matches the traveler's stated location and lodging preference."
          : lowerReason.includes("food") || lowerReason.includes("restaurant")
            ? "Prefer food recommendations that match the traveler's stated dining preferences and destination."
            : "Use the traveler's stated preferences as a ranking signal and ask before making a major change.";
    await server.from("trip_lessons").insert({ topic: String(trip?.destination || "general").toLowerCase(), lesson, learned_from: savedDecision.id, outcome: "rejected", expires_at: new Date(Date.now() + 90 * 86400000).toISOString() });
  }
  return json({ ok: true, status: decision === "approved" ? "approved" : "held", reasons: ["Traveler decision saved."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } });
}

async function handleReportIssue(request: Request, body: Record<string, unknown>) {
  const user = await signedInUser(request);
  if (!user) return json({ ok: false, status: "held", reasons: ["Sign in to report an issue on a private trip."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 401);
  const tripId = String(body.trip_id || "");
  const note = String(body.note || "").trim().slice(0, 1000);
  if (!tripId || note.length < 5 || !await ownsTrip(user.id, tripId)) return json({ ok: false, status: "invalid", reasons: ["A trip you own and a problem note of at least 5 characters are required."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 400);
  const { error } = await server.from("problem_reports").insert({ trip_id: tripId, reported_by: user.id, note });
  if (error) return json({ ok: false, status: "error", reasons: ["The problem report could not be saved.", error.message], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 500);
  return json({ ok: true, status: "reported", reasons: ["Problem report saved for reviewer follow-up."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } });
}

async function handleDelivery(request: Request, body: Record<string, unknown>) {
  const user = await signedInUser(request);
  if (!user) return json({ ok: false, status: "held", reasons: ["Sign in before delivering a private itinerary."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 401);
  const tripId = String(body.trip_id || "");
  if (!tripId || !await ownsTrip(user.id, tripId)) return json({ ok: false, status: "invalid", reasons: ["This trip is not owned by the signed-in traveler."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 400);
  const { data: trip } = await server.from("trip_requests").select("status").eq("id", tripId).eq("traveler_id", user.id).maybeSingle();
  if (trip?.status !== "approved") return json({ ok: false, status: "held", reasons: ["The traveler must approve the itinerary before delivery."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 409);
  const { data: itinerary } = await server.from("itineraries").select("id,itinerary,estimated_total,status").eq("trip_id", tripId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!itinerary) return json({ ok: false, status: "held", reasons: ["There is no saved itinerary to deliver."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 409);
  const { error } = await server.from("final_itinerary_deliveries").upsert({ trip_id: tripId, itinerary_id: itinerary.id, package: { itinerary: itinerary.itinerary, estimated_total: itinerary.estimated_total }, delivered_at: new Date().toISOString() }, { onConflict: "trip_id" });
  if (error) return json({ ok: false, status: "error", reasons: ["The final itinerary could not be delivered.", error.message], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 500);
  return json({ ok: true, status: "completed", reasons: ["Final itinerary delivered; no booking or payment occurred."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } });
}

async function handleMonitoring(request: Request, body: Record<string, unknown>) {
  const user = await signedInUser(request);
  if (!user) return json({ ok: false, status: "held", reasons: ["Sign in before saving monitoring preferences."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 401);
  const tripId = String(body.trip_id || "");
  if (!tripId || !await ownsTrip(user.id, tripId)) return json({ ok: false, status: "invalid", reasons: ["This trip is not owned by the signed-in traveler."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 400);
  const categories = Array.isArray(body.categories) ? body.categories.map((value) => String(value)).filter((value) => optionCategories.includes(value as typeof optionCategories[number])).slice(0, 5) : [];
  const thresholdAmount = Number(body.threshold_amount);
  const thresholdMinutes = Number(body.threshold_minutes);
  const monitorUntil = String(body.monitor_until || "");
  if (!categories.length || !Number.isFinite(thresholdAmount) || thresholdAmount < 0 || !Number.isFinite(thresholdMinutes) || thresholdMinutes < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(monitorUntil)) return json({ ok: false, status: "invalid", reasons: ["Monitoring needs at least one category, non-negative thresholds, and an end date."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 400);
  const { error } = await server.from("monitoring_preferences").upsert({ trip_id: tripId, categories, threshold_amount: thresholdAmount, threshold_minutes: thresholdMinutes, monitor_until: monitorUntil, enabled: true, updated_at: new Date().toISOString() }, { onConflict: "trip_id" });
  if (error) return json({ ok: false, status: "error", reasons: ["Monitoring preferences could not be saved.", error.message], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 500);
  return json({ ok: true, status: "completed", reasons: ["Monitoring preferences saved; TripSync will report changes only."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } });
}

Deno.serve(async (request) => {
  try {
    if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (request.method === "GET") {
      if (new URL(request.url).searchParams.get("calendar") === "callback") return await handleCalendarCallback(request);
      return json({ ok: true, ready: Boolean(supabaseUrl && serverKey), message: "TripSync agent is ready for a planning request.", statuses: ["completed", "held", "paused", "invalid", "rejected", "error"] });
    }
    if (request.method !== "POST") return json({ ok: false, status: "invalid", reasons: ["Only GET, POST, and OPTIONS are supported."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 405);
    const body = await request.json();
    if (String(body.action || "plan") === "plan") return await handlePlan(request, body);
    if (String(body.action || "").startsWith("calendar_")) return await handleCalendarAction(request, body);
    if (String(body.action || "") === "report_issue") return await handleReportIssue(request, body);
    if (String(body.action || "") === "deliver") return await handleDelivery(request, body);
    if (String(body.action || "") === "configure_monitoring") return await handleMonitoring(request, body);
    return await handleDecision(request, body);
  } catch (error) {
    return json({ ok: false, status: "error", reasons: [error instanceof Error ? error.message : "Unexpected agent error."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 500);
  }
});
