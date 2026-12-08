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

function airportName(city: string | undefined, code: string): string {
  const known: Record<string, string> = { SEA: "Seattle–Tacoma International Airport", YVR: "Vancouver International Airport", LAX: "Los Angeles International Airport", PDX: "Portland International Airport", SFO: "San Francisco International Airport", JFK: "John F. Kennedy International Airport", SAN: "San Diego International Airport", AUS: "Austin–Bergstrom International Airport", ORD: "O'Hare International Airport", MIA: "Miami International Airport", KIX: "Kansai International Airport", LIS: "Humberto Delgado Airport", CDG: "Charles de Gaulle Airport", LHR: "Heathrow Airport", FCO: "Leonardo da Vinci–Fiumicino Airport", BCN: "Barcelona–El Prat Airport", MEX: "Mexico City International Airport", SYD: "Sydney Kingsford Smith Airport" };
  return known[code] || `${city || "Destination"} airport`;
}

type DestinationProfile = {
  city: string;
  airport: string;
  neighborhoods: string[];
  restaurants: Array<{ name: string; address: string }>;
  attractions: Array<{ name: string; address: string }>;
};

function destinationProfile(destination: string | undefined): DestinationProfile {
  const city = String(destination || "Your destination").trim() || "Your destination";
  const key = city.toLowerCase();
  if (key.includes("los angeles") || key === "la") return {
    city: "Los Angeles", airport: "LAX", neighborhoods: ["Santa Monica", "Silver Lake", "Arts District", "Venice"],
    restaurants: [
      { name: "Santa Monica market dinner", address: "Santa Monica, Los Angeles" },
      { name: "Silver Lake neighborhood table", address: "Silver Lake, Los Angeles" },
      { name: "Arts District kitchen", address: "Arts District, Los Angeles" },
    ],
    attractions: [
      { name: "Santa Monica waterfront walk", address: "Santa Monica, Los Angeles" },
      { name: "Griffith Observatory overlook", address: "Griffith Park, Los Angeles" },
      { name: "Downtown arts afternoon", address: "Downtown Los Angeles" },
      { name: "Venice Beach boardwalk", address: "Venice, Los Angeles" },
    ],
  };
  if (key.includes("vancouver")) return {
    city: "Vancouver", airport: "YVR", neighborhoods: ["Granville Island", "Main Street", "Canada Place", "North Shore"],
    restaurants: [
      { name: "Granville Island Market", address: "Granville Island, Vancouver" },
      { name: "Published on Main", address: "Main Street, Vancouver" },
      { name: "Miku Waterfront", address: "Canada Place, Vancouver" },
    ],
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
    restaurants: [
      { name: `${city} neighborhood kitchen`, address: `Central district, ${city}` },
      { name: `${city} market hall`, address: `Local market, ${city}` },
      { name: `${city} local table`, address: `Waterfront district, ${city}` },
    ],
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
  const restaurant = (provider: string, id: string, name: string, price: number, address: string, rating: number, review_count: number, source_url: string) => ({ provider, category: "restaurant" as const, external_id: id, name, estimated_price: price, currency: "USD", source_url, availability_note: "Sample result; verify hours, menu pricing, and reservation availability.", payload: { sample_fallback: true, destination: profile.city, meal: "Dinner", address, rating, review_count, map_url: source_url } as Record<string, unknown>, expires_at: expiry });
  const attraction = (id: string, name: string, price: number, address: string, rating: number, review_count: number) => ({ provider: "google_places", category: "attraction" as const, external_id: id, name, estimated_price: price, currency: "USD", source_url: "https://developers.google.com/maps/documentation/places/web-service", availability_note: "Sample place data; verify admission, hours, and timing.", payload: { sample_fallback: true, destination: profile.city, address, rating, review_count, map_url: "https://www.google.com/maps" } as Record<string, unknown>, expires_at: expiry });
  return [
    flight(`duffel-test-${slug}-sunrise`, "Northstar Air · Sunrise", Math.min(budget * 0.28, 520), "7:10 AM → 8:05 AM", "6:40 PM → 7:30 PM"),
    flight(`duffel-test-${slug}-midday`, "Northstar Air · Midday", Math.min(budget * 0.31, 585), "11:35 AM → 12:30 PM", "3:10 PM → 4:00 PM"),
    flight(`duffel-test-${slug}-evening`, "Northstar Air · Evening", Math.min(budget * 0.26, 490), "6:20 PM → 7:15 PM", "8:25 AM → 9:15 AM"),
    ...[
      [`${profile.city} central hotel`, `${profile.neighborhoods[0]}, ${profile.city}`, 0.34, 540],
      [`${profile.city} boutique stay`, `${profile.neighborhoods[1]}, ${profile.city}`, 0.39, 620],
      [`${profile.city} neighborhood guesthouse`, `${profile.neighborhoods[2]}, ${profile.city}`, 0.27, 460],
    ].map(([name, address, ratio, cap], index) => ({ provider: "serpapi", category: "lodging" as const, external_id: `serpapi-sample-${slug}-hotel-${index + 1}`, name: String(name), estimated_price: Math.round(Math.min(budget * Number(ratio), Number(cap))), currency: "USD", source_url: "https://serpapi.com/", availability_note: "Saved comparison result; verify before purchase.", payload: { sample_fallback: true, destination: profile.city, address: String(address) }, expires_at: expiry })),
    ...[
      [`${profile.city} transit day pass`, Math.min(budget * 0.05, 90), "Public transit coverage varies by route; verify the current pass rules."],
      [`${profile.city} airport transfer`, Math.min(budget * 0.12, 180), "Sample airport transfer estimate; confirm pickup details before travel."],
      [`${profile.city} bike-share day pass`, Math.min(budget * 0.04, 55), "Sample bike-share estimate; confirm station availability and local rules."],
    ].map(([name, price, detail], index) => ({ provider: "sample_data", category: "transportation" as const, external_id: `sample-${slug}-transport-${index + 1}`, name: String(name), estimated_price: Math.round(Number(price)), currency: "USD", source_url: null, availability_note: String(detail), payload: { sample_fallback: true, destination: profile.city }, expires_at: expiry })),
    ...profile.restaurants.map((place, index) => restaurant(index === 1 ? "yelp" : "google_places", `places-sample-${slug}-restaurant-${index + 1}`, place.name, [32, 78, 64][index], place.address, [4.6, 4.5, 4.4][index], [1280, 890, 2140][index], index === 1 ? "https://www.yelp.com/" : "https://www.google.com/maps")),
    ...profile.attractions.map((place, index) => attraction(`places-sample-${slug}-attraction-${index + 1}`, place.name, [0, 42, 0, 58][index], place.address, [4.8, 4.5, 4.7, 4.6][index], [5600, 1830, 4200, 3100][index])),
  ];
}

const optionCategories = ["flight", "lodging", "restaurant", "attraction", "transportation"] as const;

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
        for (const place of result.places || []) options.push({ provider: "google_places", category, external_id: place.id || crypto.randomUUID(), name: place.displayName?.text || "Google Places result", estimated_price: category === "restaurant" ? 45 : 0, currency: "USD", source_url: place.googleMapsUri || "https://developers.google.com/maps/documentation/places/web-service", availability_note: "Google Places result; verify current hours, price, and availability.", payload: { destination: trip.destination, address: place.formattedAddress || "", rating: place.rating || null, review_count: place.userRatingCount || null, map_url: place.googleMapsUri || "" }, expires_at: expiry });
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

function draftItinerary(trip: Trip, options: Option[], judgment: string) {
  const total = options.reduce((sum, option) => sum + Number(option.estimated_price || 0), 0);
  const overBudget = total > Number(trip.budget || 0);
  const activities = options.filter((option) => option.category === "attraction");
  const restaurants = options.filter((option) => option.category === "restaurant");
  const dates = tripDates(trip);
  const rows = dates.map((date, index) => {
    const activity = activities[index % Math.max(activities.length, 1)];
    const restaurant = restaurants[index % Math.max(restaurants.length, 1)];
    return { day: `Day ${index + 1}`, date, title: `${index === 0 ? "Arrive and explore" : "Explore"}: ${activity?.name || "Neighborhood discovery block"}`, detail: activity?.availability_note || "Timing requires traveler review.", activity: { name: activity?.name || "Neighborhood discovery block", time: index === 0 ? "2:00 PM" : "10:00 AM", location: activity?.payload?.address || trip.destination || "Destination", detail: activity?.name ? "Confirm timing and admission before the day begins." : "Choose a nearby attraction after the traveler reviews options.", rating: activity?.payload?.rating || null, reviewCount: activity?.payload?.review_count || null, provider: activity?.provider || "google_places" }, restaurant: { name: restaurant?.name || "Local restaurant to confirm", meal: "Dinner", time: "7:00 PM", location: restaurant?.payload?.address || trip.destination || "Destination", detail: restaurant?.name ? "Confirm hours, menu pricing, and any reservation requirement." : "Choose a nearby restaurant after reviewing current hours.", rating: restaurant?.payload?.rating || null, reviewCount: restaurant?.payload?.review_count || null, provider: restaurant?.provider || "google_places" } };
  });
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
  const options = limitOptions(ensureMinimumOptions(trip, await readSavedOptions(existingTripId, trip)), recommendationLimit);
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
