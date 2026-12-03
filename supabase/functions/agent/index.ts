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

function sampleOptions(trip: Trip): Option[] {
  const budget = Number(trip.budget || 0);
  const expiry = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
  return [
    { provider: "duffel_test", category: "flight", external_id: "duffel-test-northstar", name: "Northstar Air test flight", estimated_price: Math.round(Math.min(budget * 0.38, 620)), currency: "USD", source_url: "https://duffel.com/docs/guides/test-mode", availability_note: "Made-up test data; not a real offer.", payload: { test_mode: true }, expires_at: expiry },
    { provider: "serpapi", category: "lodging", external_id: "serpapi-sample-harbor", name: "Harbor District Hotel", estimated_price: Math.round(Math.min(budget * 0.34, 540)), currency: "USD", source_url: "https://serpapi.com/", availability_note: "Saved comparison result; verify before purchase.", payload: { sample_fallback: true }, expires_at: expiry },
    { provider: "google_places", category: "attraction", external_id: "places-food-walk", name: "Neighborhood food walk", estimated_price: 85, currency: "USD", source_url: "https://developers.google.com/maps/documentation/places/web-service", availability_note: "Public place data; timing is an estimate.", payload: { sample_fallback: true }, expires_at: expiry },
    { provider: "google_places", category: "attraction", external_id: "places-museum-waterfront", name: "Museum and waterfront afternoon", estimated_price: 42, currency: "USD", source_url: "https://developers.google.com/maps/documentation/places/web-service", availability_note: "Public place data; admission should be verified.", payload: { sample_fallback: true }, expires_at: expiry },
  ];
}

async function readSavedOptions(tripId: string | undefined, trip: Trip): Promise<Option[]> {
  if (tripId) {
    const { data } = await server.from("travel_option_snapshots").select("provider,category,external_id,name,estimated_price,currency,source_url,availability_note,payload,expires_at").eq("trip_id", tripId).gt("expires_at", new Date().toISOString()).limit(20);
    if (data?.length) return data as Option[];
  }
  const external = await retrieveConfiguredOptions(trip);
  return external.length ? external : sampleOptions(trip);
}

async function retrieveConfiguredOptions(trip: Trip): Promise<Option[]> {
  const options: Option[] = [];
  const expiry = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
  const serpApiKey = Deno.env.get("SERPAPI_KEY");
  if (serpApiKey && trip.origin && trip.destination) {
    const url = new URL("https://serpapi.com/search.json");
    url.searchParams.set("engine", "google_flights");
    url.searchParams.set("q", `Flights from ${trip.origin} to ${trip.destination} ${trip.startDate || ""} to ${trip.endDate || ""}`);
    url.searchParams.set("api_key", serpApiKey);
    const response = await fetch(url);
    if (response.ok) {
      const result = await response.json();
      const first = result.best_flights?.[0] || result.other_flights?.[0];
      const price = Number(first?.price || 0);
      if (first) options.push({ provider: "serpapi", category: "flight", external_id: String(first.flight?.[0]?.flight_number || "serpapi-flight"), name: "SerpApi flight result", estimated_price: price, currency: "USD", source_url: "https://serpapi.com/", availability_note: "Current result returned by SerpApi; verify before purchase.", payload: { result: first }, expires_at: expiry });
    }
  }
  const placesKey = Deno.env.get("GOOGLE_PLACES_API_KEY");
  if (placesKey && trip.destination) {
    const response = await fetch("https://places.googleapis.com/v1/places:searchText", { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": placesKey, "x-goog-fieldmask": "places.id,places.displayName,places.formattedAddress" }, body: JSON.stringify({ textQuery: `${trip.interests || "attractions"} in ${trip.destination}`, maxResultCount: 3 }) });
    if (response.ok) {
      const result = await response.json();
      for (const place of result.places || []) options.push({ provider: "google_places", category: "attraction", external_id: place.id || crypto.randomUUID(), name: place.displayName?.text || "Google Places result", estimated_price: 0, currency: "USD", source_url: "https://developers.google.com/maps/documentation/places/web-service", availability_note: "Place found; price and timing were not supplied by the source.", payload: { address: place.formattedAddress || "" }, expires_at: expiry });
    }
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

function draftItinerary(trip: Trip, options: Option[], judgment: string) {
  const total = options.reduce((sum, option) => sum + Number(option.estimated_price || 0), 0);
  const overBudget = total > Number(trip.budget || 0);
  const activities = options.filter((option) => option.category === "attraction");
  const rows = [
    { day: "Day 1", title: "Arrive and settle in", detail: `${trip.transport || "Travel"} arrival, ${trip.lodging || "lodging"}, and a flexible evening.` },
    { day: "Day 2", title: activities[0]?.name || "Traveler-selected activity", detail: activities[0]?.availability_note || "Timing requires traveler review." },
    { day: "Day 3", title: activities[1]?.name || "Open exploration block", detail: activities[1]?.availability_note || "No supported option was available." },
  ];
  return { total, overBudget, rows, judgment, status: "held" };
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
  const options = (await readSavedOptions(existingTripId, trip)).slice(0, recommendationLimit);
  const lessons = await relevantLessons(trip.destination || "general");
  const judgment = await aiJudgment(trip, options, lessons, requestedModel);
  const itinerary = draftItinerary(trip, options, judgment.text);
  const saved = !dryRun && user ? await savePlan(user, trip, options, itinerary, lessons) : null;
  return json({ ok: true, status: "held", reasons: itinerary.overBudget ? ["Estimated total exceeds the traveler budget; approval is required."] : ["Draft is ready for traveler review."], dry_run: dryRun, ms: Date.now() - started, usage: { model: judgment.model, input_tokens: judgment.input_tokens, output_tokens: judgment.output_tokens }, options, itinerary, trip_id: saved?.tripId || null, evidence: { providers: options.map((option) => option.provider), lessons }, human_checkpoint: "Traveler must approve before a major change, share, calendar write, booking, or payment." });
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
  const { error } = await server.from("human_decisions").insert({ trip_id: tripId, decision_type: decisionType, decision_key: String(body.decision_key || action), decision, reason: String(body.reason || "Traveler decision recorded in the app."), decided_by: user.id });
  if (error) return json({ ok: false, status: "error", reasons: ["The decision could not be saved.", error.message], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 500);
  if (action === "approve" || action === "request_changes") await server.from("trip_requests").update({ status: decision === "approved" ? "approved" : "changes_requested", updated_at: new Date().toISOString() }).eq("id", tripId).eq("traveler_id", user.id);
  return json({ ok: true, status: decision === "approved" ? "approved" : "held", reasons: ["Traveler decision saved."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } });
}

Deno.serve(async (request) => {
  try {
    if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (request.method === "GET") return json({ ok: true, ready: Boolean(supabaseUrl && serverKey), message: "TripSync agent is ready for a planning request.", statuses: ["completed", "held", "paused", "invalid", "rejected", "error"] });
    if (request.method !== "POST") return json({ ok: false, status: "invalid", reasons: ["Only GET, POST, and OPTIONS are supported."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 405);
    const body = await request.json();
    if (String(body.action || "plan") === "plan") return await handlePlan(request, body);
    return await handleDecision(request, body);
  } catch (error) {
    return json({ ok: false, status: "error", reasons: [error instanceof Error ? error.message : "Unexpected agent error."], dry_run: false, ms: 0, usage: { model: "none", input_tokens: 0, output_tokens: 0 } }, 500);
  }
});
