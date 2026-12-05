(function () {
  "use strict";

  const config = window.TRIPSYNC_CONFIG || {};
  const storageKey = "tripsync-demo-memory-v1";
  const preferencesKey = "tripsync-ui-preferences-v2";
  const defaultPreferences = { theme: "light", accent: "forest", font: "editorial", decoration: "balanced", reduceMotion: false };
  const categories = [
    ["flight", "Flights", "✈"],
    ["lodging", "Stays", "⌂"],
    ["transportation", "Getting around", "↗"],
    ["restaurant", "Food", "◌"],
    ["attraction", "Things to do", "✦"],
  ];
  const categoryNames = Object.fromEntries(categories.map(([key, label]) => [key, label]));
  const $ = (selector) => document.querySelector(selector);

  function readState() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) || "null");
      return saved && typeof saved === "object" ? saved : { status: "waiting", refreshCount: 0, shortlist: [], dismissed: [], activity: [], paused: false };
    } catch (_) {
      return { status: "waiting", refreshCount: 0, shortlist: [], dismissed: [], activity: [], paused: false };
    }
  }

  const state = readState();
  const preferences = readPreferences();
  state.shortlist = Array.isArray(state.shortlist) ? state.shortlist : [];
  state.dismissed = Array.isArray(state.dismissed) ? state.dismissed : [];
  state.activity = Array.isArray(state.activity) ? state.activity : [];
  state.options = (state.options || []).map(normaliseOption);
  if (state.trip) {
    state.options = scopeOptions(state.trip, state.options);
    if (!state.options.length || state.options.some((option) => option.sample || option.testMode)) state.options = hydrateDemoOptions(state.trip, state.options);
  }
  let preview = null;
  let supabaseClient = null;
  let session = null;

  function readPreferences() {
    try { const saved = JSON.parse(window.localStorage.getItem(preferencesKey) || "null"); return { ...defaultPreferences, ...(saved && typeof saved === "object" ? saved : {}) }; } catch (_) { return { ...defaultPreferences }; }
  }

  function savePreferences() { window.localStorage.setItem(preferencesKey, JSON.stringify(preferences)); }
  function applyPreferences() {
    const root = document.documentElement; const systemTheme = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; root.dataset.theme = preferences.theme === "system" ? systemTheme : preferences.theme; root.dataset.accent = preferences.accent; root.dataset.font = preferences.font; root.dataset.decor = preferences.decoration; root.dataset.reduceMotion = preferences.reduceMotion ? "true" : "false";
    ["theme-choice", "accent-choice", "font-choice", "decoration-choice"].forEach((id) => { const node = document.getElementById(id); if (node) node.value = preferences[{ "theme-choice": "theme", "accent-choice": "accent", "font-choice": "font", "decoration-choice": "decoration" }[id]]; }); const motion = document.getElementById("motion-choice"); if (motion) motion.checked = preferences.reduceMotion;
  }

  function destinationDetails(value) {
    const raw = String(value || "").trim(); const known = [
      { match: /vancouver/i, city: "Vancouver", region: "British Columbia, Canada", country: "Canada", code: "CA", flag: "canada" },
      { match: /los angeles|\bla\b/i, city: "Los Angeles", region: "California, United States", country: "United States", code: "US", flag: "united-states" },
      { match: /portland/i, city: "Portland", region: "Oregon, United States", country: "United States", code: "US", flag: "united-states" },
      { match: /new york/i, city: "New York", region: "New York, United States", country: "United States", code: "US", flag: "united-states" },
      { match: /san diego/i, city: "San Diego", region: "California, United States", country: "United States", code: "US", flag: "united-states" },
      { match: /austin/i, city: "Austin", region: "Texas, United States", country: "United States", code: "US", flag: "united-states" },
      { match: /chicago/i, city: "Chicago", region: "Illinois, United States", country: "United States", code: "US", flag: "united-states" },
      { match: /miami/i, city: "Miami", region: "Florida, United States", country: "United States", code: "US", flag: "united-states" },
      { match: /kyoto/i, city: "Kyoto", region: "Kyoto, Japan", country: "Japan", code: "JP", flag: "japan" },
      { match: /lisbon/i, city: "Lisbon", region: "Lisbon, Portugal", country: "Portugal", code: "PT", flag: "portugal" },
      { match: /paris/i, city: "Paris", region: "Île-de-France, France", country: "France", code: "FR", flag: "france" },
      { match: /london/i, city: "London", region: "England, United Kingdom", country: "United Kingdom", code: "GB", flag: "united-kingdom" },
      { match: /rome/i, city: "Rome", region: "Lazio, Italy", country: "Italy", code: "IT", flag: "italy" },
      { match: /barcelona/i, city: "Barcelona", region: "Catalonia, Spain", country: "Spain", code: "ES", flag: "spain" },
      { match: /mexico city/i, city: "Mexico City", region: "Mexico City, Mexico", country: "Mexico", code: "MX", flag: "mexico" },
      { match: /sydney/i, city: "Sydney", region: "New South Wales, Australia", country: "Australia", code: "AU", flag: "australia" },
    ].find((item) => item.match.test(raw)); return known || { city: raw || "Your destination", region: "Destination details will stay neutral until TripSync can map them confidently.", country: "Destination", code: "◎", flag: null };
  }

  const mediaCatalog = [
    { match: /vancouver/i, hero: "https://images.unsplash.com/photo-1559511260-66a654ae982a?auto=format&fit=crop&w=1400&q=86", categories: { flight: "https://images.unsplash.com/photo-1436491865332-7a61a109cc05?auto=format&fit=crop&w=900&q=82", lodging: "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=900&q=82", transportation: "https://images.unsplash.com/photo-1517760444937-f6397edcbbcd?auto=format&fit=crop&w=900&q=82", restaurant: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=82", attraction: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=900&q=82" } },
    { match: /kyoto/i, hero: "https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=1400&q=86", categories: { flight: "https://images.unsplash.com/photo-1436491865332-7a61a109cc05?auto=format&fit=crop&w=900&q=82", lodging: "https://images.unsplash.com/photo-1540541338287-41700207dee6?auto=format&fit=crop&w=900&q=82", transportation: "https://images.unsplash.com/photo-1528360983277-13d401cdc186?auto=format&fit=crop&w=900&q=82", restaurant: "https://images.unsplash.com/photo-1553621042-f6e147245754?auto=format&fit=crop&w=900&q=82", attraction: "https://images.unsplash.com/photo-1528360983277-13d401cdc186?auto=format&fit=crop&w=900&q=82" } },
    { match: /lisbon/i, hero: "https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=1400&q=86", categories: { flight: "https://images.unsplash.com/photo-1436491865332-7a61a109cc05?auto=format&fit=crop&w=900&q=82", lodging: "https://images.unsplash.com/photo-1564501049412-61c2a3083791?auto=format&fit=crop&w=900&q=82", transportation: "https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=900&q=82", restaurant: "https://images.unsplash.com/photo-1515003197210-e0cd71810b5f?auto=format&fit=crop&w=900&q=82", attraction: "https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=900&q=82" } },
  ];
  const fallbackMedia = { hero: "https://images.unsplash.com/photo-1500534623283-312aade485b7?auto=format&fit=crop&w=1400&q=86", categories: { flight: "https://images.unsplash.com/photo-1436491865332-7a61a109cc05?auto=format&fit=crop&w=900&q=82", lodging: "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=900&q=82", transportation: "https://images.unsplash.com/photo-1517760444937-f6397edcbbcd?auto=format&fit=crop&w=900&q=82", restaurant: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=82", attraction: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=900&q=82" } };

  function destinationMedia(value) { return mediaCatalog.find((item) => item.match.test(String(value || ""))) || fallbackMedia; }
  function bindImageFallback(image) { if (!image || image.dataset.fallbackBound) return; image.dataset.fallbackBound = "true"; image.addEventListener("error", () => { image.hidden = true; image.parentElement?.classList.add("image-fallback"); }); }
  function imageNode(src, alt, className) { const image = el("img", className); image.src = src || fallbackMedia.categories.attraction; image.alt = alt; image.loading = "lazy"; image.decoding = "async"; bindImageFallback(image); return image; }
  function bindStaticImageFallbacks() { document.querySelectorAll("img").forEach(bindImageFallback); }
  function bindGlobeWidget() {
    const widget = $("#globe-widget"); if (!widget) return;
    const stops = [{ label: "Vancouver · Canada", detail: "Sea-to-sky inspiration" }, { label: "Kyoto · Japan", detail: "Quiet lanes and temple gardens" }, { label: "Lisbon · Portugal", detail: "Sun-washed streets and long dinners" }]; let index = 0;
    widget.addEventListener("click", () => { index = (index + 1) % stops.length; const stop = stops[index]; setText("#globe-widget-label", stop.label); setText("#globe-widget-detail", stop.detail); widget.classList.remove("is-spinning"); void widget.offsetWidth; widget.classList.add("is-spinning"); });
  }

  function setDestinationFlag(details) {
    const node = $("#destination-flag"); if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.setAttribute("viewBox", "0 0 48 32"); svg.setAttribute("aria-hidden", "true"); svg.classList.add("flag-svg");
    const shape = (tag, attrs) => { const item = document.createElementNS("http://www.w3.org/2000/svg", tag); Object.entries(attrs).forEach(([key, value]) => item.setAttribute(key, value)); svg.append(item); };
    if (details.flag === "canada") { shape("rect", { width: 48, height: 32, fill: "#d9363e" }); shape("rect", { x: 12, width: 24, height: 32, fill: "#fffaf1" }); shape("path", { d: "M24 6l2 6 4-2-2 5 4 2-5 2 1 6-4-3-4 3 1-6-5-2 4-2-2-5 4 2z", fill: "#d9363e" }); }
    else if (details.flag === "united-states") { for (let index = 0; index < 7; index += 1) shape("rect", { y: index * 4.57, width: 48, height: 4.57, fill: index % 2 ? "#fffaf1" : "#c9323c" }); shape("rect", { width: 21, height: 17.5, fill: "#284b78" }); [[5,5],[10,5],[15,5],[7.5,9],[12.5,9],[17.5,9],[5,13],[10,13],[15,13]].forEach(([cx, cy]) => shape("circle", { cx, cy, r: 1, fill: "#fffaf1" })); }
    else if (details.flag === "japan") { shape("rect", { width: 48, height: 32, fill: "#fffaf1" }); shape("circle", { cx: 24, cy: 16, r: 9, fill: "#c9323c" }); }
    else if (details.flag === "portugal") { shape("rect", { width: 19, height: 32, fill: "#1e754c" }); shape("rect", { x: 19, width: 29, height: 32, fill: "#c9323c" }); shape("circle", { cx: 19, cy: 16, r: 6, fill: "#e8bb55", stroke: "#fffaf1", "stroke-width": 1 }); }
    else if (details.flag === "france") { shape("rect", { width: 16, height: 32, fill: "#284b78" }); shape("rect", { x: 16, width: 16, height: 32, fill: "#fffaf1" }); shape("rect", { x: 32, width: 16, height: 32, fill: "#c9323c" }); }
    else if (details.flag === "united-kingdom") { shape("rect", { width: 48, height: 32, fill: "#284b78" }); shape("path", { d: "M0 3l18 13H0zm48 0L30 16h18zM0 29l18-13H0zm48 0L30 16h18z", fill: "#fffaf1" }); shape("path", { d: "M0 5l16 11H8L0 10zm48 0L32 16h8l8-6zM0 27l16-11H8L0 22zm48 0L32 16h8l8 6z", fill: "#c9323c" }); shape("rect", { x: 20, width: 8, height: 32, fill: "#c9323c" }); shape("rect", { y: 12, width: 48, height: 8, fill: "#c9323c" }); }
    else if (details.flag === "italy") { shape("rect", { width: 16, height: 32, fill: "#1e754c" }); shape("rect", { x: 16, width: 16, height: 32, fill: "#fffaf1" }); shape("rect", { x: 32, width: 16, height: 32, fill: "#c9323c" }); }
    else if (details.flag === "spain") { shape("rect", { width: 48, height: 32, fill: "#c9323c" }); shape("rect", { y: 8, width: 48, height: 16, fill: "#e8bb55" }); }
    else if (details.flag === "mexico") { shape("rect", { width: 16, height: 32, fill: "#1e754c" }); shape("rect", { x: 16, width: 16, height: 32, fill: "#fffaf1" }); shape("rect", { x: 32, width: 16, height: 32, fill: "#c9323c" }); shape("circle", { cx: 24, cy: 16, r: 3, fill: "#8d6a32" }); }
    else if (details.flag === "australia") { shape("rect", { width: 48, height: 32, fill: "#284b78" }); shape("circle", { cx: 35, cy: 20, r: 4, fill: "#fffaf1" }); shape("circle", { cx: 41, cy: 8, r: 2, fill: "#fffaf1" }); shape("circle", { cx: 27, cy: 7, r: 1.6, fill: "#fffaf1" }); }
    else { node.textContent = "◎"; node.classList.add("is-neutral"); node.setAttribute("aria-label", `Globe fallback for ${details.country}`); return; }
    node.classList.remove("is-neutral"); node.append(svg); node.setAttribute("aria-label", `Flag of ${details.country}`);
  }

  function save() { window.localStorage.setItem(storageKey, JSON.stringify(state)); }
  function setText(selector, value) { const node = $(selector); if (node) node.textContent = String(value == null ? "" : value); }
  function alertUser(message) { const node = $("#alert"); if (!node) return; node.textContent = message || ""; node.hidden = !message; }
  function money(value) { return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Number(value || 0)); }
  function dateTime(value) { return value ? new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "Not available"; }
  function dateOnly(value) { if (!value) return "Not set"; const raw = String(value); const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T12:00:00`) : new Date(raw); return Number.isNaN(parsed.getTime()) ? "Not set" : parsed.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }); }
  function tripDates(trip) { if (!trip.startDate || !trip.endDate) return []; const start = new Date(`${trip.startDate}T12:00:00`); const end = new Date(`${trip.endDate}T12:00:00`); const count = Math.max(1, Math.min(14, Math.round((end - start) / 86400000) + 1)); return Array.from({ length: count }, (_, index) => { const date = new Date(start); date.setDate(start.getDate() + index); return date.toISOString().slice(0, 10); }); }
  function safeUrl(value) { try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) ? url.href : ""; } catch (_) { return ""; } }
  function el(tag, className, text) { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; }
  function button(label, className, handler) { const node = el("button", className, label); node.type = "button"; node.addEventListener("click", handler); return node; }

  function normaliseCategory(value) {
    const lower = String(value || "").toLowerCase();
    if (lower === "activity" || lower === "activities") return "attraction";
    if (lower === "hotel" || lower === "stay") return "lodging";
    return categories.some(([key]) => key === lower) ? lower : "attraction";
  }

  function normaliseOption(option) {
    const retrieved = option.retrieved_at || option.retrievedAt || new Date().toISOString();
    const expiry = option.expires_at || option.expiresAt || new Date(new Date(retrieved).getTime() + 6 * 60 * 60 * 1000).toISOString();
    const provider = option.provider || "sample_data";
    return {
      id: option.id || [provider, option.external_id || option.externalId || option.name].join(":"),
      provider,
      category: normaliseCategory(option.category),
      externalId: option.external_id || option.externalId || option.name || "sample-option",
      name: option.name || option.title || "TripSync option",
      price: Number(option.estimated_price ?? option.price ?? 0),
      currency: option.currency || "USD",
      sourceUrl: option.source_url || option.sourceUrl || "",
      retrievedAt: retrieved,
      expiresAt: expiry,
      availability: option.availability_note || option.availability || "Availability was not supplied by the source.",
      detail: option.detail || option.description || "A compact result for traveler review.",
      fit: option.fit || "Fits the request; compare the tradeoffs before saving.",
      fitScore: Number(option.fitScore || option.fit_score || 75),
      sample: Boolean(option.payload?.sample_fallback || option.sample || provider === "sample_data" || provider === "google_places"),
      testMode: Boolean(option.payload?.test_mode || provider === "duffel_test"),
      schedule: option.schedule || option.payload?.schedule || null,
      airline: option.airline || option.payload?.airline || "",
      address: option.address || option.payload?.address || "",
      mapUrl: option.map_url || option.mapUrl || option.payload?.map_url || "",
      rating: Number(option.rating ?? option.payload?.rating ?? 0) || null,
      reviewCount: Number(option.review_count ?? option.reviewCount ?? option.payload?.review_count ?? 0) || null,
      meal: option.meal || option.payload?.meal || "",
      destination: option.destination || option.payload?.destination || "",
    };
  }

  function flightCode(value, fallback) { const known = { seattle: "SEA", vancouver: "YVR", portland: "PDX", "san francisco": "SFO", "los angeles": "LAX", "new york": "JFK", chicago: "ORD", london: "LHR", paris: "CDG", tokyo: "NRT" }; return known[String(value || "").trim().toLowerCase()] || String(value || fallback).replace(/[^a-z]/gi, "").slice(0, 3).toUpperCase() || fallback; }

  function destinationProfile(destination) {
    const details = destinationDetails(destination); const city = details.city; const key = city.toLowerCase();
    if (key === "los angeles") return { city, airport: "LAX", neighborhoods: ["Santa Monica", "Silver Lake", "Arts District", "Venice"], restaurants: [{ name: "Santa Monica market dinner", address: "Santa Monica, Los Angeles" }, { name: "Silver Lake neighborhood table", address: "Silver Lake, Los Angeles" }, { name: "Arts District kitchen", address: "Arts District, Los Angeles" }], attractions: [{ name: "Santa Monica waterfront walk", address: "Santa Monica, Los Angeles" }, { name: "Griffith Observatory overlook", address: "Griffith Park, Los Angeles" }, { name: "Downtown arts afternoon", address: "Downtown Los Angeles" }, { name: "Venice Beach boardwalk", address: "Venice, Los Angeles" }] };
    if (key === "vancouver") return { city, airport: "YVR", neighborhoods: ["Granville Island", "Main Street", "Canada Place", "North Shore"], restaurants: [{ name: "Granville Island Market", address: "Granville Island, Vancouver" }, { name: "Published on Main", address: "Main Street, Vancouver" }, { name: "Miku Waterfront", address: "Canada Place, Vancouver" }], attractions: [{ name: "Stanley Park seawall", address: "Stanley Park, Vancouver" }, { name: "Museum and waterfront afternoon", address: "Vancouver waterfront" }, { name: "Granville Island studios", address: "Granville Island, Vancouver" }, { name: "North Shore lookout", address: "North Vancouver" }] };
    return { city, airport: flightCode(city, "DST"), neighborhoods: ["central district", "waterfront district", "old town", "local market"], restaurants: [{ name: `${city} neighborhood kitchen`, address: `Central district, ${city}` }, { name: `${city} market hall`, address: `Local market, ${city}` }, { name: `${city} local table`, address: `Waterfront district, ${city}` }], attractions: [{ name: `${city} city walk`, address: `Central district, ${city}` }, { name: `${city} cultural center`, address: `Arts district, ${city}` }, { name: `${city} scenic lookout`, address: `Waterfront district, ${city}` }, { name: `${city} local market`, address: `Old town, ${city}` }] };
  }

  function destinationKey(value) { return destinationDetails(value).city.trim().toLowerCase(); }
  function rowMatchesTrip(row, trip) {
    const text = [row?.title, row?.detail, row?.activity?.name, row?.activity?.location, row?.restaurant?.name, row?.restaurant?.location].filter(Boolean).join(" ").toLowerCase();
    const current = destinationKey(trip?.destination);
    const known = [
      { key: "vancouver", words: ["vancouver", "granville island", "stanley park", "north vancouver", "miku waterfront"] },
      { key: "los angeles", words: ["los angeles", "santa monica", "silver lake", "arts district", "griffith", "venice beach"] },
    ];
    const match = known.find((item) => item.words.some((word) => text.includes(word)));
    return !match || match.key === current;
  }
  function scopeOptions(trip, options = []) {
    const currentDestination = destinationKey(trip?.destination);
    return options.filter((raw) => {
      const option = raw.destination ? raw : normaliseOption(raw); const markedDestination = option.destination || option.payload?.destination || "";
      if (markedDestination) return destinationKey(markedDestination) === currentDestination;
      return !(option.sample || option.testMode || ["google_places", "yelp", "serpapi", "sample_data"].includes(option.provider));
    });
  }

  function sampleOptions(trip, refreshedAt = new Date().toISOString()) {
    const expiry = new Date(new Date(refreshedAt).getTime() + 6 * 60 * 60 * 1000).toISOString();
    const profile = destinationProfile(trip.destination); const slug = profile.city.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "destination";
    const budget = Number(trip.budget || 1800); const originCode = flightCode(trip.origin, "ORG"); const destinationCode = profile.airport || flightCode(trip.destination, "DST");
    const make = (provider, category, externalId, name, price, detail, fit, availability, sourceUrl, metadata = {}) => normaliseOption({ provider, category, external_id: externalId, name, estimated_price: Math.round(price), detail, fit, availability_note: availability, source_url: sourceUrl, retrieved_at: refreshedAt, expires_at: expiry, destination: profile.city, payload: { sample_fallback: provider !== "duffel_test", test_mode: provider === "duffel_test", destination: profile.city, ...metadata.payload }, ...metadata });
    return [
      make("duffel_test", "flight", `duffel-test-${slug}-sunrise`, "Northstar Air · Sunrise", Math.min(budget * 0.28, 520), "Made-up flight data for safe building and testing.", "Earliest arrival for a full first day.", "Test data only; not a real offer.", "https://duffel.com/docs/guides/test-mode", { airline: "Northstar Air", schedule: { outbound: { time: "7:10 AM → 8:05 AM", route: `${originCode} → ${destinationCode}`, duration: "55m · nonstop" }, return: { time: "6:40 PM → 7:30 PM", route: `${destinationCode} → ${originCode}`, duration: "50m · nonstop" } } }),
      make("duffel_test", "flight", `duffel-test-${slug}-midday`, "Northstar Air · Midday", Math.min(budget * 0.31, 585), "Made-up flight data for safe building and testing.", "Balanced timing with a relaxed departure.", "Test data only; not a real offer.", "https://duffel.com/docs/guides/test-mode", { airline: "Northstar Air", schedule: { outbound: { time: "11:35 AM → 12:30 PM", route: `${originCode} → ${destinationCode}`, duration: "55m · nonstop" }, return: { time: "3:10 PM → 4:00 PM", route: `${destinationCode} → ${originCode}`, duration: "50m · nonstop" } } }),
      make("duffel_test", "flight", `duffel-test-${slug}-evening`, "Northstar Air · Evening", Math.min(budget * 0.26, 490), "Made-up flight data for safe building and testing.", "Lowest sample fare with an evening arrival.", "Test data only; not a real offer.", "https://duffel.com/docs/guides/test-mode", { airline: "Northstar Air", schedule: { outbound: { time: "6:20 PM → 7:15 PM", route: `${originCode} → ${destinationCode}`, duration: "55m · nonstop" }, return: { time: "8:25 AM → 9:15 AM", route: `${destinationCode} → ${originCode}`, duration: "50m · nonstop" } } }),
      make("serpapi", "lodging", `serpapi-sample-${slug}-hotel`, `${profile.city} central hotel`, Math.min(budget * 0.34, 610), "Saved Google Hotels comparison result for this destination.", "Central location supports food and neighborhood interests.", "Saved estimate; verify live availability before purchase.", "https://serpapi.com/", { address: `${profile.neighborhoods[0]}, ${profile.city}` }),
      make("sample_data", "transportation", "sample-city-pass", "City transit pass", Math.min(budget * 0.05, 90), "TripSync sample estimate for local transportation.", "Flexible and lower-cost than repeated rides.", "Sample estimate; route coverage needs confirmation.", ""),
      ...profile.restaurants.map((place, index) => make(index === 1 ? "yelp" : "google_places", "restaurant", `places-sample-${slug}-restaurant-${index + 1}`, place.name, [32, 78, 64][index], `${index === 1 ? "Yelp" : "Google Places"} sample restaurant result for ${profile.city}.`, "A destination-specific option to review before saving.", "Sample place data; confirm hours and menu prices.", index === 1 ? "https://www.yelp.com/" : "https://developers.google.com/maps/documentation/places/web-service", { meal: "Dinner", address: place.address, rating: [4.6, 4.5, 4.4][index], reviewCount: [1280, 890, 2140][index], mapUrl: "https://www.google.com/maps" })),
      ...profile.attractions.map((place, index) => make("google_places", "attraction", `places-sample-${slug}-attraction-${index + 1}`, place.name, [0, 42, 0, 58][index], `Google Places sample attraction result for ${profile.city}.`, "A destination-specific activity to review before saving.", "Sample place data; check opening conditions and admission before going.", "https://developers.google.com/maps/documentation/places/web-service", { address: place.address, rating: [4.8, 4.5, 4.7, 4.6][index], reviewCount: [5600, 1830, 4200, 3100][index], mapUrl: "https://www.google.com/maps" })),
    ];
  }

  function hydrateDemoOptions(trip, options) {
    const originCode = flightCode(trip.origin, "ORG"); const destinationCode = flightCode(trip.destination, "DST");
    const scoped = scopeOptions(trip, options).map(normaliseOption); const hydrated = scoped.map((option) => option.category === "flight" && !option.schedule ? { ...option, airline: option.airline || "Northstar Air", schedule: { outbound: { time: "7:10 AM → 8:05 AM", route: `${originCode} → ${destinationCode}`, duration: "55m · nonstop" }, return: { time: "6:40 PM → 7:30 PM", route: `${destinationCode} → ${originCode}`, duration: "50m · nonstop" } } } : option);
    const samples = sampleOptions(trip); const counts = Object.fromEntries(categories.map(([key]) => [key, hydrated.filter((option) => option.category === key).length]));
    const additions = samples.filter((option) => !hydrated.some((existing) => existing.id === option.id) && ((option.category === "flight" && counts.flight < 3) || (option.category === "restaurant" && counts.restaurant < 3) || (option.category === "attraction" && counts.attraction < 4)));
    return [...hydrated, ...additions];
  }

  function formTrip() {
    const data = Object.fromEntries(new FormData($("#trip-form")).entries());
    data.dryRun = Boolean($("#trip-form").elements.dryRun?.checked);
    return data;
  }

  function validate(trip) {
    const errors = [];
    if (!trip.destination || !trip.origin) errors.push("Add a destination and departure city.");
    if (!trip.startDate || !trip.endDate) errors.push("Add both travel dates.");
    if (trip.startDate && trip.endDate && trip.endDate < trip.startDate) errors.push("The end date must be on or after the start date.");
    if (!Number(trip.travelers) || Number(trip.travelers) < 1 || Number(trip.travelers) > 12) errors.push("Travelers must be between 1 and 12.");
    if (!Number(trip.budget) || Number(trip.budget) <= 0) errors.push("Enter a positive total budget.");
    if (!trip.interests) errors.push("Add at least one interest so the plan can be personalized.");
    return errors;
  }

  function freshness(option) {
    if (!option.expiresAt || new Date(option.expiresAt) <= new Date()) return { label: "Refresh due", className: "freshness-due" };
    if (option.sample || option.testMode) return { label: option.testMode ? "Test data" : "Sample data", className: "freshness-sample" };
    return { label: "Fresh", className: "freshness-fresh" };
  }

  function current() { return preview || state; }
  function optionsFor(category, source = current().options || []) { return source.filter((option) => option.category === category && !current().dismissed?.includes(option.id)); }
  function staleCategories(source = current().options || []) { return categories.map(([key]) => key).filter((key) => !optionsFor(key, source).some((option) => freshness(option).label !== "Refresh due")); }
  function selectOptions(source = current().options || []) { const wanted = ["flight", "lodging", "transportation", "restaurant", "attraction"]; return wanted.map((key) => optionsFor(key, source)[0]).filter(Boolean); }

  function buildDayRows(trip, options, existingRows = []) {
    const dates = tripDates(trip); const scoped = scopeOptions(trip, options); const activities = scoped.filter((option) => option.category === "attraction"); const restaurants = scoped.filter((option) => option.category === "restaurant");
    return dates.map((date, index) => {
      const saved = existingRows[index] || {}; const savedMatches = rowMatchesTrip(saved, trip); const savedActivity = savedMatches ? saved.activity : null; const savedRestaurant = savedMatches ? saved.restaurant : null; const activity = activities[index % Math.max(activities.length, 1)]; const restaurant = restaurants[index % Math.max(restaurants.length, 1)];
      const activityName = savedActivity?.name || activity?.name || (savedMatches ? saved.title : "") || "Neighborhood discovery block"; const restaurantName = savedRestaurant?.name || restaurant?.name || "Local restaurant to confirm";
      return {
        day: savedMatches ? (saved.day || `Day ${index + 1}`) : `Day ${index + 1}`,
        date: savedMatches ? (saved.date || date) : date,
        title: savedMatches && saved.title ? saved.title : `${index === 0 ? "Arrive and explore" : "Explore"}: ${activityName}`,
        detail: savedMatches && saved.detail ? saved.detail : activity?.detail || "Timing requires traveler review.",
        activity: { name: savedActivity?.name || activityName, time: savedActivity?.time || (index === 0 ? "2:00 PM" : "10:00 AM"), location: savedActivity?.location || activity?.address || trip.destination, detail: savedActivity?.detail || activity?.fit || "Confirm timing and admission before the day begins.", rating: activity?.rating, reviewCount: activity?.reviewCount, provider: activity?.provider },
        restaurant: { name: savedRestaurant?.name || restaurantName, meal: savedRestaurant?.meal || restaurant?.meal || "Dinner", time: savedRestaurant?.time || "7:00 PM", location: savedRestaurant?.location || restaurant?.address || trip.destination, detail: savedRestaurant?.detail || restaurant?.fit || "Confirm hours, menu pricing, and any reservation requirement.", rating: restaurant?.rating, reviewCount: restaurant?.reviewCount, provider: restaurant?.provider },
      };
    });
  }

  function buildDraft(trip, options, judgment = "The fixed rules held this draft for traveler review.") {
    const selected = selectOptions(options); const total = selected.reduce((sum, option) => sum + option.price, 0); const budget = Number(trip.budget || 0); const budgetVariance = budget - total; const warnings = [];
    if (budgetVariance < 0) warnings.push(`Estimated total is ${money(Math.abs(budgetVariance))} over the stated budget.`);
    if (!options.some((option) => option.category === "restaurant")) warnings.push("No supported food option was available for this draft.");
    warnings.push("Activity times, restaurant hours, and availability need traveler verification before the trip.");
    return { total, overBudget: total > budget, check: { status: warnings.length > 1 || budgetVariance < 0 ? "Pass with warnings" : "Pass", budgetVariance, warnings }, judgment, rows: buildDayRows(trip, options) };
  }

  function addActivity(text, detail = "") {
    const entry = { at: new Date().toISOString(), text, detail };
    state.activity = [entry, ...(state.activity || [])].slice(0, 12);
  }

  async function livePlan(trip, dryRun, categoryList) {
    if (!config.publishableKey || !config.supabaseUrl || !session) return null;
    const endpoint = config.supabaseUrl.replace(/\/$/, "") + "/functions/v1/" + (config.agentFunction || "agent");
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", apikey: config.publishableKey, Authorization: "Bearer " + session.access_token }, body: JSON.stringify({ action: "plan", trip, categories: categoryList, dry_run: dryRun }) });
    if (!response.ok) throw new Error("The live planning function returned " + response.status + ".");
    return response.json();
  }

  function planFromResponse(trip, response, dryRun) {
    const now = new Date().toISOString();
    const options = scopeOptions(trip, (response?.options || []).map((option) => normaliseOption({ ...option, retrieved_at: option.retrieved_at || now })));
    const finalOptions = options.length ? options : sampleOptions(trip, now);
    const fallbackDraft = buildDraft(trip, finalOptions, response?.usage?.model ? `Reviewed with ${response.usage.model}; evidence remains for traveler review.` : undefined);
    const draft = response?.itinerary ? { ...fallbackDraft, ...response.itinerary, rows: buildDayRows(trip, finalOptions, Array.isArray(response.itinerary.rows) ? response.itinerary.rows : []) } : fallbackDraft;
    if (!draft.check) draft.check = fallbackDraft.check;
    return { trip, options: finalOptions, draft, status: response?.status || "held", refreshCount: 1, paused: false, lastRunAt: now, dryRun: Boolean(dryRun), tripId: response?.trip_id || null, dismissed: [], shortlist: [], activity: [{ at: now, text: dryRun ? "Previewed a proposed research set" : "Created a draft itinerary", detail: "refresh-travel-options Skill checked saved results first; unconfigured providers use labeled sample data." }] };
  }

  async function createPlan(trip) {
    const errors = validate(trip);
    if (errors.length) { alertUser(errors.join(" ")); return; }
    alertUser(trip.dryRun ? "Preparing a dry-run preview. Nothing will be saved." : "Checking saved results and preparing a compact research set…");
    const categoryList = categories.map(([key]) => key);
    try {
      const response = await livePlan(trip, trip.dryRun, categoryList);
      const next = planFromResponse(trip, response, trip.dryRun);
      if (trip.dryRun) preview = next;
      else { Object.assign(state, next); save(); }
      alertUser(trip.dryRun ? "Dry-run preview ready. No trip, option, or decision was saved." : "Draft ready. Review estimates and evidence before approving.");
      render();
    } catch (error) {
      const now = new Date().toISOString();
      const options = sampleOptions(trip, now);
      const next = { trip, options, draft: buildDraft(trip, options), status: "held", refreshCount: 1, paused: false, lastRunAt: now, dryRun: Boolean(trip.dryRun), tripId: null, dismissed: [], shortlist: [], activity: [{ at: now, text: trip.dryRun ? "Previewed labeled sample data" : "Created a sample-data draft", detail: "refresh-travel-options Skill ran; no configured provider was called and nothing was presented as live availability." }] };
      if (trip.dryRun) preview = next; else { Object.assign(state, next); save(); }
      alertUser(`${error.message || "Live providers are unavailable."} Showing clearly labeled TripSync sample data.`);
      render();
    }
  }

  function refreshCategories(requested = staleCategories()) {
    const data = current();
    if (data.paused) { alertUser("Refresh held because this trip is paused. Resume the trip when you want to check again."); return; }
    if (!requested.length) { alertUser("Everything is fresh. TripSync reused the saved results and made no provider calls."); return; }
    if (Number(data.refreshCount || 0) >= 10) { alertUser("Refresh held: this trip has used all 10 automatic price refreshes allowed today."); return; }
    const refreshedAt = new Date().toISOString();
    const newOptions = sampleOptions(data.trip, refreshedAt);
    const retained = (data.options || []).filter((option) => !requested.includes(option.category));
    const updated = { ...data, options: [...retained, ...newOptions.filter((option) => requested.includes(option.category))], refreshCount: Number(data.refreshCount || 0) + 1, lastRunAt: refreshedAt, status: "held", activity: [{ at: refreshedAt, text: `Checked ${requested.map((key) => categoryNames[key]).join(", ")}`, detail: "refresh-travel-options Skill reused fresh categories; refreshed results are labeled sample or test data." }, ...(data.activity || [])].slice(0, 12) };
    updated.draft = buildDraft(updated.trip, updated.options);
    if (preview) preview = updated; else { Object.assign(state, updated); save(); }
    alertUser(`Checked ${requested.length} ${requested.length === 1 ? "category" : "categories"}; fresh results were reused.`);
    render();
  }

  function renderOverview(data) {
    const node = $("#trip-overview"); if (!node) return; while (node.firstChild) node.removeChild(node.firstChild);
    [["Route", `${data.trip.origin} → ${data.trip.destination}`], ["Dates", `${dateOnly(data.trip.startDate)} – ${dateOnly(data.trip.endDate)}`], ["Travelers", `${data.trip.travelers}`], ["Budget", money(data.trip.budget)]].forEach(([label, value]) => { const item = el("div", "overview-item"); item.append(el("span", "overview-label", label), el("strong", "", value)); node.append(item); });
  }

  function renderCategories(data) {
    const grid = $("#category-grid"); if (!grid) return; while (grid.firstChild) grid.removeChild(grid.firstChild);
    categories.forEach(([key, label, icon]) => {
      const list = optionsFor(key, data.options); const fresh = list.filter((option) => freshness(option).label !== "Refresh due"); const last = list.slice().sort((a, b) => new Date(b.retrievedAt) - new Date(a.retrievedAt))[0];
      const card = el("article", "category-card"); const visual = el("div", "category-visual"); visual.append(imageNode(destinationMedia(data.trip.destination).categories[key], `${label} in ${data.trip.destination}`, "category-photo"), el("div", "category-icon", icon)); card.append(visual); const content = el("div", "category-content"); content.append(el("h3", "", label));
      const stateLabel = list.length === 0 ? "Missing" : fresh.length ? (fresh[0].sample || fresh[0].testMode ? "Sample data" : "Fresh") : "Refresh due";
      const stateNode = el("span", "freshness-badge " + (stateLabel === "Fresh" ? "freshness-fresh" : stateLabel === "Refresh due" ? "freshness-due" : "freshness-sample"), stateLabel); content.append(stateNode, el("p", "category-meta", `${list.length} saved option${list.length === 1 ? "" : "s"} · ${last ? "checked " + dateTime(last.retrievedAt) : "not checked yet"}`));
      const actions = el("div", "category-actions"); actions.append(button("View options", "text-button", () => { $("#category-filter").value = key; $("#results-panel").scrollIntoView({ behavior: "smooth", block: "start" }); renderOptions(data); })); actions.append(button(stateLabel === "Refresh due" || !list.length ? "Refresh category" : "Refresh anyway", "text-button", () => refreshCategories([key]))); card.append(content, actions); grid.append(card);
    });
  }

  function renderOptions(data) {
    const grid = $("#options-grid"); const empty = $("#results-empty"); if (!grid || !empty) return; while (grid.firstChild) grid.removeChild(grid.firstChild);
    const filter = $("#category-filter")?.value || "all"; const sort = $("#sort-select")?.value || "fit";
    let options = (data.options || []).filter((option) => filter === "all" || option.category === filter).filter((option) => !(data.dismissed || []).includes(option.id));
    if (sort === "price") options.sort((a, b) => a.price - b.price); else if (sort === "recent") options.sort((a, b) => new Date(b.retrievedAt) - new Date(a.retrievedAt)); else options.sort((a, b) => b.fitScore - a.fitScore);
    empty.hidden = Boolean(options.length); if (!options.length) return;
    options.forEach((option) => {
      const card = el("article", "option-card"); const visual = el("div", "option-visual"); visual.append(imageNode(destinationMedia(data.trip.destination).categories[option.category], `${option.name} in ${data.trip.destination}`, "option-photo")); card.append(visual); const top = el("div", "option-top"); top.append(el("span", "option-category", categoryNames[option.category]), el("span", "freshness-badge " + freshness(option).className, freshness(option).label)); card.append(top, el("h3", "", option.name));
      const price = el("strong", "option-price", option.price ? `${money(option.price)} estimated` : "Price not supplied"); card.append(price, el("p", "option-fit", option.fit));
      if (option.category === "restaurant") card.append(el("p", "place-address", `${option.address || data.trip.destination}${option.meal ? ` · ${option.meal}` : ""}`));
      if (option.category === "flight" && option.schedule) { const schedule = el("div", "flight-schedule"); [["Outbound", option.schedule.outbound], ["Return", option.schedule.return]].forEach(([label, leg]) => { if (!leg) return; const row = el("div", "flight-leg"); row.append(el("span", "flight-leg-label", label), el("strong", "", leg.time || "Time not supplied"), el("span", "flight-leg-route", `${leg.route || "Route to be confirmed"} · ${leg.duration || "Duration not supplied"}`)); schedule.append(row); }); card.append(schedule); }
      if (option.rating) card.append(el("p", "place-review", `${option.rating.toFixed(1)} ★ · ${option.reviewCount ? option.reviewCount.toLocaleString() + " reviews" : "public reviews"} · ${option.provider === "yelp" ? "Yelp" : "Google Places"}`));
      const evidence = el("dl", "option-evidence"); [["Source", option.provider === "duffel_test" ? "Duffel test mode" : option.provider === "sample_data" ? "TripSync sample data" : option.provider], ["Source ID", option.externalId || "Unavailable"], ["Retrieved", dateTime(option.retrievedAt)], ["Expires", dateTime(option.expiresAt)], ["Availability", option.availability]].forEach(([term, value]) => { evidence.append(el("dt", "", term), el("dd", "", value)); }); card.append(evidence, el("p", "option-detail", option.detail));
      const links = el("div", "option-links"); const url = safeUrl(option.sourceUrl); if (url) { const link = el("a", "text-button", "View source"); link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer"; links.append(link); } else links.append(el("span", "muted", "Source link unavailable")); if (option.category === "restaurant") { const mapUrl = safeUrl(option.mapUrl); if (mapUrl) { const mapLink = el("a", "text-button", "Open map"); mapLink.href = mapUrl; mapLink.target = "_blank"; mapLink.rel = "noopener noreferrer"; links.append(mapLink); } }
      const saved = (data.shortlist || []).includes(option.id); const chooseLabel = option.category === "flight" ? (saved ? "Flight chosen" : "Choose this flight") : (saved ? "Saved to shortlist" : "Save to shortlist"); links.append(button(chooseLabel, saved ? "secondary-button is-saved" : "secondary-button", () => toggleShortlist(option.id))); links.append(button("Remove", "text-button", () => dismiss(option.id))); card.append(links); grid.append(card);
    });
  }

  function toggleShortlist(id) { const target = current(); target.shortlist = target.shortlist || []; target.shortlist = target.shortlist.includes(id) ? target.shortlist.filter((item) => item !== id) : [...target.shortlist, id].slice(0, 20); if (!preview) save(); render(); }
  function dismiss(id) { const target = current(); target.dismissed = [...(target.dismissed || []), id]; target.shortlist = (target.shortlist || []).filter((item) => item !== id); if (!preview) save(); render(); }

  function renderShortlist(data) {
    const list = $("#shortlist-list"); if (!list) return; while (list.firstChild) list.removeChild(list.firstChild); const chosen = (data.options || []).filter((option) => (data.shortlist || []).includes(option.id)); setText("#shortlist-count", chosen.length); setText("#shortlist-stat", chosen.length); if (!chosen.length) { list.append(el("span", "muted", "Save an option to compare it here.")); return; } chosen.forEach((option) => { const row = el("div", "shortlist-row"); row.append(el("strong", "", option.name), el("span", "", `${money(option.price)} · ${categoryNames[option.category]}`), button("Remove", "text-button", () => toggleShortlist(option.id))); list.append(row); }); }

  function renderActivity(data) {
    const list = $("#source-list"); if (!list) return; while (list.firstChild) list.removeChild(list.firstChild); const entries = data.activity || []; if (!entries.length) { list.append(el("span", "muted", "No sources checked yet.")); return; } entries.forEach((entry) => { const row = el("div", "source-row"); row.append(el("strong", "", entry.text), el("span", "", `${dateTime(entry.at)}${entry.detail ? " · " + entry.detail : ""}`)); list.append(row); }); }

  function renderItinerary(data, hasPlan) {
    const node = $("#itinerary-content");
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
    node.classList.toggle("empty-state", !hasPlan);
    if (!hasPlan) {
      node.append(el("span", "empty-icon", "✦"), el("h3", "", "Your plan will appear here"), el("p", "", "Enter a trip request to compare options and see the evidence behind the draft."));
      return;
    }

    const trip = data.trip || {};
    const draft = data.draft && typeof data.draft === "object" ? data.draft : {};
    const savedRows = Array.isArray(draft.rows) ? draft.rows : Array.isArray(draft.days) ? draft.days : [];
    const rows = buildDayRows(trip, data.options || [], savedRows);
    const estimate = Number.isFinite(Number(draft.total)) ? Number(draft.total) : selectOptions(data.options).reduce((sum, option) => sum + Number(option.price || 0), 0);
    const budget = Number(trip.budget || 0);
    const budgetVariance = Number.isFinite(Number(draft.check?.budgetVariance)) ? Number(draft.check.budgetVariance) : budget - estimate;
    const card = el("div", "itinerary-card");
    const summary = el("div", "trip-summary");
    [["Route", `${trip.origin || "Departure city"} to ${trip.destination || "Destination"}`], ["Dates", `${dateOnly(trip.startDate)} to ${dateOnly(trip.endDate)}`], ["Estimate", money(estimate)], ["Budget", money(budget)]].forEach(([label, value]) => { const item = el("div"); item.append(el("span", "", label), el("strong", "", value)); summary.append(item); });
    card.append(summary);
    const progress = el("div", "itinerary-progress"); progress.append(el("span", "progress-label", "Trip rhythm"), el("strong", "", `${rows.length} planned day${rows.length === 1 ? "" : "s"}`)); const progressTrack = el("span", "progress-track"); progressTrack.append(el("span", "progress-fill")); progress.append(progressTrack); card.append(progress);
    rows.forEach((row, index) => { const day = el("div", "day-row"); day.append(el("span", "day-label", row.day || `Day ${index + 1}`)); const content = el("div"); content.append(el("strong", "", row.title || row.name || "Planned travel block"), el("span", "itinerary-date", dateOnly(row.date))); const blocks = el("div", "itinerary-blocks"); const item = row.activity; if (item) { const block = el("div", "itinerary-block activity-block"); block.append(el("span", "itinerary-block-label", "Do"), el("strong", "", item.name || "Place to confirm"), el("span", "itinerary-block-meta", `${item.time || "Time to confirm"} · ${item.location || trip.destination || "Area to confirm"}`), el("p", "", item.detail || "Confirm hours and availability.")); if (item.rating) block.append(el("span", "itinerary-rating", `${Number(item.rating).toFixed(1)} ★${item.reviewCount ? ` · ${Number(item.reviewCount).toLocaleString()} reviews` : ""}`)); blocks.append(block); } content.append(blocks, el("p", "day-note", row.detail || "Timing requires traveler review.")); day.append(content); card.append(day); });
    if (draft.check || budget) { const check = el("div", "budget-check"); const status = draft.check?.status || (budgetVariance >= 0 ? "Pass with review notes" : "Pass with warnings"); check.append(el("strong", "", `Budget and schedule check: ${status}`), el("span", "", `${budgetVariance >= 0 ? money(budgetVariance) + " remaining" : money(Math.abs(budgetVariance)) + " over budget"}`)); (draft.check?.warnings || []).forEach((warning) => check.append(el("p", "", warning))); card.append(check); }
    if (draft.judgment) card.append(el("p", "judgment", draft.judgment));
    if (draft.overBudget || budgetVariance < 0) card.append(el("p", "alert", "This draft is above the stated budget and is held for traveler approval."));
    node.append(card);
  }

  function renderFinalPackage(data, hasPlan) {
    const panel = $("#completion-panel"); if (!panel) return; const ready = hasPlan && (data.status === "approved" || data.delivered || data.monitoring?.enabled); panel.hidden = !ready; if (!ready) return;
    const delivered = Boolean(data.delivered || data.monitoring?.enabled); const status = $("#completion-status"); status.textContent = data.monitoring?.enabled ? "Complete" : delivered ? "Delivered" : "Approved"; status.className = "status-pill " + (data.monitoring?.enabled || delivered ? "status-approved" : "status-held");
    setText("#delivery-copy", delivered ? "This final itinerary was generated from the approved plan. Prices and availability can change; verify before booking elsewhere." : "The traveler approved this plan. Generate the readable final itinerary before saving monitoring preferences."); const deliver = $("#deliver-button"); deliver.disabled = delivered; deliver.textContent = delivered ? "Final itinerary delivered" : "Deliver final itinerary";
    const packageNode = $("#final-package"); while (packageNode.firstChild) packageNode.removeChild(packageNode.firstChild); packageNode.hidden = !delivered; if (delivered) { packageNode.append(el("h3", "", "Final itinerary package"), el("p", "", `${data.trip.origin} → ${data.trip.destination} · ${dateOnly(data.trip.startDate)} to ${dateOnly(data.trip.endDate)} · ${money(data.draft.total)} estimated`)); const list = el("ul", "final-package-list"); selectOptions(data.options).forEach((option) => list.append(el("li", "", `${categoryNames[option.category]}: ${option.name} · ${option.price ? money(option.price) : "price not supplied"} · ${option.provider}`))); packageNode.append(list); if (data.draft.check?.warnings?.length) packageNode.append(el("p", "", "Review notes: " + data.draft.check.warnings.join(" "))); }
    const form = $("#monitoring-form"); form.hidden = !delivered; if (delivered && !form.elements.monitorUntil.value) form.elements.monitorUntil.value = data.trip.endDate;
  }

  function renderDestination(data, hasPlan) {
    const meta = $("#destination-meta"); if (!meta) return; meta.hidden = !hasPlan; const details = destinationDetails(hasPlan ? data.trip.destination : ""); setText("#hero-title", hasPlan ? details.city : "Find your way, beautifully."); setText("#top-trip-label", hasPlan ? details.city : "Plan a trip"); setText("#destination-name", details.city); setText("#destination-region", details.region); setText("#destination-dates", hasPlan ? `${dateOnly(data.trip.startDate)} – ${dateOnly(data.trip.endDate)} · ${data.trip.travelers} traveler${Number(data.trip.travelers) === 1 ? "" : "s"}` : ""); setDestinationFlag(details); const heroImage = $("#hero-image"); if (heroImage) { heroImage.src = destinationMedia(hasPlan ? data.trip.destination : "Vancouver").hero; heroImage.alt = hasPlan ? `${details.city} travel landscape` : "Vancouver mountains and waterfront"; bindImageFallback(heroImage); }
    const action = $("#hero-action"); if (action) action.hidden = !hasPlan;
  }

  function renderNavigation(data, hasPlan) {
    const nav = $("#trip-nav"); if (!nav) return; nav.hidden = !hasPlan; const selected = $("#category-filter")?.value || "all"; nav.querySelectorAll(".nav-tab").forEach((tab) => { const active = tab.dataset.section === "overview" ? selected === "all" : tab.dataset.category === selected; tab.classList.toggle("is-selected", active); });
  }

  function bindDesignControls() {
    const preferenceMap = { "theme-choice": "theme", "accent-choice": "accent", "font-choice": "font", "decoration-choice": "decoration" }; Object.entries(preferenceMap).forEach(([id, key]) => { $("#" + id)?.addEventListener("change", (event) => { preferences[key] = event.target.value; savePreferences(); applyPreferences(); }); }); $("#motion-choice")?.addEventListener("change", (event) => { preferences.reduceMotion = event.target.checked; savePreferences(); applyPreferences(); }); $("#reset-preferences")?.addEventListener("click", () => { Object.assign(preferences, defaultPreferences); savePreferences(); applyPreferences(); alertUser("TripSync design preferences reset to the default journal style."); }); $("#hero-action")?.addEventListener("click", () => { $("#dashboard-section")?.scrollIntoView({ behavior: preferences.reduceMotion ? "auto" : "smooth", block: "start" }); }); $("#trip-nav")?.addEventListener("click", (event) => { const tab = event.target.closest(".nav-tab"); if (!tab) return; event.preventDefault(); const category = tab.dataset.category || "all"; if ($("#category-filter")) $("#category-filter").value = category; renderOptions(current()); renderNavigation(current(), Boolean(current().trip && current().draft)); const target = category === "all" ? $("#dashboard-section") : $("#results-panel"); target?.scrollIntoView({ behavior: preferences.reduceMotion ? "auto" : "smooth", block: "start" }); }); applyPreferences();
  }

  async function liveDecision(action, payload = {}) {
    if (!config.publishableKey || !config.supabaseUrl || !session || !payload.trip_id) return null; const endpoint = config.supabaseUrl.replace(/\/$/, "") + "/functions/v1/" + (config.agentFunction || "agent"); const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", apikey: config.publishableKey, Authorization: "Bearer " + session.access_token }, body: JSON.stringify({ action, ...payload }) }); if (!response.ok) throw new Error("The live decision function returned " + response.status + "."); return response.json();
  }

  async function deliverFinal() {
    if (preview || state.status !== "approved") return; try { await liveDecision("deliver", { trip_id: state.tripId }); } catch (error) { alertUser(`${error.message} The demo delivery remains available locally.`); }
    state.delivered = true; state.finalPackage = { deliveredAt: new Date().toISOString(), itinerary: state.draft, options: selectOptions(state.options) }; state.activity = [{ at: new Date().toISOString(), text: "Delivered the final itinerary package", detail: "Generated from the approved plan; no booking or purchase occurred." }, ...(state.activity || [])].slice(0, 12); save(); render(); alertUser("Final itinerary delivered. Nothing was booked or purchased.");
  }

  async function saveMonitoring(event) {
    event.preventDefault(); if (preview || !state.delivered) return; const form = event.currentTarget; const selected = [...form.querySelectorAll('input[name="monitorCategory"]:checked')].map((input) => input.value); if (!selected.length) { alertUser("Choose at least one category to monitor, or leave monitoring off."); return; } const monitoring = { categories: selected, thresholdAmount: Number(form.elements.monitorAmount.value), thresholdMinutes: Number(form.elements.monitorMinutes.value), monitorUntil: form.elements.monitorUntil.value, enabled: true, savedAt: new Date().toISOString() }; try { await liveDecision("configure_monitoring", { trip_id: state.tripId, categories: monitoring.categories, threshold_amount: monitoring.thresholdAmount, threshold_minutes: monitoring.thresholdMinutes, monitor_until: monitoring.monitorUntil }); } catch (error) { alertUser(`${error.message} Monitoring was not confirmed as saved.`); return; } state.monitoring = monitoring; state.activity = [{ at: new Date().toISOString(), text: "Saved change-monitoring preferences", detail: `${selected.map((key) => categoryNames[key]).join(", ")} through ${dateOnly(monitoring.monitorUntil)}; TripSync will report changes only.` }, ...(state.activity || [])].slice(0, 12); save(); render(); alertUser("Monitoring preferences saved. TripSync will report changes only."); }

  function render() {
    const data = current(); const hasPlan = Boolean(data.trip && data.draft); const mode = $("#mode-badge"); if (mode) { mode.textContent = data.dryRun ? "Dry-run preview" : config.publishableKey ? "Connected mode" : "Demo mode"; mode.className = "badge " + (data.dryRun ? "badge-preview" : config.publishableKey ? "badge-live" : "badge-demo"); }
    setText("#refresh-stat", `${Math.min(Number(data.refreshCount || 0), 10)} of 10`); setText("#budget-stat", hasPlan ? money(data.draft.total) : "$0"); setText("#memory-copy", hasPlan ? `${data.dryRun ? "Previewed" : "Loaded"} the trip ${data.trip.origin} to ${data.trip.destination} on ${dateTime(data.lastRunAt)}.` : "No previous trip is saved in this browser yet."); renderDestination(data, hasPlan); renderNavigation(data, hasPlan);
    const status = $("#plan-status"); if (status) { const label = !hasPlan ? "Waiting for trip" : data.paused ? "Paused" : data.dryRun ? "Preview only" : ({ held: "Needs review", approved: "Approved", changes_requested: "Changes requested", stopped: "Planning stopped" }[data.status] || data.status); status.textContent = label; status.className = "status-pill " + (data.paused ? "status-paused" : data.status === "approved" ? "status-approved" : data.status === "changes_requested" ? "status-changes" : data.status === "stopped" ? "status-paused" : data.dryRun ? "status-preview" : hasPlan ? "status-held" : ""); }
    $("#dashboard-section").hidden = !hasPlan; $("#results-panel").hidden = !hasPlan; $("#pause-button").disabled = !hasPlan || Boolean(data.dryRun) || data.status === "stopped"; $("#delete-button").disabled = !hasPlan || Boolean(data.dryRun); if ($("#pause-button")) $("#pause-button").textContent = data.paused ? "Resume trip" : "Pause trip"; const pauseState = $("#pause-state"); if (pauseState) { pauseState.textContent = data.paused ? "Paused" : "Active"; pauseState.className = "status-pill " + (data.paused ? "status-paused" : "status-approved"); }
    if (hasPlan) { renderOverview(data); renderCategories(data); renderOptions(data); renderShortlist(data); renderActivity(data); setText("#refresh-summary", data.paused ? "Held while paused" : `${staleCategories(data.options).length} categor${staleCategories(data.options).length === 1 ? "y is" : "ies are"} missing or due`); } else { setText("#refresh-summary", ""); renderActivity(data); renderShortlist(data); }
    renderItinerary(data, hasPlan); renderFinalPackage(data, hasPlan); $("#review-actions").hidden = !hasPlan || Boolean(data.dryRun) || data.status === "approved" || data.status === "stopped"; const reviewCopy = $(".itinerary-panel .panel-heading .section-copy"); if (reviewCopy) reviewCopy.textContent = data.dryRun ? "This is a dry-run preview. It cannot be approved or saved." : data.status === "stopped" ? "Planning stopped by the traveler. No itinerary was delivered." : hasPlan ? "Traveler approval is required before a major change, share, calendar write, booking, or payment." : "Create a draft to review its costs, evidence gaps, and tradeoffs.";
  }

  function fillSample() { const sample = { destination: "Vancouver", origin: "Seattle", startDate: "2027-06-12", endDate: "2027-06-15", travelers: "2", budget: "1800", transport: "Flight", lodging: "Central hotel", interests: "food, museums, neighborhoods", constraints: "Keep one afternoon flexible." }; const form = $("#trip-form"); Object.entries(sample).forEach(([key, value]) => { if (form.elements[key]) form.elements[key].value = value; }); alertUser("Sample trip loaded. Review the fields, then create the draft."); }
  function resetDemo() { window.localStorage.removeItem(storageKey); preview = null; Object.keys(state).forEach((key) => delete state[key]); Object.assign(state, { status: "waiting", refreshCount: 0, shortlist: [], dismissed: [], activity: [], paused: false }); render(); alertUser("Demo memory reset. No live records were changed."); }
  function deleteTrip() { if (!window.confirm("Delete this saved demo trip and its local shortlist? This cannot be undone in the browser.")) return; resetDemo(); }
  function togglePause() { if (preview) return; state.paused = !state.paused; addActivity(state.paused ? "Paused TripSync" : "Resumed TripSync", state.paused ? "Refreshes are held until the traveler resumes the trip." : "The traveler allowed refresh checks again."); save(); render(); alertUser(state.paused ? "Trip paused. No refresh will run while it is paused." : "Trip resumed. Refreshes can run when results are missing or due."); }
  function stopPlanning() { if (preview || !window.confirm("Stop planning this trip? The draft will remain saved, but TripSync will not deliver it.")) return; state.status = "stopped"; state.paused = true; addActivity("Traveler stopped planning", "The draft remains available for reference; no final itinerary was delivered."); save(); render(); alertUser("Planning stopped. No itinerary was delivered or booked."); }
  function bindFreshControls() {
    ["#trip-form", "#sample-button", "#refresh-button", "#pause-button", "#delete-button", "#reset-button", "#approve-button", "#changes-button", "#stop-button", "#deliver-button", "#monitoring-form"].forEach((selector) => { const node = $(selector); if (!node) return; const clone = node.cloneNode(true); node.replaceWith(clone); });
    $("#trip-form").addEventListener("submit", (event) => { event.preventDefault(); createPlan(formTrip()); }); $("#sample-button").addEventListener("click", fillSample); $("#refresh-button").addEventListener("click", () => refreshCategories()); $("#pause-button").addEventListener("click", togglePause); $("#delete-button").addEventListener("click", deleteTrip); $("#reset-button").addEventListener("click", resetDemo); $("#stop-button").addEventListener("click", stopPlanning); $("#deliver-button").addEventListener("click", deliverFinal); $("#monitoring-form").addEventListener("submit", saveMonitoring); $("#approve-button").addEventListener("click", () => { if (preview) return; state.status = "approved"; state.delivered = false; state.monitoring = null; addActivity("Traveler approved the draft", "TripSync did not book, pay, or share anything."); save(); render(); alertUser("Approved. TripSync saved the traveler decision; it did not book or pay."); }); $("#changes-button").addEventListener("click", () => { if (preview) return; state.status = "changes_requested"; state.delivered = false; state.monitoring = null; addActivity("Traveler requested changes", "The draft remains visible and no outside action was taken."); save(); render(); alertUser("Changes requested. The draft remains visible and no outside action was taken."); }); $("#category-filter").addEventListener("change", () => { renderOptions(current()); renderNavigation(current(), Boolean(current().trip && current().draft)); }); $("#sort-select").addEventListener("change", () => renderOptions(current()));
  }

  async function setupAuth() {
    if (!config.publishableKey || !config.supabaseUrl || !window.supabase) return; const panel = $("#auth-panel"); if (!panel) return; panel.hidden = false; supabaseClient = window.supabase.createClient(config.supabaseUrl, config.publishableKey); const currentSession = await supabaseClient.auth.getSession(); session = currentSession.data.session; setText("#auth-state", session ? "Signed in. Live records will use this traveler’s private rows." : "Sign in with the team test traveler to save live records."); $("#auth-form")?.addEventListener("submit", async (event) => { event.preventDefault(); const result = await supabaseClient.auth.signInWithPassword({ email: $("#auth-email").value, password: $("#auth-password").value }); if (result.error) { alertUser("Sign-in failed: " + result.error.message); return; } session = result.data.session; setText("#auth-state", "Signed in. Live records will use this traveler’s private rows."); alertUser("Signed in as the test traveler. Live saves are enabled."); });
  }

  bindStaticImageFallbacks(); bindGlobeWidget(); bindFreshControls(); bindDesignControls(); render(); setupAuth();
})();
