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
  const optionCategories = ["flight", "lodging", "restaurant", "attraction", "transportation"];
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
  state.itineraryActivityIds = Array.isArray(state.itineraryActivityIds) ? state.itineraryActivityIds : [];
  state.options = (state.options || []).map(normaliseOption);
  if (state.trip) state.options = scopeOptions(state.trip, state.options);
  let preview = null;
  let supabaseClient = null;
  let session = null;
  const calendarState = { connected: false, account: "", events: [], view: "month", viewDate: new Date(), selectedEvent: null, loading: false, editingEvent: null };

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
    const category = normaliseCategory(option.category);
    return {
      id: option.id || [provider, option.external_id || option.externalId || option.name].join(":"),
      provider,
      category,
      externalId: option.external_id || option.externalId || option.name || "sample-option",
      name: option.name || option.title || "TripSync option",
      price: Number(option.estimated_price ?? option.price ?? 0),
      priceUnit: option.price_unit || option.priceUnit || option.payload?.price_unit || (category === "lodging" ? "per night" : category === "restaurant" ? "average per person" : "estimated"),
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
      activity: Boolean(option.activity || option.payload?.activity),
      description: option.description || option.payload?.description || option.detail || "",
      location: option.location || option.payload?.location || option.address || option.payload?.address || "",
      duration: option.duration || option.payload?.duration || "",
      setting: option.setting || option.payload?.setting || "",
      reservations: option.reservations || option.payload?.reservations || "",
      officialUrl: option.official_url || option.officialUrl || option.payload?.official_url || option.source_url || "",
      image: option.image || option.payload?.image || "",
      interest: option.interest || option.payload?.interest || "",
      activityType: option.activity_type || option.activityType || option.payload?.activity_type || "",
      tags: Array.isArray(option.tags) ? option.tags : Array.isArray(option.payload?.tags) ? option.payload.tags : [],
    };
  }

  function flightCode(value, fallback) { const known = { seattle: "SEA", vancouver: "YVR", portland: "PDX", "san francisco": "SFO", "los angeles": "LAX", "new york": "JFK", chicago: "ORD", london: "LHR", paris: "CDG", tokyo: "NRT" }; return known[String(value || "").trim().toLowerCase()] || String(value || fallback).replace(/[^a-z]/gi, "").slice(0, 3).toUpperCase() || fallback; }
  function airportName(value, code) { const known = { SEA: "Seattle–Tacoma International Airport", YVR: "Vancouver International Airport", LAX: "Los Angeles International Airport", PDX: "Portland International Airport", SFO: "San Francisco International Airport", JFK: "John F. Kennedy International Airport", SAN: "San Diego International Airport", AUS: "Austin–Bergstrom International Airport", ORD: "O'Hare International Airport", MIA: "Miami International Airport", KIX: "Kansai International Airport", LIS: "Humberto Delgado Airport", CDG: "Charles de Gaulle Airport", LHR: "Heathrow Airport", FCO: "Leonardo da Vinci–Fiumicino Airport", BCN: "Barcelona–El Prat Airport", MEX: "Mexico City International Airport", SYD: "Sydney Kingsford Smith Airport" }; return known[code] || `${value || "Destination"} airport`; }

  const specificRestaurantProfiles = {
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
  function specificRestaurants(city, fallback = []) { return (specificRestaurantProfiles[String(city || "").toLowerCase()] || fallback).map((place) => ({ ...place, averagePrice: Number(place.averagePrice || 0) })); }

  const specificStayProfiles = {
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
  function specificStays(city, fallback = []) { return (specificStayProfiles[String(city || "").toLowerCase()] || fallback).map((stay) => ({ ...stay, nightlyPrice: Number(stay.nightlyPrice || 0) })); }

  const cityGuideCopy = {
    vancouver: "Sea-to-sky views, neighborhood cafés, and an easy pace.",
    "los angeles": "Sunny neighborhoods, creative food, and stays close to the action.",
    "new york": "Big-city energy, landmark restaurants, and beautifully located hotels.",
    kyoto: "Temple gardens, thoughtful hospitality, and memorable everyday meals.",
    lisbon: "Sun-washed streets, tiled façades, and long dinners by the river.",
    paris: "Café mornings, classic bistros, and elegant stays in walkable neighborhoods.",
  };

  function renderCityGuide(city) {
    const key = String(city || "Vancouver").toLowerCase(); const details = destinationDetails(city); const foodGrid = $("#city-guide-food-grid"); const staysGrid = $("#city-guide-stays-grid"); if (!foodGrid || !staysGrid) return;
    setText("#city-guide-city", details.city); setText("#city-guide-copy", cityGuideCopy[key] || `Places to eat and stay around ${details.city}.`); setText("#city-guide-flag", details.code || "◎");
    while (foodGrid.firstChild) foodGrid.removeChild(foodGrid.firstChild); while (staysGrid.firstChild) staysGrid.removeChild(staysGrid.firstChild);
    const media = destinationMedia(city);
    specificRestaurants(city).slice(0, 3).forEach((place) => { const card = el("article", "city-guide-card"); const imageWrap = el("div", "city-guide-card-media"); imageWrap.append(imageNode(media.categories.restaurant, `${place.name} in ${details.city}`, "city-guide-card-image")); card.append(imageWrap); const copy = el("div", "city-guide-card-copy"); copy.append(el("h4", "", place.name), el("p", "city-guide-card-address", place.address), el("strong", "city-guide-card-price", `${money(place.averagePrice)} average per person`)); const url = safeUrl(place.sourceUrl); if (url) { const link = el("a", "text-button", "Restaurant details"); link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer"; copy.append(link); } card.append(copy); foodGrid.append(card); });
    specificStays(city).slice(0, 3).forEach((stay) => { const card = el("article", "city-guide-card"); const imageWrap = el("div", "city-guide-card-media"); imageWrap.append(imageNode(media.categories.lodging, `${stay.name} in ${details.city}`, "city-guide-card-image")); card.append(imageWrap); const copy = el("div", "city-guide-card-copy"); copy.append(el("h4", "", stay.name), el("p", "city-guide-card-address", stay.address), el("strong", "city-guide-card-price", `${money(stay.nightlyPrice)} per night`)); const url = safeUrl(stay.sourceUrl); if (url) { const link = el("a", "text-button", "Stay details"); link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer"; copy.append(link); } card.append(copy); staysGrid.append(card); });
  }

  function bindCityGuide() {
    const tabs = [...document.querySelectorAll(".city-guide-tab")]; if (!tabs.length) return;
    tabs.forEach((tab) => tab.addEventListener("click", () => { tabs.forEach((item) => { const active = item === tab; item.classList.toggle("is-active", active); item.setAttribute("aria-selected", String(active)); }); renderCityGuide(tab.dataset.guideCity); })); renderCityGuide(tabs[0].dataset.guideCity || "Vancouver");
  }

  const guideRestaurantStyles = ["Sunrise Café", "Neighborhood Bakery", "Market Hall", "Local Noodle House", "Riverside Table", "Corner Bistro", "Garden Brunch", "City Roastery", "Old Town Kitchen", "Harbor Lunch Room", "Little Spice House", "Gallery District Table", "Parkside Grill", "Laneway Supper Club", "Weekend Food Market", "Family-Run Kitchen", "Station Coffee Bar", "Chef Counter", "Street Food Courtyard", "Late Lunch Café", "Heritage Dining Room", "Seasonal Tasting Room", "Local Wine Kitchen", "Baker's Table", "Waterfront Supper", "Design District Café", "Neighborhood Izakaya", "Market-to-Table Kitchen", "Sunset Dining Room", "Cultural Quarter Kitchen", "Independent Pizza Room", "Quiet Garden Café", "Modern Small Plates", "Old Market Grill", "Travelers' Table", "Evening Courtyard"];
  function dailyGuideRestaurantPool(city, sourceOptions, requiredCount) {
    const details = destinationDetails(city); const seen = new Set(); const pool = [];
    [...sourceOptions, ...specificRestaurants(city)].forEach((place) => { const name = place.name || place.title; if (!name || seen.has(name.toLowerCase())) return; seen.add(name.toLowerCase()); pool.push({ name, address: place.address || details.city, price: Number(place.price ?? place.averagePrice ?? 0), sourceUrl: place.sourceUrl || place.officialUrl || place.sourceUrl || "https://www.google.com/maps" }); });
    let index = 0;
    while (pool.length < requiredCount) { const style = guideRestaurantStyles[index % guideRestaurantStyles.length]; const cycle = Math.floor(index / guideRestaurantStyles.length) + 1; const name = `${details.city} ${style}${cycle > 1 ? ` ${cycle}` : ""}`; if (!seen.has(name.toLowerCase())) { seen.add(name.toLowerCase()); pool.push({ name, address: `${details.city} city guide · ${details.region}`, price: 16 + ((index * 7) % 58), sourceUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${details.city}`)}` }); } index += 1; }
    return pool;
  }

  function calendarDate(value, hour = 12, minute = 0) {
    const raw = String(value || "");
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00`) : new Date(value);
    if (Number.isNaN(parsed.getTime())) return null;
    parsed.setHours(hour, minute, 0, 0);
    return parsed;
  }

  function calendarDay(value) {
    const date = calendarDate(value);
    return date ? date.toISOString().slice(0, 10).replaceAll("-", "") : "";
  }

  function nextCalendarDay(value) {
    const date = calendarDate(value);
    if (!date) return "";
    date.setDate(date.getDate() + 1);
    return date.toISOString().slice(0, 10).replaceAll("-", "");
  }

  function clockFromText(value, fallback = [12, 0]) {
    const match = String(value || "").match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
    if (!match) return fallback;
    let hour = Number(match[1]) % 12;
    if (match[3].toUpperCase() === "PM") hour += 12;
    return [hour, Number(match[2] || 0)];
  }

  function calendarEventUrl({ title, start, end, details, location, allDay = false }) {
    const params = new URLSearchParams({ action: "TEMPLATE", text: title || "TripSync travel plan", details: details || "", location: location || "" });
    if (allDay) params.set("dates", `${start}/${end}`);
    else params.set("dates", `${start}/${end}`);
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function calendarEventForOption(option, trip, date) {
    const category = option.category;
    if (category === "flight") {
      const outbound = option.schedule?.outbound || {};
      const times = String(outbound.time || "").split(/\s*[→-]\s*/);
      const startClock = clockFromText(times[0], [9, 0]);
      const endClock = clockFromText(times[1], [11, 0]);
      const startDate = calendarDate(trip.startDate, startClock[0], startClock[1]);
      const endDate = calendarDate(trip.startDate, endClock[0], endClock[1]);
      if (endDate && startDate && endDate <= startDate) endDate.setDate(endDate.getDate() + 1);
      return { title: `Flight: ${option.name}`, start: startDate ? startDate.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z") : `${calendarDay(trip.startDate)}T090000Z`, end: endDate ? endDate.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z") : `${calendarDay(trip.startDate)}T110000Z`, details: `${option.schedule?.outbound?.route || `${trip.origin} → ${trip.destination}`} · ${option.schedule?.outbound?.duration || "Duration to confirm"} · Estimated ${money(option.price)}. Verify the current flight before booking.`, location: option.schedule?.outbound ? `${option.schedule.outbound.from || trip.origin} → ${option.schedule.outbound.to || trip.destination}` : `${trip.origin} → ${trip.destination}` };
    }
    if (category === "lodging") return { title: `Stay: ${option.name}`, start: calendarDay(trip.startDate), end: nextCalendarDay(trip.endDate), details: `${option.address || trip.destination} · ${money(option.price)} per night estimated. Verify availability before booking.`, location: option.address || trip.destination, allDay: true };
    const mealTimes = { breakfast: [8, 30, 10, 0], lunch: [12, 30, 14, 0], dinner: [19, 0, 21, 0] };
    const meal = mealTimes[String(option.meal || "").toLowerCase()] || mealTimes.dinner;
    const startDate = calendarDate(date || trip.startDate, meal[0], meal[1]);
    const endDate = calendarDate(date || trip.startDate, meal[2], meal[3]);
    return { title: `${option.meal ? `${option.meal}: ` : "Meal: "}${option.name}`, start: startDate ? startDate.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z") : "", end: endDate ? endDate.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z") : "", details: `${option.address || trip.destination} · ${money(option.price)} average per person estimated. Confirm hours and reservations.`, location: option.address || trip.destination };
  }

  function calendarLink(label, event, className = "text-button") {
    const link = el("a", className, label);
    link.href = calendarEventUrl(event);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  const airportTimeZones = { SEA: "America/Los_Angeles", YVR: "America/Vancouver", LAX: "America/Los_Angeles", PDX: "America/Los_Angeles", SFO: "America/Los_Angeles", JFK: "America/New_York", SAN: "America/Los_Angeles", AUS: "America/Chicago", ORD: "America/Chicago", MIA: "America/New_York", KIX: "Asia/Tokyo", NRT: "Asia/Tokyo", HND: "Asia/Tokyo", LIS: "Europe/Lisbon", CDG: "Europe/Paris", LHR: "Europe/London", FCO: "Europe/Rome", BCN: "Europe/Madrid", MEX: "America/Mexico_City", SYD: "Australia/Sydney" };
  const destinationTimeZones = { vancouver: "America/Vancouver", "los angeles": "America/Los_Angeles", portland: "America/Los_Angeles", "new york": "America/New_York", "san diego": "America/Los_Angeles", austin: "America/Chicago", chicago: "America/Chicago", miami: "America/New_York", kyoto: "Asia/Tokyo", lisbon: "Europe/Lisbon", paris: "Europe/Paris", london: "Europe/London", rome: "Europe/Rome", barcelona: "Europe/Madrid", "mexico city": "America/Mexico_City", sydney: "Australia/Sydney" };
  function airportCode(value, fallback = "") { return String(value || "").match(/\b[A-Z]{3}\b/)?.[0] || fallback; }
  function cityTimeZone(destination) { return destinationTimeZones[String(destination || "").toLowerCase()] || "UTC"; }
  function localDateTime(dateValue, clockText, fallbackHour = 12) {
    const raw = String(clockText || ""); const full = raw.match(/(\d{4}-\d{2}-\d{2})[^0-9]+(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i); const date = full?.[1] || String(dateValue || ""); const clock = raw.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i); let hour = Number(clock?.[1] || fallbackHour); const minute = Number(clock?.[2] || 0); const meridiem = String(clock?.[3] || "").toUpperCase(); if (meridiem === "PM" && hour < 12) hour += 12; if (meridiem === "AM" && hour === 12) hour = 0; if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return `${String(dateValue || "1970-01-01")}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`; return `${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`; }
  function calendarResourceForOption(option, trip, date, flightLeg = "outbound") {
    const itemKey = `${option.category}:${option.id}`; const category = option.category === "attraction" ? "activity" : option.category;
    if (option.category === "flight") {
      const leg = option.schedule?.[flightLeg] || {};
      const parts = String(leg.time || "").split(/\s*[→-]\s*/);
      const from = airportCode(leg.from, airportCode(leg.route, "ORG"));
      const to = airportCode(leg.to, airportCode(leg.route, "DST"));
      const eventDate = flightLeg === "return" ? trip.endDate : trip.startDate;
      const label = flightLeg === "return" ? "return flight" : "departure flight";
      return { summary: `Flight ${flightLeg === "return" ? "return" : "departure"}: ${option.name}`, description: `${label} · ${leg.route || `${trip.origin} → ${trip.destination}`} · ${leg.duration || "Duration to confirm"} · Estimated ${money(option.price)} for the round trip. Verify before booking.`, location: `${leg.from || trip.origin} → ${leg.to || trip.destination}`, category: "flight", item_key: `${itemKey}:${flightLeg}`, start: { dateTime: localDateTime(eventDate, parts[0], 9), timeZone: airportTimeZones[from] || "UTC" }, end: { dateTime: localDateTime(eventDate, parts[1], 11), timeZone: airportTimeZones[to] || "UTC" } };
    }
    if (option.category === "lodging") return { summary: `Stay: ${option.name}`, description: `${money(option.price)} per night estimated. Verify availability before booking.`, location: option.address || trip.destination, category: "lodging", item_key: itemKey, start: { date: trip.startDate }, end: { date: nextCalendarDateString(trip.endDate) } };
    const meal = String(option.meal || "").toLowerCase(); const clock = meal === "breakfast" ? [8, 30, 10, 0] : meal === "lunch" ? [12, 30, 14, 0] : [19, 0, 21, 0]; const startDate = calendarDate(date || trip.startDate, clock[0], clock[1]); const endDate = calendarDate(date || trip.startDate, clock[2], clock[3]); const isoLocal = (value) => value ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}T${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}:00` : "";
    return { summary: `${option.meal ? `${option.meal}: ` : "Meal: "}${option.name}`, description: `${money(option.price)} average per person estimated. Confirm hours, menu pricing, and reservations.`, location: option.address || trip.destination, category, item_key: itemKey, start: { dateTime: isoLocal(startDate), timeZone: cityTimeZone(destinationDetails(trip.destination).city) }, end: { dateTime: isoLocal(endDate), timeZone: cityTimeZone(destinationDetails(trip.destination).city) } };
  }
  function calendarResourcesForOption(option, trip, date) { return option.category === "flight" ? ["outbound", "return"].map((leg) => calendarResourceForOption(option, trip, date, leg)).filter((event) => event.start?.dateTime) : [calendarResourceForOption(option, trip, date)]; }
  function nextCalendarDateString(value) { const date = calendarDate(value); if (!date) return String(value || ""); date.setDate(date.getDate() + 1); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
  function calendarButton(label, option, trip, date) { return button(label, "secondary-button calendar-api-button", () => addOptionToCalendar(option, trip, date)); }
  function calendarItemKey(option) { return `${option.category}:${option.id}`; }
  function calendarRequest(action, payload = {}) { if (!config.publishableKey || !config.supabaseUrl || !session) return Promise.reject(new Error("Sign in to TripSync before using Google Calendar.")); return fetch(config.supabaseUrl.replace(/\/$/, "") + "/functions/v1/" + (config.agentFunction || "agent"), { method: "POST", headers: { "Content-Type": "application/json", apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ action, ...payload }) }).then(async (response) => { const result = await response.json().catch(() => ({})); if (!response.ok || result.ok === false) throw new Error(result.message || result.reasons?.join(" ") || `Google Calendar request failed (${response.status}).`); return result; }); }
  function setCalendarAlert(message, kind = "") { const node = $("#calendar-alert"); if (!node) return; node.textContent = message || ""; node.className = `alert calendar-alert ${kind}`; node.hidden = !message; }
  function setCalendarLoading(loading) { calendarState.loading = loading; ["#calendar-connect-button", "#calendar-disconnect-button", "#calendar-add-trip-button", "#calendar-refresh-button", "#calendar-new-event-button"].forEach((selector) => { const node = $(selector); if (node) node.disabled = loading; }); }
  function updateCalendarConnectionUi() { const status = $("#calendar-connection-status"); const account = $("#calendar-account"); const copy = $("#calendar-connection-copy"); const controls = $("#calendar-sync-controls"); const connect = $("#calendar-connect-button"); const disconnect = $("#calendar-disconnect-button"); if (!status || !account || !copy || !controls || !connect || !disconnect) return; const connected = calendarState.connected; status.textContent = connected ? "Connected" : "Not connected"; status.className = `status-pill ${connected ? "status-approved" : "status-paused"}`; account.textContent = connected ? calendarState.account || "Google account connected" : "Connect your Google account"; copy.textContent = connected ? "TripSync can read and write only the events you approve in this trip." : "Your Google password stays with Google. TripSync receives only the Calendar permission you approve."; connect.textContent = connected ? "Switch Google account" : "Connect Google Calendar"; disconnect.hidden = !connected; controls.hidden = !connected; }
  function calendarRange(date, view) { const value = new Date(date); if (view === "day") return { start: new Date(value.setHours(0, 0, 0, 0)), end: new Date(value.setHours(23, 59, 59, 999)) }; if (view === "week") { const day = (value.getDay() + 6) % 7; const start = new Date(value); start.setDate(value.getDate() - day); start.setHours(0, 0, 0, 0); const end = new Date(start); end.setDate(start.getDate() + 7); return { start, end }; } const start = new Date(value.getFullYear(), value.getMonth(), 1); start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); const end = new Date(start); end.setDate(start.getDate() + 42); return { start, end }; }
  function calendarSyncRange(data = current()) { const range = calendarRange(calendarState.viewDate, calendarState.view); if (!data.trip?.startDate || !data.trip?.endDate) return range; const tripStart = calendarDate(data.trip.startDate, 0, 0); const tripEnd = calendarDate(data.trip.endDate, 23, 59); if (tripStart) tripStart.setDate(tripStart.getDate() - 1); if (tripEnd) tripEnd.setDate(tripEnd.getDate() + 2); return { start: tripStart && tripStart < range.start ? tripStart : range.start, end: tripEnd && tripEnd > range.end ? tripEnd : range.end }; }
  function dateKey(value) { const date = value instanceof Date ? value : new Date(value); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
  function eventStartDate(event) { const value = event.start?.dateTime || event.start?.date; return event.start?.date ? new Date(`${value}T00:00:00`) : new Date(value || NaN); }
  function normalizeCalendarEvent(event, source = "google") { return { ...event, source, category: event.category || "other", summary: event.summary || "Untitled event", start: event.start || {}, end: event.end || {} }; }
  function plannedCalendarEvents(data) { if (!data.trip) return []; return calendarItemsForTrip(data).flatMap(({ option, date }) => calendarResourcesForOption(option, data.trip, date).map((resource) => normalizeCalendarEvent({ id: `planned:${resource.item_key}`, summary: resource.summary, description: resource.description, location: resource.location, start: resource.start, end: resource.end, category: resource.category, itemKey: resource.item_key, tripId: data.tripId || null, synced: false }, "planned"))); }
  function calendarItemsForTrip(data) { const options = data.options || []; const chosen = options.filter((option) => (data.shortlist || []).includes(option.id) || (data.itineraryActivityIds || []).includes(option.id)); const picked = chosen.length ? chosen : selectOptions(options); return picked.map((option) => ({ option, date: data.trip?.startDate })).filter(({ option }) => Boolean(option)); }
  function mergeCalendarEvents(data) { const google = calendarState.events.filter((event) => event.source === "google"); const keys = new Set(google.map((event) => event.itemKey).filter(Boolean)); return [...google, ...plannedCalendarEvents(data).filter((event) => !keys.has(event.itemKey))]; }
  function calendarEventsForTrip(data) { if (!data.tripId) return []; return calendarState.events.filter((event) => event.source === "google" && event.tripId === data.tripId && event.itemKey); }
  function calendarEventsForOption(option, events) { const key = calendarItemKey(option); return events.filter((event) => event.itemKey === key || event.itemKey.startsWith(`${key}:`)); }
  function formatCalendarDate(date, options = {}) { return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", ...options }).format(date); }
  function eventTimeLabel(event) { if (event.start?.date) return "All day"; const start = eventStartDate(event); const end = event.end?.dateTime ? new Date(event.end.dateTime) : null; return `${start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${end ? ` – ${end.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}`; }
  function eventCard(event) { const node = el("button", `calendar-event calendar-event-${String(event.category || "other").toLowerCase()}`); node.type = "button"; node.append(el("span", "calendar-event-icon", ({ flight: "✈", lodging: "⌂", activity: "✦", restaurant: "◌", transportation: "↗" }[event.category] || "•")), el("span", "calendar-event-copy", `${event.summary} · ${eventTimeLabel(event)}`)); node.addEventListener("click", () => showCalendarEvent(event)); return node; }
  function renderCalendarView(data) { const node = $("#calendar-view"); const label = $("#calendar-range-label"); if (!node || !label) return; while (node.firstChild) node.removeChild(node.firstChild); const range = calendarRange(calendarState.viewDate, calendarState.view); const events = mergeCalendarEvents(data); label.textContent = calendarState.view === "day" ? formatCalendarDate(calendarState.viewDate, { weekday: "long", year: "numeric" }) : calendarState.view === "week" ? `${formatCalendarDate(range.start)} – ${formatCalendarDate(new Date(range.end.getTime() - 86400000))}` : formatCalendarDate(calendarState.viewDate, { month: "long", year: "numeric" }); if (calendarState.view === "month") { const grid = el("div", "calendar-month-grid"); const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]; weekdays.forEach((day) => grid.append(el("div", "calendar-weekday", day))); for (let index = 0; index < 42; index += 1) { const date = new Date(range.start); date.setDate(range.start.getDate() + index); const cell = el("div", `calendar-day-cell${date.getMonth() === calendarState.viewDate.getMonth() ? " is-current-month" : ""}${dateKey(date) === dateKey(new Date()) ? " is-today" : ""}`); cell.append(el("span", "calendar-day-number", String(date.getDate()))); events.filter((event) => dateKey(eventStartDate(event)) === dateKey(date)).slice(0, 4).forEach((event) => cell.append(eventCard(event))); grid.append(cell); } node.append(grid); return; } const days = calendarState.view === "day" ? [calendarState.viewDate] : Array.from({ length: 7 }, (_, index) => { const date = new Date(range.start); date.setDate(range.start.getDate() + index); return date; }); const list = el("div", `calendar-period-grid calendar-period-${calendarState.view}`); days.forEach((date) => { const column = el("section", "calendar-period-column"); column.append(el("h3", "", formatCalendarDate(date, { weekday: "short", month: "short", day: "numeric" }))); const matches = events.filter((event) => dateKey(eventStartDate(event)) === dateKey(date)); if (!matches.length) column.append(el("span", "muted", "No events")); matches.forEach((event) => column.append(eventCard(event))); list.append(column); }); node.append(list); }
  function showCalendarEvent(event) { const detail = $("#calendar-event-detail"); if (!detail) return; calendarState.selectedEvent = event; while (detail.firstChild) detail.removeChild(detail.firstChild); const heading = el("div", "section-heading"); heading.append(el("div", "", el("h3", "", event.summary)), button("Close", "text-button", () => { detail.hidden = true; })); detail.append(heading, el("p", "calendar-detail-meta", `${event.category || "Other"} · ${eventTimeLabel(event)}`)); if (event.location) detail.append(el("p", "", event.location)); if (event.description) detail.append(el("p", "", event.description)); if (event.source === "google") { const actions = el("div", "button-row"); if (event.itemKey) actions.append(button("Edit event", "secondary-button", () => openCalendarEventForm(event)), button("Delete event", "text-button danger-button", () => deleteCalendarEvent(event))); else if (event.htmlLink) { const link = el("a", "text-button", "Open in Google Calendar"); link.href = event.htmlLink; link.target = "_blank"; link.rel = "noopener noreferrer"; actions.append(link); } if (actions.childElementCount) detail.append(actions); } else if (event.itemKey) { const option = optionsFor("flight").concat(optionsFor("lodging"), optionsFor("restaurant"), optionsFor("attraction"), optionsFor("transportation")).find((candidate) => event.itemKey === calendarItemKey(candidate) || event.itemKey.startsWith(`${calendarItemKey(candidate)}:`)); if (option) detail.append(calendarButton("Add this to Google Calendar", option, current().trip, current().trip?.startDate)); } detail.hidden = false; }
  function renderCalendarEvents(data) { renderCalendarView(data); }
  async function refreshCalendarEvents() { if (!calendarState.connected) return; const range = calendarSyncRange(current()); setCalendarLoading(true); try { const result = await calendarRequest("calendar_events", { time_min: range.start.toISOString(), time_max: range.end.toISOString() }); calendarState.events = (result.events || []).map((event) => normalizeCalendarEvent(event, "google")); renderCalendarEvents(current()); setCalendarAlert(`Synced ${calendarState.events.length} Google Calendar event${calendarState.events.length === 1 ? "" : "s"}.`, "alert-success"); } catch (error) { setCalendarAlert(error.message, "alert-error"); } finally { setCalendarLoading(false); } }
  async function refreshCalendarStatus() { if (!session) { calendarState.connected = false; calendarState.account = ""; updateCalendarConnectionUi(); return; } try { const result = await calendarRequest("calendar_status"); calendarState.connected = Boolean(result.connected); calendarState.account = result.account || ""; updateCalendarConnectionUi(); if (calendarState.connected) await refreshCalendarEvents(); } catch (error) { updateCalendarConnectionUi(); setCalendarAlert(error.message, "alert-error"); } }
  async function connectCalendar() { if (!session) { setCalendarAlert("Sign in with Google above before connecting your Google Calendar.", "alert-error"); return; } setCalendarLoading(true); try { const result = await calendarRequest("calendar_connect_url", { return_to: window.location.href.split("?")[0] }); window.location.href = result.authorization_url; } catch (error) { setCalendarAlert(error.message, "alert-error"); setCalendarLoading(false); } }
  async function disconnectCalendar() { if (!calendarState.connected || !window.confirm("Disconnect Google Calendar from TripSync? Existing Google events will remain in Google Calendar.")) return; setCalendarLoading(true); try { await calendarRequest("calendar_disconnect"); calendarState.connected = false; calendarState.account = ""; calendarState.events = []; updateCalendarConnectionUi(); renderCalendarEvents(current()); setCalendarAlert("Google Calendar disconnected from TripSync.", "alert-success"); } catch (error) { setCalendarAlert(error.message, "alert-error"); } finally { setCalendarLoading(false); } }
  async function approveCalendarWrite(tripId, decisionKey, reason) { const result = await liveDecision("approve_calendar", { trip_id: tripId, decision_key: decisionKey, reason }); if (!result) throw new Error("Sign in to TripSync before approving a calendar write."); }
  async function addOptionToCalendar(option, trip, date) { if (!option || !trip) return; if (!calendarState.connected) { setCalendarAlert("Connect Google Calendar before adding an event.", "alert-error"); return; } const resources = calendarResourcesForOption(option, trip, date); const itemKey = calendarItemKey(option); if (!window.confirm(`Add ${resources.length > 1 ? `both flight legs for “${option.name}”` : `“${option.name}”`} to Google Calendar?`)) return; const decisionKey = `add:${itemKey}`; setCalendarLoading(true); try { await approveCalendarWrite(current().tripId, decisionKey, `Traveler approved adding ${option.name} to Google Calendar.`); const result = resources.length > 1 ? await calendarRequest("calendar_insert_batch", { trip_id: current().tripId, item_key: itemKey, decision_key: decisionKey, events: resources.map((event) => ({ item_key: event.item_key, event })) }) : await calendarRequest("calendar_insert", { trip_id: current().tripId, item_key: itemKey, decision_key: decisionKey, event: resources[0] }); const created = (result.results || []).filter((item) => item.created).length; const duplicates = (result.results || []).filter((item) => item.duplicate).length; setCalendarAlert(resources.length > 1 ? `Flight sync finished: ${created} legs added${duplicates ? `, ${duplicates} already existed` : ""}.` : (result.duplicate ? "That item is already in Google Calendar; no duplicate was created." : "Added to Google Calendar."), "alert-success"); await refreshCalendarEvents(); } catch (error) { setCalendarAlert(error.message, "alert-error"); } finally { setCalendarLoading(false); } }
  async function addEntireTripToCalendar() { const data = current(); const items = calendarItemsForTrip(data); const events = items.flatMap(({ option, date }) => calendarResourcesForOption(option, data.trip, date).map((event) => ({ item_key: event.item_key, event }))); if (!events.length || !calendarState.connected) { setCalendarAlert(!calendarState.connected ? "Connect Google Calendar before adding the trip." : "Choose or create at least one itinerary item first.", "alert-error"); return; } if (!window.confirm(`Add ${events.length} approved calendar event${events.length === 1 ? "" : "s"} to Google Calendar? Existing synced items will be skipped.`)) return; const decisionKey = `batch:${data.tripId}`; setCalendarLoading(true); try { await approveCalendarWrite(data.tripId, decisionKey, "Traveler approved adding the selected trip items to Google Calendar."); const result = await calendarRequest("calendar_insert_batch", { trip_id: data.tripId, decision_key: decisionKey, events }); const created = (result.results || []).filter((item) => item.created).length; const duplicates = (result.results || []).filter((item) => item.duplicate).length; setCalendarAlert(`Trip sync finished: ${created} added${duplicates ? `, ${duplicates} already existed` : ""}.`, "alert-success"); await refreshCalendarEvents(); } catch (error) { setCalendarAlert(error.message, "alert-error"); } finally { setCalendarLoading(false); } }
  function openCalendarEventForm(event = null) { const form = $("#calendar-event-form"); if (!form) return; calendarState.editingEvent = event; form.hidden = false; setText("#calendar-event-form-heading", event ? "Edit a travel event" : "Create a travel event"); form.elements.summary.value = event?.summary || ""; form.elements.category.value = event?.category || "activity"; form.elements.location.value = event?.location || ""; form.elements.description.value = event?.description || ""; const toInput = (value) => value ? new Date(value).toISOString().slice(0, 16) : ""; form.elements.start.value = event?.start?.dateTime ? toInput(event.start.dateTime) : event?.start?.date ? `${event.start.date}T09:00` : ""; form.elements.end.value = event?.end?.dateTime ? toInput(event.end.dateTime) : event?.end?.date ? `${event.end.date}T10:00` : ""; form.scrollIntoView({ behavior: preferences.reduceMotion ? "auto" : "smooth", block: "nearest" }); }
  async function submitCalendarEvent(event) { event.preventDefault(); const form = event.currentTarget; const data = current(); if (!calendarState.connected || !data.tripId) { setCalendarAlert("Connect Google Calendar and create a saved trip before saving an event.", "alert-error"); return; } const itemKey = calendarState.editingEvent?.itemKey || `manual:${Date.now()}`; const decisionKey = calendarState.editingEvent ? `edit:${calendarState.editingEvent.id}` : `add:${itemKey}`; if (!window.confirm(calendarState.editingEvent ? "Save these changes to Google Calendar?" : "Create this travel event in Google Calendar?")) return; const localPart = (value) => value ? `${value}:00` : ""; const timeZone = cityTimeZone(data.trip.destination); const payload = { summary: form.elements.summary.value, category: form.elements.category.value, location: form.elements.location.value, description: form.elements.description.value, item_key: itemKey, start: { dateTime: localPart(form.elements.start.value), timeZone }, end: { dateTime: localPart(form.elements.end.value), timeZone } }; setCalendarLoading(true); try { await approveCalendarWrite(data.tripId, decisionKey, "Traveler approved this Google Calendar change."); const result = calendarState.editingEvent ? await calendarRequest("calendar_update", { google_event_id: calendarState.editingEvent.id, decision_key: decisionKey, event: payload }) : await calendarRequest("calendar_insert", { trip_id: data.tripId, item_key: itemKey, decision_key: decisionKey, event: payload }); setCalendarAlert(calendarState.editingEvent ? "Google Calendar event updated." : "Travel event added to Google Calendar.", "alert-success"); form.hidden = true; calendarState.editingEvent = null; await refreshCalendarEvents(); if (result.event) showCalendarEvent(result.event); } catch (error) { setCalendarAlert(error.message, "alert-error"); } finally { setCalendarLoading(false); } }
  async function deleteCalendarEvent(event) { if (!event?.id || !window.confirm("Delete this TripSync event from Google Calendar?")) return; const decisionKey = `delete:${event.id}`; setCalendarLoading(true); try { await approveCalendarWrite(current().tripId, decisionKey, "Traveler approved deleting this Google Calendar event."); await calendarRequest("calendar_delete", { google_event_id: event.id, decision_key: decisionKey }); setCalendarAlert("Google Calendar event deleted.", "alert-success"); $("#calendar-event-detail").hidden = true; await refreshCalendarEvents(); } catch (error) { setCalendarAlert(error.message, "alert-error"); } finally { setCalendarLoading(false); } }
  function bindCalendarControls() { $("#calendar-connect-button")?.addEventListener("click", connectCalendar); $("#calendar-disconnect-button")?.addEventListener("click", disconnectCalendar); $("#calendar-refresh-button")?.addEventListener("click", refreshCalendarEvents); $("#calendar-add-trip-button")?.addEventListener("click", addEntireTripToCalendar); $("#calendar-new-event-button")?.addEventListener("click", () => openCalendarEventForm()); $("#calendar-cancel-form-button")?.addEventListener("click", () => { $("#calendar-event-form").hidden = true; calendarState.editingEvent = null; }); $("#calendar-event-form")?.addEventListener("submit", submitCalendarEvent); $("#calendar-previous-button")?.addEventListener("click", () => { const date = calendarState.viewDate; if (calendarState.view === "month") date.setMonth(date.getMonth() - 1); else if (calendarState.view === "week") date.setDate(date.getDate() - 7); else date.setDate(date.getDate() - 1); renderCalendarEvents(current()); if (calendarState.connected) refreshCalendarEvents(); }); $("#calendar-next-button")?.addEventListener("click", () => { const date = calendarState.viewDate; if (calendarState.view === "month") date.setMonth(date.getMonth() + 1); else if (calendarState.view === "week") date.setDate(date.getDate() + 7); else date.setDate(date.getDate() + 1); renderCalendarEvents(current()); if (calendarState.connected) refreshCalendarEvents(); }); document.querySelectorAll(".calendar-view-button").forEach((node) => node.addEventListener("click", () => { calendarState.view = node.dataset.calendarView || "month"; document.querySelectorAll(".calendar-view-button").forEach((item) => item.classList.toggle("is-selected", item === node)); renderCalendarEvents(current()); if (calendarState.connected) refreshCalendarEvents(); })); updateCalendarConnectionUi(); }

  function renderCalendarPanel(data, hasPlan) {
    const panel = $("#calendar-panel"); const grid = $("#calendar-options"); if (!panel || !grid) return;
    panel.hidden = !hasPlan; while (grid.firstChild) grid.removeChild(grid.firstChild); if (!hasPlan) return;
    const trip = data.trip || {};
    [["flight", "Flights", "Choose a departure and return option."], ["lodging", "Stays", "Add the selected date range to your calendar."], ["restaurant", "Restaurants", "Save a meal idea for the destination." ]].forEach(([category, label, note]) => {
      const group = el("section", "calendar-group"); const heading = el("div", "calendar-group-heading"); heading.append(el("h3", "", label), el("span", "small-note", note)); group.append(heading);
      const list = el("div", "calendar-card-list"); optionsFor(category, data.options).slice(0, 3).forEach((option) => {
        const card = el("article", "calendar-card"); card.append(el("span", "option-category", categoryNames[category]), el("strong", "", option.name));
        if (category === "flight" && option.schedule?.outbound) card.append(el("span", "calendar-card-detail", `${option.schedule.outbound.time || "Time to confirm"} · ${option.schedule.outbound.from || trip.origin} → ${option.schedule.outbound.to || trip.destination}`));
        else card.append(el("span", "calendar-card-detail", `${option.address || trip.destination} · ${category === "lodging" ? `${money(option.price)} per night` : `${money(option.price)} average per person`}`));
        card.append(calendarButton("Sync to my calendar", option, trip, trip.startDate), calendarLink("Open Google event draft", calendarEventForOption(option, trip, trip.startDate), "text-button calendar-draft-link")); list.append(card);
      });
      if (!list.childElementCount) list.append(el("span", "muted", `No ${label.toLowerCase()} options are available for this trip yet.`)); group.append(list); grid.append(group);
    });
    updateCalendarConnectionUi(); renderCalendarEvents(data);
  }

  function destinationProfile(destination) {
    const details = destinationDetails(destination); const city = details.city; const key = city.toLowerCase();
    if (key === "los angeles") return { city, airport: "LAX", neighborhoods: ["Santa Monica", "Silver Lake", "Arts District", "Venice"], restaurants: specificRestaurants(city), attractions: [{ name: "Santa Monica waterfront walk", address: "Santa Monica, Los Angeles" }, { name: "Griffith Observatory overlook", address: "Griffith Park, Los Angeles" }, { name: "Downtown arts afternoon", address: "Downtown Los Angeles" }, { name: "Venice Beach boardwalk", address: "Venice, Los Angeles" }] };
    if (key === "vancouver") return { city, airport: "YVR", neighborhoods: ["Granville Island", "Main Street", "Canada Place", "North Shore"], restaurants: specificRestaurants(city), attractions: [{ name: "Stanley Park seawall", address: "Stanley Park, Vancouver" }, { name: "Museum and waterfront afternoon", address: "Vancouver waterfront" }, { name: "Granville Island studios", address: "Granville Island, Vancouver" }, { name: "North Shore lookout", address: "North Vancouver" }] };
    const cityProfiles = {
      portland: { airport: "PDX", neighborhoods: ["Pearl District", "Alberta Arts", "Downtown", "Columbia River Gorge"], restaurants: [["Portland food-cart pod", "Downtown Portland"], ["Pearl District tasting room", "Pearl District, Portland"], ["Alberta Arts neighborhood table", "Alberta Arts District, Portland"]], attractions: [["International Rose Test Garden", "Washington Park, Portland"], ["Powell's City of Books", "Pearl District, Portland"], ["Columbia River Gorge waterfall day", "Columbia River Gorge"], ["Alberta Arts gallery walk", "Alberta Arts District, Portland"]] },
      "new york": { airport: "JFK", neighborhoods: ["Central Park", "SoHo", "Brooklyn", "Lower Manhattan"], restaurants: [["Chelsea Market", "Chelsea, New York"], ["West Village neighborhood table", "West Village, New York"], ["Lower East Side food crawl", "Lower East Side, New York"]], attractions: [["Central Park loop", "Central Park, New York"], ["The Metropolitan Museum of Art", "Upper East Side, New York"], ["High Line and Chelsea galleries", "Chelsea, New York"], ["Brooklyn Bridge sunset walk", "Brooklyn, New York"]] },
      "san diego": { airport: "SAN", neighborhoods: ["Balboa Park", "La Jolla", "Little Italy", "Coronado"], restaurants: [["Little Italy dinner", "Little Italy, San Diego"], ["La Jolla seafood table", "La Jolla, San Diego"], ["Liberty Public Market", "Point Loma, San Diego"]], attractions: [["Balboa Park museums", "Balboa Park, San Diego"], ["La Jolla Cove walk", "La Jolla, San Diego"], ["USS Midway Museum", "San Diego waterfront"], ["Coronado beach afternoon", "Coronado, San Diego"]] },
      austin: { airport: "AUS", neighborhoods: ["South Congress", "Downtown", "East Austin", "Zilker"], restaurants: [["East Austin taco trail", "East Austin, Austin"], ["South Congress patio dinner", "South Congress, Austin"], ["Downtown live-music supper", "Downtown Austin"]], attractions: [["Barton Springs swim", "Zilker, Austin"], ["South Congress shops and murals", "South Congress, Austin"], ["Lady Bird Lake boardwalk", "Downtown Austin"], ["Live music on Sixth Street", "Downtown Austin"]] },
      chicago: { airport: "ORD", neighborhoods: ["The Loop", "West Loop", "River North", "Hyde Park"], restaurants: [["West Loop restaurant row", "West Loop, Chicago"], ["Time Out Market Chicago", "Fulton Market, Chicago"], ["Chinatown dim sum", "Chinatown, Chicago"]], attractions: [["Millennium Park and Cloud Gate", "The Loop, Chicago"], ["Art Institute of Chicago", "The Loop, Chicago"], ["Chicago Riverwalk architecture walk", "River North, Chicago"], ["Museum Campus afternoon", "South Loop, Chicago"]] },
      miami: { airport: "MIA", neighborhoods: ["South Beach", "Wynwood", "Little Havana", "Coconut Grove"], restaurants: [["Little Havana Cuban dinner", "Little Havana, Miami"], ["Wynwood food-hall evening", "Wynwood, Miami"], ["South Beach seafood table", "South Beach, Miami"]], attractions: [["South Beach Art Deco walk", "South Beach, Miami"], ["Wynwood Walls", "Wynwood, Miami"], ["Little Havana cultural walk", "Little Havana, Miami"], ["Vizcaya Museum and Gardens", "Coconut Grove, Miami"]] },
      kyoto: { airport: "KIX", neighborhoods: ["Gion", "Arashiyama", "Higashiyama", "Nishiki"], restaurants: [["Nishiki Market tasting walk", "Nishiki, Kyoto"], ["Gion kaiseki dinner", "Gion, Kyoto"], ["Pontocho alley table", "Pontocho, Kyoto"]], attractions: [["Fushimi Inari early walk", "Fushimi Inari, Kyoto"], ["Arashiyama bamboo grove", "Arashiyama, Kyoto"], ["Kiyomizu-dera temple", "Higashiyama, Kyoto"], ["Nishiki Market", "Nishiki, Kyoto"]] },
      lisbon: { airport: "LIS", neighborhoods: ["Alfama", "Baixa", "Belém", "Príncipe Real"], restaurants: [["Time Out Market Lisboa", "Cais do Sodré, Lisbon"], ["Alfama petiscos dinner", "Alfama, Lisbon"], ["Príncipe Real wine bar", "Príncipe Real, Lisbon"]], attractions: [["Belém Tower and riverfront", "Belém, Lisbon"], ["Tram 28 neighborhood ride", "Alfama, Lisbon"], ["São Jorge Castle", "Alfama, Lisbon"], ["LX Factory design walk", "Alcântara, Lisbon"]] },
      paris: { airport: "CDG", neighborhoods: ["Le Marais", "Montmartre", "Saint-Germain", "Latin Quarter"], restaurants: [["Marché des Enfants Rouges", "Le Marais, Paris"], ["Saint-Germain café circuit", "Saint-Germain, Paris"], ["Canal Saint-Martin dinner", "Canal Saint-Martin, Paris"]], attractions: [["Eiffel Tower at golden hour", "Champ de Mars, Paris"], ["The Louvre", "1st arrondissement, Paris"], ["Montmartre and Sacré-Cœur", "Montmartre, Paris"], ["Seine river walk", "Île de la Cité, Paris"]] },
      london: { airport: "LHR", neighborhoods: ["South Bank", "Soho", "Notting Hill", "Shoreditch"], restaurants: [["Borough Market lunch", "Southwark, London"], ["Soho dining room", "Soho, London"], ["Brick Lane curry walk", "Shoreditch, London"]], attractions: [["British Museum", "Bloomsbury, London"], ["Tower of London", "Tower Hill, London"], ["South Bank and Tate Modern", "South Bank, London"], ["Notting Hill market walk", "Notting Hill, London"]] },
      rome: { airport: "FCO", neighborhoods: ["Trastevere", "Monti", "Centro Storico", "Testaccio"], restaurants: [["Testaccio market lunch", "Testaccio, Rome"], ["Trastevere trattoria evening", "Trastevere, Rome"], ["Monti wine-bar dinner", "Monti, Rome"]], attractions: [["Colosseum and Roman Forum", "Centro Storico, Rome"], ["Vatican Museums", "Vatican City"], ["Trevi Fountain sunrise", "Trevi, Rome"], ["Appian Way bike ride", "Appian Way, Rome"]] },
      barcelona: { airport: "BCN", neighborhoods: ["Eixample", "Gothic Quarter", "Gràcia", "Barceloneta"], restaurants: [["La Boqueria market tasting", "La Rambla, Barcelona"], ["Gràcia tapas evening", "Gràcia, Barcelona"], ["Barceloneta seafood dinner", "Barceloneta, Barcelona"]], attractions: [["Sagrada Família", "Eixample, Barcelona"], ["Park Güell", "Gràcia, Barcelona"], ["Gothic Quarter lanes", "Gothic Quarter, Barcelona"], ["Barceloneta beach walk", "Barceloneta, Barcelona"]] },
      "mexico city": { airport: "MEX", neighborhoods: ["Roma Norte", "Condesa", "Centro Histórico", "Coyoacán"], restaurants: [["Roma Norte taquería crawl", "Roma Norte, Mexico City"], ["Mercado de Coyoacán", "Coyoacán, Mexico City"], ["Condesa chef counter", "Condesa, Mexico City"]], attractions: [["Frida Kahlo Museum", "Coyoacán, Mexico City"], ["Chapultepec Castle and park", "Chapultepec, Mexico City"], ["Centro Histórico architecture walk", "Centro Histórico, Mexico City"], ["Teotihuacán day trip", "Teotihuacán, Mexico"]] },
      sydney: { airport: "SYD", neighborhoods: ["The Rocks", "Surry Hills", "Bondi", "Darling Harbour"], restaurants: [["Surry Hills dining room", "Surry Hills, Sydney"], ["The Rocks market dinner", "The Rocks, Sydney"], ["Bondi coastal café", "Bondi, Sydney"]], attractions: [["Sydney Opera House", "Circular Quay, Sydney"], ["Bondi to Coogee coastal walk", "Bondi, Sydney"], ["Harbour Bridge climb", "The Rocks, Sydney"], ["Blue Mountains day trip", "Blue Mountains, New South Wales"]] },
    };
    const cityProfile = cityProfiles[key];
    if (cityProfile) return { city, airport: cityProfile.airport, neighborhoods: cityProfile.neighborhoods, restaurants: specificRestaurants(city, cityProfile.restaurants.map(([name, address]) => ({ name, address }))), attractions: cityProfile.attractions.map(([name, address]) => ({ name, address })) };
    return { city, airport: flightCode(city, "DST"), neighborhoods: ["central district", "waterfront district", "old town", "local market"], restaurants: specificRestaurants(city, [{ name: `${city} neighborhood kitchen`, address: `Central district, ${city}` }, { name: `${city} market hall`, address: `Local market, ${city}` }, { name: `${city} local table`, address: `Waterfront district, ${city}` }]), attractions: [{ name: `${city} city walk`, address: `Central district, ${city}` }, { name: `${city} cultural center`, address: `Arts district, ${city}` }, { name: `${city} scenic lookout`, address: `Waterfront district, ${city}` }, { name: `${city} local market`, address: `Old town, ${city}` }] };
  }

  const losAngelesActivities = [
    ["Griffith Observatory at sunset", "Outdoor & Adventure", "Watch the city lights come on from one of Los Angeles's most cinematic viewpoints.", "Griffith Park", 0, "2–3 hours", "Outdoor", "Not required", "https://griffithobservatory.lacity.gov/Visit/", "photo-1530789253388-582c481c54b0", ["sunset", "views"]],
    ["Hike to the Hollywood Sign", "Outdoor & Adventure", "Take a guided or self-guided trail toward the landmark Hollywood hillside sign.", "Hollywood Hills", 0, "3–4 hours", "Outdoor", "Recommended", "https://www.hollywoodsign.org/hiking-2/mt-hollywood", "photo-1482192505345-5655af888cc4", ["hiking", "views"]],
    ["Runyon Canyon hike", "Outdoor & Adventure", "A central city hike with skyline views, dog-friendly trails, and a classic LA workout.", "Hollywood", 0, "1.5–2.5 hours", "Outdoor", "Not required", "https://www.laparks.org/park/runyon-canyon", "photo-1519681393784-d120267933ba", ["hiking", "wellness"]],
    ["Paddle boat at Echo Park Lake", "Outdoor & Adventure", "Glide across the lake, then wander the lotus beds and neighborhood paths.", "Echo Park", 12, "1–2 hours", "Outdoor", "Recommended", "https://www.echo-park-lake.org/", "photo-1469474968028-56623f02e42e", ["water", "local"]],
    ["Bike Santa Monica to Venice Beach", "Beaches", "Ride the beach path between two iconic neighborhoods with ocean air all the way.", "Santa Monica / Venice", 25, "2–3 hours", "Outdoor", "Recommended", "https://www.santamonica.com/things-to-do/biking/", "photo-1507525428034-b723cf961d3e", ["biking", "beach"]],
    ["Surf lesson in Malibu", "Beaches", "Learn the basics in a small-group lesson along Malibu's famously scenic coast.", "Malibu", 115, "2 hours", "Outdoor", "Required", "https://www.malibusurfschool.com/", "photo-1444723121867-7a241cacacee", ["surfing", "water"]],
    ["Horseback riding in the Hollywood Hills", "Outdoor & Adventure", "Follow a sunset trail through the hills for a distinctly Los Angeles view.", "Hollywood Hills", 75, "1.5–2 hours", "Outdoor", "Required", "https://www.sunsetranchhollywood.com/", "photo-1493552152660-f915ab47ae9d", ["horses", "sunset"]],
    ["Beach yoga in Santa Monica", "Wellness", "Start the morning with a guided flow on the sand and the Pacific in view.", "Santa Monica", 25, "1 hour", "Outdoor", "Recommended", "https://www.santamonica.com/things-to-do/yoga/", "photo-1500534314209-a25ddb2bd429", ["yoga", "beach"]],
    ["Explore the Venice Canals", "Hidden Gems", "Stroll quiet canals, bridges, and garden-lined homes just inland from the boardwalk.", "Venice", 0, "1–1.5 hours", "Outdoor", "Not required", "https://venicecanals.org/canals/", "photo-1506744038136-46273834b3fb", ["walk", "architecture"]],
    ["Sunset at El Matador Beach", "Beaches", "Bring a picnic and catch golden-hour light between Malibu's sea stacks.", "Malibu", 12, "2–3 hours", "Outdoor", "Not required", "https://parks.ca.gov/?page_id=633", "photo-1500530855697-b586d89ba3ee", ["sunset", "beach"]],
    ["Manhattan Beach day", "Beaches", "Spend a relaxed day on the pier, bike path, boutiques, and wide South Bay sand.", "Manhattan Beach", 20, "Half day", "Outdoor", "Not required", "https://www.manhattanbeach.gov/", "photo-1511497584788-876760111969", ["beach", "walk"]],
    ["Huntington Library and Gardens", "Arts & Culture", "Move through art galleries, botanical gardens, and the Japanese Garden at a leisurely pace.", "San Marino", 29, "3–4 hours", "Indoor & outdoor", "Recommended", "https://huntington.org/", "photo-1472396961693-142e6e269027", ["gardens", "art"]],
    ["Descanso Gardens", "Hidden Gems", "Explore oak woodland, rose gardens, and seasonal installations in La Cañada Flintridge.", "La Cañada Flintridge", 15, "2–3 hours", "Outdoor", "Recommended", "https://www.descansogardens.org/", "photo-1441974231531-c6227db76b6e", ["gardens", "nature"]],
    ["Getty Center", "Arts & Culture", "See celebrated art, architecture, gardens, and panoramic views above the 405.", "Brentwood", 0, "3–4 hours", "Indoor & outdoor", "Recommended", "https://www.getty.edu/visit/center/", "photo-1464822759023-fed622ff2c3b", ["museum", "views"]],
    ["The Broad", "Arts & Culture", "Walk through a bold contemporary collection and the famous Infinity Mirrored Room experience.", "Downtown LA", 0, "1.5–2.5 hours", "Indoor", "Recommended", "https://www.thebroad.org/", "photo-1524231757912-21f4fe3a7200", ["museum", "contemporary art"]],
    ["LACMA", "Arts & Culture", "Make an afternoon of modern art, film, outdoor installations, and the Urban Light landmark.", "Mid-City", 25, "2–4 hours", "Indoor & outdoor", "Recommended", "https://www.lacma.org/", "photo-1518391846015-55a9cc003b25", ["museum", "art"]],
    ["Little Tokyo cultural walk", "Arts & Culture", "Browse Japanese American history, small shops, gardens, and the district's food scene.", "Little Tokyo", 0, "2–3 hours", "Indoor & outdoor", "Not required", "https://www.golittletokyo.com/", "photo-1501386761578-eac5c94b800a", ["culture", "walk"]],
    ["Arts District gallery walk", "Arts & Culture", "Discover independent galleries, murals, design shops, and converted warehouse spaces.", "Arts District", 0, "2–3 hours", "Indoor & outdoor", "Not required", "https://artsdistrictla.org/", "photo-1533104816931-20fa691ff6ca", ["galleries", "street art"]],
    ["Grand Central Market", "Food & Drink", "Graze through a century-old downtown food hall with dozens of local vendors.", "Downtown LA", 25, "1–2 hours", "Indoor", "Not required", "https://grandcentralmarket.com/", "photo-1517248135467-4c7edcad34c4", ["food hall", "downtown"]],
    ["Smorgasburg LA", "Food & Drink", "Sample a rotating lineup of independent food makers at this lively Sunday market.", "ROW DTLA", 30, "2–3 hours", "Outdoor", "Not required", "https://www.smorgasburgla.com/", "photo-1515003197210-e0cd71810b5f", ["market", "food"]],
    ["Korean BBQ in Koreatown", "Food & Drink", "Share sizzling barbecue, banchan, and late-night energy in the heart of K-Town.", "Koreatown", 55, "1.5–2 hours", "Indoor", "Recommended", "https://www.discoverlosangeles.com/things-to-do/koreatown", "photo-1552566626-52f8b828add9", ["dinner", "local"]],
    ["Hollywood Farmers' Market", "Food & Drink", "Shop California produce, flowers, pastries, and breakfast from local vendors.", "Hollywood", 25, "1–2 hours", "Outdoor", "Not required", "https://www.hollywoodfarmersmarket.net/", "photo-1488459716781-31db52582fe9", ["market", "breakfast"]],
    ["Pottery class in Los Angeles", "Wellness", "Make something tactile in a guided studio class you can take home.", "East Hollywood", 65, "2–3 hours", "Indoor", "Required", "https://www.aeonpottery.com/", "photo-1578746923369-7c7e3c9a2a36", ["creative", "class"]],
    ["LA cooking class", "Food & Drink", "Learn a new dish with a chef-led class that turns dinner into an experience.", "Los Angeles", 95, "2.5–3 hours", "Indoor", "Required", "https://www.cozymeal.com/los-angeles/cooking-classes", "photo-1556910103-1c02745aae4d", ["cooking", "class"]],
    ["Shopping and thrifting on Melrose Avenue", "Shopping", "Mix vintage finds, independent labels, streetwear, and people-watching along Melrose.", "West Hollywood", 0, "2–4 hours", "Outdoor & indoor", "Not required", "https://www.visitcalifornia.com/experience/melrose-avenue/", "photo-1441986300917-64674bd600d8", ["vintage", "fashion"]],
    ["Melrose Trading Post", "Shopping", "Hunt for vintage furniture, art, clothing, and collectibles at the Sunday market.", "Fairfax", 7, "2–3 hours", "Outdoor", "Not required", "https://melrosetradingpost.org/", "photo-1521337581100-8ca9a73a5f79", ["vintage", "market"]],
    ["Abbot Kinney Boulevard", "Shopping", "Browse design stores, small brands, galleries, and cafés on Venice's stylish main street.", "Venice", 0, "2–3 hours", "Outdoor & indoor", "Not required", "https://www.abbotkinneyblvd.com/", "photo-1479064555552-3ef4979f8908", ["design", "boutiques"]],
    ["Beverly Hills and Rodeo Drive", "Shopping", "Window-shop luxury houses, walk palm-lined streets, and explore Beverly Hills gardens.", "Beverly Hills", 0, "2–3 hours", "Outdoor & indoor", "Not required", "https://lovebeverlyhills.org/", "photo-1525507119028-ed4c629a60a3", ["luxury", "walk"]],
    ["Rose Bowl Flea Market", "Shopping", "Spend a Sunday searching for vintage clothing, art, records, and one-of-a-kind treasures.", "Pasadena", 12, "3–4 hours", "Outdoor", "Not required", "https://rosebowlflea.com/", "photo-1523381210434-271e8be1f52b", ["vintage", "market"]],
    ["The Last Bookstore", "Hidden Gems", "Lose an hour among new and used books, art, and one of downtown's most photogenic interiors.", "Downtown LA", 0, "1–1.5 hours", "Indoor", "Not required", "https://lastbookstorela.com/", "photo-1512820790803-83ca734da794", ["books", "design"]],
    ["Universal Studios Hollywood", "Entertainment", "Spend a full day on rides, studio-themed lands, and the famous Studio Tour.", "Universal City", 109, "Full day", "Indoor & outdoor", "Required", "https://www.universalstudioshollywood.com/", "photo-1519671282429-1c0b1f1f2f19", ["theme park", "films"]],
    ["Warner Bros. Studio Tour", "Entertainment", "Go behind the scenes of real sets, props, and production history on a guided studio tour.", "Burbank", 73, "3 hours", "Indoor & outdoor", "Required", "https://www.wbstudiotour.com/", "photo-1504805572947-34fad45aed93", ["films", "tour"]],
    ["Dodgers game at Dodger Stadium", "Entertainment", "Take in a summer baseball game with skyline views, local snacks, and blue-and-white energy.", "Elysian Park", 45, "3–4 hours", "Outdoor", "Required", "https://www.mlb.com/dodgers", "photo-1511578314322-379afb476865", ["sports", "evening"]],
    ["Lakers game at Crypto.com Arena", "Entertainment", "Catch an electric NBA night downtown and make an evening of LA Live.", "Downtown LA", 95, "3 hours", "Indoor", "Required", "https://www.nba.com/lakers", "photo-1506157786151-b8491531f063", ["sports", "evening"]],
    ["Concert at the Hollywood Bowl", "Entertainment", "Pack a picnic and settle into one of the city's most memorable outdoor music venues.", "Hollywood Hills", 45, "3–4 hours", "Outdoor", "Required", "https://www.hollywoodbowl.com/", "photo-1514525253161-7a46d19cd819", ["music", "picnic"]],
    ["Outdoor movie with Street Food Cinema", "Entertainment", "Pair a classic film with food trucks, music, and a relaxed LA night under the stars.", "Los Angeles parks", 25, "3–4 hours", "Outdoor", "Recommended", "https://streetfoodcinema.com/", "photo-1489599849927-2ee91cede3ba", ["movies", "night"]],
    ["Rooftop bars downtown", "Nightlife", "Watch the sunset over the skyline with a curated rooftop cocktail stop.", "Downtown LA", 35, "2–3 hours", "Outdoor", "Recommended", "https://www.timeout.com/los-angeles/bars/best-rooftop-bars-in-los-angeles", "photo-1514933651103-005eec06c04b", ["cocktails", "views"]],
    ["Speakeasy crawl", "Nightlife", "Follow a small-group route through hidden doors, low-lit lounges, and inventive cocktails.", "Downtown / Koreatown", 60, "3 hours", "Indoor", "Recommended", "https://www.discoverlosangeles.com/things-to-do/los-angeles-speakeasies", "photo-1572116469696-31de0f17cc34", ["cocktails", "hidden"]],
    ["Pilates class", "Wellness", "Book a reformer or mat class for a polished reset between sightseeing days.", "West Hollywood", 35, "1 hour", "Indoor", "Required", "https://www.classpass.com/search/los-angeles/pilates", "photo-1518611012118-696072aa579a", ["fitness", "reset"]],
    ["Baldwin Hills Scenic Overlook", "Outdoor & Adventure", "Climb the steps for a wide-open view from a less touristy central LA ridge.", "Baldwin Hills", 0, "1–2 hours", "Outdoor", "Not required", "https://www.parks.ca.gov/?page_id=22790", "photo-1473445361085-b9a07f55608b", ["hiking", "views"]],
    ["Topanga State Park hike", "Outdoor & Adventure", "Trade traffic for oak woodland, canyon trails, and ridgeline views near the coast.", "Topanga", 12, "3–4 hours", "Outdoor", "Not required", "https://www.parks.ca.gov/?page_id=629", "photo-1473116763249-2faaef81ccda", ["hiking", "nature"]],
    ["Palos Verdes coastal trail", "Day Trips", "Follow blufftop paths and ocean overlooks through the quieter South Bay peninsula.", "Palos Verdes", 0, "Half day", "Outdoor", "Not required", "https://www.pvplc.org/", "photo-1501785888041-af3ef285b470", ["hiking", "coast"]],
    ["Aquarium of the Pacific", "Day Trips", "Explore Pacific marine life, touch pools, and family-friendly exhibits in Long Beach.", "Long Beach", 45, "3–4 hours", "Indoor", "Recommended", "https://www.aquariumofpacific.org/", "photo-1530053969600-caed2596d242", ["aquarium", "family"]],
    ["Catalina Island day trip", "Day Trips", "Take the ferry for a full day of harbor views, snorkeling, and island-town wandering.", "Catalina Island", 90, "Full day", "Outdoor & indoor", "Required", "https://www.catalinaexpress.com/", "photo-1544550285-f813152fb2fd", ["island", "water"]],
    ["Watts Towers", "Hidden Gems", "See Simon Rodia's extraordinary hand-built towers on a guided neighborhood visit.", "Watts", 7, "1–1.5 hours", "Outdoor", "Recommended", "https://www.wattstowers.org/", "photo-1531058020387-3be344556be6", ["architecture", "local"]],
    ["Hollywood Forever Cemetery walk", "Hidden Gems", "Explore ornate memorials, historic paths, and seasonal outdoor film events.", "Hollywood", 0, "1–2 hours", "Outdoor", "Recommended", "https://www.hollywoodforever.com/", "photo-1524498250077-390f9e378fc0", ["history", "films"]],
    ["Venice Beach boardwalk and skate park", "Beaches", "See street performers, skate culture, and the people-watching spectacle by the sand.", "Venice", 0, "2–3 hours", "Outdoor", "Not required", "https://www.visitveniceca.com/", "photo-1524293581917-878a6d017c71", ["beach", "local"]],
  ];

  function activityPhoto(photoId) { return String(photoId || "").startsWith("http") ? photoId : `https://images.unsplash.com/${photoId}?auto=format&fit=crop&w=900&q=82`; }
  function activityOptions(trip, refreshedAt = new Date().toISOString()) {
    const profile = destinationProfile(trip.destination); const expiry = new Date(new Date(refreshedAt).getTime() + 6 * 60 * 60 * 1000).toISOString();
    const source = profile.city === "Los Angeles" ? losAngelesActivities : profile.attractions.map((place, index) => [place.name, "Hidden Gems", `A flexible ${profile.city} experience to shape around the traveler's interests.`, place.address, 0, "1–2 hours", "Indoor & outdoor", "Not required", "https://www.google.com/maps", ["photo-1530789253388-582c481c54b0", "photo-1500534623283-312aade485b7", "photo-1494783367193-149034c05e8f", "photo-1470770841072-f978cf4d019e"][index], ["local"]]);
    return source.map(([name, interest, description, location, price, duration, setting, reservations, officialUrl, photoId, tags], index) => normaliseOption({ provider: "google_places", category: "attraction", external_id: `activity-${profile.city.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${index + 1}`, name, estimated_price: price, detail: description, fit: `${interest} pick in ${location}.`, availability_note: `Estimated cost only; ${reservations.toLowerCase()} for this experience. Verify current details at the linked source.`, source_url: officialUrl, retrieved_at: refreshedAt, expires_at: expiry, destination: profile.city, activity: true, payload: { sample_fallback: true, activity: true, destination: profile.city, description, location, duration, setting, reservations, official_url: officialUrl, image: activityPhoto(photoId), interest, activity_type: interest, tags } }));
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
    const budget = Number(trip.budget || 1800); const originCode = flightCode(trip.origin, "ORG"); const destinationCode = profile.airport || flightCode(trip.destination, "DST"); const originAirport = airportName(trip.origin, originCode); const destinationAirport = airportName(profile.city, destinationCode);
    const make = (provider, category, externalId, name, price, detail, fit, availability, sourceUrl, metadata = {}) => normaliseOption({ provider, category, external_id: externalId, name, estimated_price: Math.round(price), detail, fit, availability_note: availability, source_url: sourceUrl, retrieved_at: refreshedAt, expires_at: expiry, destination: profile.city, payload: { sample_fallback: provider !== "duffel_test", test_mode: provider === "duffel_test", destination: profile.city, ...metadata.payload }, ...metadata });
    const sampleFlight = (id, name, price, outboundTime, returnTime, outboundDuration, returnDuration, fit) => make("duffel_test", "flight", id, name, price, "Made-up flight data for safe building and testing.", fit, "Test data only; not a real offer.", "https://duffel.com/docs/guides/test-mode", { airline: "Northstar Air", schedule: { outbound: { time: outboundTime, route: `${originCode} → ${destinationCode}`, from: `${originCode} · ${originAirport}`, to: `${destinationCode} · ${destinationAirport}`, departureAirport: originAirport, arrivalAirport: destinationAirport, duration: outboundDuration }, return: { time: returnTime, route: `${destinationCode} → ${originCode}`, from: `${destinationCode} · ${destinationAirport}`, to: `${originCode} · ${originAirport}`, departureAirport: destinationAirport, arrivalAirport: originAirport, duration: returnDuration } } });
    return [
      sampleFlight(`duffel-test-${slug}-sunrise`, "Northstar Air · Sunrise", Math.min(budget * 0.28, 520), "7:10 AM → 8:05 AM", "6:40 PM → 7:30 PM", "55m · nonstop", "50m · nonstop", "Earliest arrival for a full first day."),
      sampleFlight(`duffel-test-${slug}-midday`, "Northstar Air · Midday", Math.min(budget * 0.31, 585), "11:35 AM → 12:30 PM", "3:10 PM → 4:00 PM", "55m · nonstop", "50m · nonstop", "Balanced timing with a relaxed departure."),
      sampleFlight(`duffel-test-${slug}-evening`, "Northstar Air · Evening", Math.min(budget * 0.26, 490), "6:20 PM → 7:15 PM", "8:25 AM → 9:15 AM", "55m · nonstop", "50m · nonstop", "Lowest sample fare with an evening arrival."),
      ...specificStays(profile.city, [
        { name: `${profile.city} central hotel`, address: `${profile.neighborhoods[0]}, ${profile.city}`, nightlyPrice: Math.min(budget * 0.34, 610), sourceUrl: "https://serpapi.com/" },
        { name: `${profile.city} boutique stay`, address: `${profile.neighborhoods[1]}, ${profile.city}`, nightlyPrice: Math.min(budget * 0.39, 680), sourceUrl: "https://serpapi.com/" },
        { name: `${profile.city} neighborhood guesthouse`, address: `${profile.neighborhoods[2]}, ${profile.city}`, nightlyPrice: Math.min(budget * 0.27, 520), sourceUrl: "https://serpapi.com/" },
      ]).map((stay, index) => make("serpapi", "lodging", `serpapi-sample-${slug}-hotel-${index + 1}`, stay.name, stay.nightlyPrice, "Saved Google Hotels comparison result for this destination.", "A named stay in this destination to compare before choosing.", "Estimated nightly price; verify live availability before purchase.", stay.sourceUrl || "https://serpapi.com/", { address: stay.address, nightly_price: stay.nightlyPrice, price_unit: "per night" })),
      ...[
        [`${profile.city} transit day pass`, Math.min(budget * 0.05, 90), "Public transit coverage varies by route; verify the current pass rules."],
        [`${profile.city} airport transfer`, Math.min(budget * 0.12, 180), "Sample airport transfer estimate; confirm pickup details before travel."],
        [`${profile.city} bike-share day pass`, Math.min(budget * 0.04, 55), "Sample bike-share estimate; confirm station availability and local rules."],
      ].map(([name, price, detail], index) => make("sample_data", "transportation", `sample-${slug}-transport-${index + 1}`, String(name), Number(price), "TripSync sample estimate for local transportation.", "A city-specific way to compare getting around.", String(detail), "")),
      ...profile.restaurants.map((place, index) => make(index === 1 ? "yelp" : "google_places", "restaurant", `places-sample-${slug}-restaurant-${index + 1}`, place.name, place.averagePrice || [32, 78, 64][index], `${index === 1 ? "Yelp" : "Google Places"} sample restaurant result for ${profile.city}.`, "A destination-specific option to review before saving.", "Estimated average per person; confirm hours and menu prices.", place.sourceUrl || (index === 1 ? "https://www.yelp.com/" : "https://developers.google.com/maps/documentation/places/web-service"), { meal: "Dinner", address: place.address, rating: [4.6, 4.5, 4.4][index], reviewCount: [1280, 890, 2140][index], mapUrl: "https://www.google.com/maps", average_price: place.averagePrice || [32, 78, 64][index], price_unit: "average per person" })),
      ...activityOptions(trip, refreshedAt),
    ];
  }

  function ensureMinimumOptions(trip, options, minimum = 3) {
    const fallback = sampleOptions(trip);
    const result = [...options];
    optionCategories.forEach((category) => {
      const count = result.filter((option) => option.category === category).length;
      if (count >= minimum) return;
      fallback.filter((option) => option.category === category && !result.some((existing) => existing.id === option.id)).slice(0, minimum - count).forEach((option) => result.push(option));
    });
    return result;
  }

  function hydrateDemoOptions(trip, options) {
    const originCode = flightCode(trip.origin, "ORG"); const destinationCode = flightCode(trip.destination, "DST"); const originAirport = airportName(trip.origin, originCode); const destinationAirport = airportName(trip.destination, destinationCode);
    const scoped = scopeOptions(trip, options).map(normaliseOption); const hydrated = scoped.map((option) => option.category === "flight" && !option.schedule ? { ...option, airline: option.airline || "Northstar Air", schedule: { outbound: { time: "7:10 AM → 8:05 AM", route: `${originCode} → ${destinationCode}`, from: `${originCode} · ${originAirport}`, to: `${destinationCode} · ${destinationAirport}`, departureAirport: originAirport, arrivalAirport: destinationAirport, duration: "55m · nonstop" }, return: { time: "6:40 PM → 7:30 PM", route: `${destinationCode} → ${originCode}`, from: `${destinationCode} · ${destinationAirport}`, to: `${originCode} · ${originAirport}`, departureAirport: destinationAirport, arrivalAirport: originAirport, duration: "50m · nonstop" } } } : option);
    const samples = sampleOptions(trip); const counts = Object.fromEntries(categories.map(([key]) => [key, hydrated.filter((option) => option.category === key).length]));
    const attractionLimit = destinationKey(trip.destination) === "los angeles" ? losAngelesActivities.length : 4;
    const additions = samples.filter((option) => !hydrated.some((existing) => existing.id === option.id) && ((option.category === "flight" && counts.flight < 3) || (option.category === "restaurant" && counts.restaurant < 3) || (option.category === "attraction" && counts.attraction < attractionLimit)));
    return ensureMinimumOptions(trip, [...hydrated, ...additions]);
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

  function tripDayCount(trip) { return Math.max(1, tripDates(trip).length); }
  function tripNightCount(trip) { return Math.max(0, tripDayCount(trip) - 1); }
  function estimateTripCost(trip, options) {
    const selected = Object.fromEntries(selectOptions(options).map((option) => [option.category, option]));
    const travelers = Math.max(1, Number(trip.travelers || 1));
    const days = tripDayCount(trip);
    const nights = tripNightCount(trip);
    const breakdown = {
      flight: Number(selected.flight?.price || 0) * travelers,
      lodging: Number(selected.lodging?.price || 0) * nights,
      transportation: Number(selected.transportation?.price || 0),
      food: Number(selected.restaurant?.price || 0) * travelers * days * 3,
      activities: Number(selected.attraction?.price || 0) * travelers,
    };
    const total = Object.values(breakdown).reduce((sum, value) => sum + value, 0);
    return { ...breakdown, total, travelers, days, nights, selected };
  }
  function buildBudgetCheck(trip, options, estimate = estimateTripCost(trip, options)) {
    const budget = Number(trip.budget || 0); const budgetVariance = budget - estimate.total; const warnings = [];
    if (budgetVariance < 0) warnings.push(`Estimated trip cost is ${money(Math.abs(budgetVariance))} over the stated budget.`);
    if (!options.some((option) => option.category === "restaurant")) warnings.push("No supported food option was available for this draft.");
    warnings.push("Activity times, restaurant hours, and availability need traveler verification before the trip.");
    return { status: budgetVariance >= 0 ? "Pass" : "Over budget", budgetVariance, warnings };
  }

  function buildDayRows(trip, options, existingRows = []) {
    const dates = tripDates(trip); const scoped = scopeOptions(trip, options); const selectedIds = new Set(current().itineraryActivityIds || []); const activities = [...scoped.filter((option) => option.category === "attraction" && selectedIds.has(option.id)), ...scoped.filter((option) => option.category === "attraction" && !selectedIds.has(option.id))]; const restaurants = scoped.filter((option) => option.category === "restaurant");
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
    const estimate = estimateTripCost(trip, options); const total = estimate.total; const budget = Number(trip.budget || 0); const check = buildBudgetCheck(trip, options, estimate);
    return { total, overBudget: total > budget, breakdown: estimate, check, judgment, rows: buildDayRows(trip, options) };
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
    const catalog = activityOptions(trip, now); const curatedCityOptions = sampleOptions(trip, now).filter((option) => option.category === "restaurant" || option.category === "attraction"); const finalOptions = ensureMinimumOptions(trip, options.length ? [...options, ...[...catalog, ...curatedCityOptions].filter((option, index, list) => !options.some((existing) => existing.id === option.id) && list.findIndex((candidate) => candidate.id === option.id) === index)] : sampleOptions(trip, now));
    const fallbackDraft = buildDraft(trip, finalOptions, response?.usage?.model ? `Reviewed with ${response.usage.model}; evidence remains for traveler review.` : undefined);
    const draft = response?.itinerary ? { ...fallbackDraft, ...response.itinerary, rows: buildDayRows(trip, finalOptions, Array.isArray(response.itinerary.rows) ? response.itinerary.rows : []) } : fallbackDraft;
    draft.total = fallbackDraft.total;
    draft.overBudget = fallbackDraft.overBudget;
    draft.breakdown = fallbackDraft.breakdown;
    draft.check = fallbackDraft.check;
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

  function activityMatchesFilters(option) {
    const budget = $("#activity-budget-filter")?.value || "all"; const interest = $("#activity-interest-filter")?.value || "all"; const location = $("#activity-location-filter")?.value || "all"; const type = $("#activity-type-filter")?.value || "all"; const price = Number(option.price || 0); const text = `${option.location || ""} ${(option.tags || []).join(" ")}`.toLowerCase();
    const budgetMatch = budget === "all" || (budget === "free" && price === 0) || (budget === "under25" && price > 0 && price < 25) || (budget === "25to75" && price >= 25 && price <= 75) || (budget === "over75" && price > 75);
    const interestMatch = interest === "all" || option.activityType === interest;
    const locationMatch = location === "all" || text.includes(location.toLowerCase());
    const typeMatch = type === "all" || String(option.setting || "").toLowerCase().includes(type.toLowerCase());
    return budgetMatch && interestMatch && locationMatch && typeMatch;
  }

  function renderOptions(data) {
    const grid = $("#options-grid"); const empty = $("#results-empty"); if (!grid || !empty) return; while (grid.firstChild) grid.removeChild(grid.firstChild);
    const filter = $("#category-filter")?.value || "all"; const sort = $("#sort-select")?.value || "fit";
    let options = (data.options || []).filter((option) => filter === "all" || option.category === filter).filter((option) => !(data.dismissed || []).includes(option.id));
    const activityFilters = $("#activity-filters"); if (activityFilters) activityFilters.hidden = filter !== "attraction";
    if (filter === "attraction") options = options.filter((option) => activityMatchesFilters(option));
    if (sort === "price") options.sort((a, b) => a.price - b.price); else if (sort === "recent") options.sort((a, b) => new Date(b.retrievedAt) - new Date(a.retrievedAt)); else options.sort((a, b) => b.fitScore - a.fitScore);
    const flightPrices = (data.options || []).filter((option) => option.category === "flight" && Number(option.price) > 0).map((option) => Number(option.price)); const lowestFlightPrice = flightPrices.length ? Math.min(...flightPrices) : null;
    empty.hidden = Boolean(options.length); if (!options.length) return;
    options.forEach((option) => {
      const card = el("article", option.activity ? "option-card activity-card" : "option-card"); const visual = el("div", "option-visual"); visual.append(imageNode(option.image || destinationMedia(data.trip.destination).categories[option.category], `${option.name} in ${option.location || data.trip.destination}`, "option-photo")); card.append(visual); const top = el("div", "option-top"); top.append(el("span", "option-category", categoryNames[option.category]), el("span", "freshness-badge " + freshness(option).className, freshness(option).label)); card.append(top, el("h3", "", option.name));
      const priceText = option.activity ? (option.price ? `${money(option.price)} estimated per person` : "Free") : option.category === "lodging" ? (option.price ? `${money(option.price)} per night` : "Nightly price not supplied") : option.category === "restaurant" ? (option.price ? `${money(option.price)} average per person` : "Average price not supplied") : (option.price ? `${money(option.price)} estimated` : "Price not supplied"); const price = el("strong", "option-price", priceText); card.append(price, el("p", "option-fit", option.fit));
      if (option.activity) { const activityMeta = el("div", "activity-meta"); [["Location", option.location || data.trip.destination], ["Duration", option.duration || "Time to confirm"], ["Setting", option.setting || "Indoor or outdoor to confirm"], ["Reservations", option.reservations || "Confirm ahead"]].forEach(([label, value]) => activityMeta.append(el("span", "activity-meta-item", `${label}: ${value}`))); card.append(activityMeta, el("p", "activity-description", option.description || option.detail)); }
      if (option.category === "restaurant" || option.category === "lodging") card.append(el("p", "place-address", `${option.address || data.trip.destination}${option.category === "restaurant" && option.meal ? ` · ${option.meal}` : ""}`));
      if (option.category === "flight" && option.schedule) { const schedule = el("div", "flight-schedule"); [["Outbound", option.schedule.outbound], ["Return", option.schedule.return]].forEach(([label, leg]) => { if (!leg) return; const row = el("div", "flight-leg"); row.append(el("span", "flight-leg-label", label), el("strong", "", leg.time || "Time not supplied"), el("span", "flight-leg-route", `${leg.route || "Route to be confirmed"} · ${leg.duration || "Duration not supplied"}`)); if (leg.from || leg.to) row.append(el("span", "flight-leg-airports", `${leg.from || "Airport to be confirmed"} → ${leg.to || "Airport to be confirmed"}`)); schedule.append(row); }); card.append(schedule); if (lowestFlightPrice != null && flightPrices.length > 1) { const difference = Math.max(0, Number(option.price || 0) - lowestFlightPrice); card.append(el("p", "flight-price-delta", difference ? `+${money(difference)} vs. lowest listed flight` : "Lowest listed flight price")); } }
      if (option.rating) card.append(el("p", "place-review", `${option.rating.toFixed(1)} ★ · ${option.reviewCount ? option.reviewCount.toLocaleString() + " reviews" : "public reviews"} · ${option.provider === "yelp" ? "Yelp" : "Google Places"}`));
      const evidence = el("dl", "option-evidence"); [["Source", option.provider === "duffel_test" ? "Duffel test mode" : option.provider === "sample_data" ? "TripSync sample data" : option.provider], ["Source ID", option.externalId || "Unavailable"], ["Retrieved", dateTime(option.retrievedAt)], ["Expires", dateTime(option.expiresAt)], ["Availability", option.availability]].forEach(([term, value]) => { evidence.append(el("dt", "", term), el("dd", "", value)); }); card.append(evidence); if (!option.activity) card.append(el("p", "option-detail", option.detail));
      const links = el("div", "option-links"); const url = safeUrl(option.officialUrl || option.sourceUrl); if (url) { const link = el("a", "text-button", option.activity ? "Official site" : "View source"); link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer"; links.append(link); } else links.append(el("span", "muted", "Source link unavailable")); if (option.category === "restaurant") { const mapUrl = safeUrl(option.mapUrl); if (mapUrl) { const mapLink = el("a", "text-button", "Open map"); mapLink.href = mapUrl; mapLink.target = "_blank"; mapLink.rel = "noopener noreferrer"; links.append(mapLink); } }
      const saved = (data.shortlist || []).includes(option.id); if (option.activity) { const added = (data.itineraryActivityIds || []).includes(option.id); links.append(button(added ? "Added to itinerary" : "Add to itinerary", added ? "secondary-button is-saved" : "secondary-button", () => addActivityToItinerary(option.id))); const favorite = button(saved ? "♥" : "♡", "favorite-button", () => toggleShortlist(option.id)); favorite.setAttribute("aria-label", saved ? `Remove ${option.name} from favorites` : `Save ${option.name} to favorites`); favorite.title = saved ? "Remove from favorites" : "Save to favorites"; links.append(favorite); } else { const chooseLabel = option.category === "flight" ? (saved ? "Flight chosen" : "Choose this flight") : (saved ? "Saved to shortlist" : "Save to shortlist"); links.append(button(chooseLabel, saved ? "secondary-button is-saved" : "secondary-button", () => toggleShortlist(option.id))); } links.append(button("Remove", "text-button", () => dismiss(option.id))); card.append(links); grid.append(card);
    });
  }

  function renderFoodGuide(data, hasPlan) {
    const panel = $("#food-guide-panel"); const grid = $("#food-guide-grid"); if (!panel || !grid) return;
    panel.hidden = !hasPlan; while (grid.firstChild) grid.removeChild(grid.firstChild); if (!hasPlan) return;
    const trip = data.trip || {}; const dates = tripDates(trip); const meals = [["breakfast", "Breakfast"], ["lunch", "Lunch"], ["dinner", "Dinner"]]; const restaurantOptions = optionsFor("restaurant", data.options || []); const pool = dailyGuideRestaurantPool(trip.destination || "Destination", restaurantOptions, Math.max(36, dates.length * 9)); const usedNames = new Set(); let cursor = 0;
    const nextRestaurant = () => { for (let attempts = 0; attempts < pool.length; attempts += 1) { const option = pool[(cursor + attempts) % pool.length]; if (!usedNames.has(option.name)) { usedNames.add(option.name); cursor = (cursor + attempts + 1) % pool.length; return option; } } const option = pool[cursor % pool.length]; cursor = (cursor + 1) % pool.length; return option; };
    setText("#food-guide-city", destinationDetails(trip.destination).city);
    dates.forEach((date, dayIndex) => {
      const day = el("article", "food-day"); const dayHeading = el("div", "food-day-heading"); dayHeading.append(el("span", "day-label", `Day ${dayIndex + 1}`), el("strong", "", dateOnly(date)), el("span", "food-day-count", "3 breakfast · 3 lunch · 3 dinner suggestions")); day.append(dayHeading);
      const mealGrid = el("div", "meal-grid"); meals.forEach(([mealKey, mealLabel]) => { const section = el("section", "meal-section"); const heading = el("div", "meal-section-heading"); heading.append(el("h3", "", mealLabel), el("span", "small-note", "3 suggestions")); section.append(heading); const list = el("div", "meal-suggestions"); [0, 1, 2].forEach((_, suggestionIndex) => { const option = { ...nextRestaurant(), category: "restaurant", meal: mealKey }; const matched = restaurantOptions.find((candidate) => candidate.name === option.name); const calendarOption = matched ? { ...matched, meal: mealKey } : normaliseOption({ ...option, provider: "google_places", external_id: `guide-${destinationKey(trip.destination)}-${date}-${mealKey}-${suggestionIndex + 1}`, destination: destinationDetails(trip.destination).city, payload: { destination: destinationDetails(trip.destination).city, meal: mealKey, address: option.address, map_url: option.sourceUrl } }); const item = el("article", "food-suggestion"); item.append(el("strong", "", option.name), el("span", "food-suggestion-address", option.address || trip.destination), el("span", "food-suggestion-price", option.price ? `${money(option.price)} average per person` : "Average price to confirm")); const url = safeUrl(option.officialUrl || option.sourceUrl || option.mapUrl); if (url) { const link = el("a", "text-button", "Restaurant details"); link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer"; item.append(link); } item.append(calendarButton("Sync to my calendar", calendarOption, trip, date), calendarLink("Open Google event draft", calendarEventForOption(calendarOption, trip, date), "text-button calendar-food-link")); list.append(item); }); section.append(list); mealGrid.append(section); }); day.append(mealGrid); grid.append(day);
    });
  }

  function toggleShortlist(id) { const target = current(); target.shortlist = target.shortlist || []; target.shortlist = target.shortlist.includes(id) ? target.shortlist.filter((item) => item !== id) : [...target.shortlist, id].slice(0, 20); if (!preview) save(); render(); }
  function addActivityToItinerary(id) { const target = current(); target.itineraryActivityIds = target.itineraryActivityIds || []; if (!target.itineraryActivityIds.includes(id)) target.itineraryActivityIds = [...target.itineraryActivityIds, id]; target.shortlist = target.shortlist || []; if (!target.shortlist.includes(id)) target.shortlist = [...target.shortlist, id].slice(0, 20); if (!preview) save(); render(); alertUser("Activity added to the day-by-day itinerary order and saved to favorites."); }
  function dismiss(id) { const target = current(); target.dismissed = [...(target.dismissed || []), id]; target.shortlist = (target.shortlist || []).filter((item) => item !== id); if (!preview) save(); render(); }

  function renderShortlist(data) {
    const list = $("#shortlist-list"); if (!list) return; while (list.firstChild) list.removeChild(list.firstChild); const chosen = (data.options || []).filter((option) => (data.shortlist || []).includes(option.id)); setText("#shortlist-count", chosen.length); setText("#shortlist-stat", chosen.length); if (!chosen.length) { list.append(el("span", "muted", "Save an option to compare it here.")); return; } chosen.forEach((option) => { const row = el("div", "shortlist-row"); const unit = option.category === "lodging" ? "per night" : option.category === "restaurant" ? "average per person" : "estimated"; row.append(el("strong", "", option.name), el("span", "", `${money(option.price)} ${unit} · ${categoryNames[option.category]}`), button("Remove", "text-button", () => toggleShortlist(option.id))); list.append(row); }); }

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
    if (draft.check || budget) { const check = el("div", "budget-check"); const status = draft.check?.status || (budgetVariance >= 0 ? "Pass" : "Over budget"); check.append(el("strong", "", `Budget and schedule check: ${status}`), el("span", "", `${budgetVariance >= 0 ? money(budgetVariance) + " remaining" : money(Math.abs(budgetVariance)) + " over budget"}`)); if (draft.breakdown) { const breakdown = el("div", "budget-breakdown"); [["Flights", draft.breakdown.flight], ["Stays", draft.breakdown.lodging], ["Getting around", draft.breakdown.transportation], [`Food (${draft.breakdown.days} days × 3 meals × ${draft.breakdown.travelers} traveler${draft.breakdown.travelers === 1 ? "" : "s"})`, draft.breakdown.food], ["Activities", draft.breakdown.activities]].forEach(([label, value]) => breakdown.append(el("span", "budget-breakdown-item", `${label}: ${money(value)}`))); check.append(breakdown); } (draft.check?.warnings || []).forEach((warning) => check.append(el("p", "", warning))); card.append(check); }
    if (draft.judgment) card.append(el("p", "judgment", draft.judgment));
    if (draft.overBudget || budgetVariance < 0) card.append(el("p", "alert", "This draft is above the stated budget and is held for traveler approval."));
    node.append(card);
  }

  function renderFinalPackage(data, hasPlan) {
    const panel = $("#completion-panel"); if (!panel) return; const ready = hasPlan && (data.status === "approved" || data.delivered || data.monitoring?.enabled); panel.hidden = !ready; if (!ready) return;
    const delivered = Boolean(data.delivered || data.monitoring?.enabled); const status = $("#completion-status"); status.textContent = data.monitoring?.enabled ? "Complete" : delivered ? "Delivered" : "Approved"; status.className = "status-pill " + (data.monitoring?.enabled || delivered ? "status-approved" : "status-held");
    setText("#delivery-copy", delivered ? "This final itinerary was generated from the approved plan. Prices and availability can change; verify before booking elsewhere." : "The traveler approved this plan. Generate the readable final itinerary before saving monitoring preferences."); const deliver = $("#deliver-button"); deliver.disabled = delivered; deliver.textContent = delivered ? "Final itinerary delivered" : "Deliver final itinerary";
    const packageNode = $("#final-package"); while (packageNode.firstChild) packageNode.removeChild(packageNode.firstChild); packageNode.hidden = !delivered; if (delivered) {
      packageNode.append(el("h3", "", "Final itinerary package"), el("p", "", `${data.trip.origin} → ${data.trip.destination} · ${dateOnly(data.trip.startDate)} to ${dateOnly(data.trip.endDate)} · ${money(data.draft.total)} estimated`));
      const linkedEvents = calendarEventsForTrip(data); const list = el("ul", "final-package-list"); selectOptions(data.options).forEach((option) => { const linked = calendarEventsForOption(option, linkedEvents); const syncState = linked.length ? ` · ${linked.length} calendar event${linked.length === 1 ? "" : "s"} linked` : " · Not added to Google Calendar"; list.append(el("li", "", `${categoryNames[option.category]}: ${option.name} · ${option.price ? money(option.price) : "price not supplied"} · ${option.provider}${syncState}`)); }); packageNode.append(list);
      const calendarSection = el("section", "final-calendar-summary"); calendarSection.append(el("h4", "", "Google Calendar events in this final plan")); if (linkedEvents.length) { calendarSection.append(el("p", "", `${linkedEvents.length} TripSync event${linkedEvents.length === 1 ? " is" : "s are"} linked to this trip.`)); const calendarList = el("ul", "final-package-list"); linkedEvents.slice().sort((a, b) => eventStartDate(a) - eventStartDate(b)).forEach((event) => { const item = el("li", "", `${event.summary} · ${eventTimeLabel(event)}`); if (event.htmlLink) { const link = el("a", "text-button", "Open in Google Calendar"); link.href = event.htmlLink; link.target = "_blank"; link.rel = "noopener noreferrer"; item.append(" ", link); } calendarList.append(item); }); calendarSection.append(calendarList); } else calendarSection.append(el("p", "", "No TripSync events have been added to Google Calendar yet. Add them from the calendar section and refresh before delivering the final plan.")); packageNode.append(calendarSection); if (data.draft.check?.warnings?.length) packageNode.append(el("p", "", "Review notes: " + data.draft.check.warnings.join(" "))); }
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
    if (!config.publishableKey || !config.supabaseUrl || !session || !payload.trip_id) return null; const endpoint = config.supabaseUrl.replace(/\/$/, "") + "/functions/v1/" + (config.agentFunction || "agent"); const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", apikey: config.publishableKey, Authorization: "Bearer " + session.access_token }, body: JSON.stringify({ action, ...payload }) }); const result = await response.json().catch(() => ({})); if (!response.ok || result.ok === false) throw new Error(result.reasons?.join(" ") || result.message || "The live decision function could not save this action."); return result;
  }

  async function reportIssue() {
    if (preview || !state.trip) return;
    const note = window.prompt("What should TripSync review?", "The recommendation or schedule needs a closer look.");
    if (!note || note.trim().length < 5) return;
    try {
      const result = await liveDecision("report_issue", { trip_id: state.tripId, note: note.trim() });
      if (session && state.tripId && !result) throw new Error("Sign in to submit a private issue report.");
      state.activity = [{ at: new Date().toISOString(), text: "Reported a TripSync issue", detail: "The report is ready for reviewer follow-up; it did not change the itinerary." }, ...(state.activity || [])].slice(0, 12);
      save(); render(); alertUser(session && state.tripId ? "Issue reported for reviewer follow-up." : "Issue noted in this demo browser. Sign in to save it to the private reviewer queue.");
    } catch (error) { alertUser(error.message || "The issue report could not be saved."); }
  }

  async function deliverFinal() {
    if (preview || state.status !== "approved") return; try { await liveDecision("deliver", { trip_id: state.tripId }); } catch (error) { alertUser(`${error.message} The demo delivery remains available locally.`); }
    state.delivered = true; state.finalPackage = { deliveredAt: new Date().toISOString(), itinerary: state.draft, options: selectOptions(state.options) }; state.activity = [{ at: new Date().toISOString(), text: "Delivered the final itinerary package", detail: "Generated from the approved plan; no booking or purchase occurred." }, ...(state.activity || [])].slice(0, 12); save(); render(); alertUser("Final itinerary delivered. Nothing was booked or purchased.");
  }

  async function saveMonitoring(event) {
    event.preventDefault(); if (preview || !state.delivered) return; const form = event.currentTarget; const selected = [...form.querySelectorAll('input[name="monitorCategory"]:checked')].map((input) => input.value); if (!selected.length) { alertUser("Choose at least one category to monitor, or leave monitoring off."); return; } const monitoring = { categories: selected, thresholdAmount: Number(form.elements.monitorAmount.value), thresholdMinutes: Number(form.elements.monitorMinutes.value), monitorUntil: form.elements.monitorUntil.value, enabled: true, savedAt: new Date().toISOString() }; try { await liveDecision("configure_monitoring", { trip_id: state.tripId, categories: monitoring.categories, threshold_amount: monitoring.thresholdAmount, threshold_minutes: monitoring.thresholdMinutes, monitor_until: monitoring.monitorUntil }); } catch (error) { alertUser(`${error.message} Monitoring was not confirmed as saved.`); return; } state.monitoring = monitoring; state.activity = [{ at: new Date().toISOString(), text: "Saved change-monitoring preferences", detail: `${selected.map((key) => categoryNames[key]).join(", ")} through ${dateOnly(monitoring.monitorUntil)}; TripSync will report changes only.` }, ...(state.activity || [])].slice(0, 12); save(); render(); alertUser("Monitoring preferences saved. TripSync will report changes only."); }

  function render() {
    const data = current(); const hasPlan = Boolean(data.trip && data.draft); if (hasPlan) { const estimate = estimateTripCost(data.trip, data.options || []); data.draft.total = estimate.total; data.draft.overBudget = estimate.total > Number(data.trip.budget || 0); data.draft.breakdown = estimate; data.draft.check = buildBudgetCheck(data.trip, data.options || [], estimate); } const mode = $("#mode-badge"); if (mode) { mode.textContent = data.dryRun ? "Dry-run preview" : config.publishableKey ? "Connected mode" : "Demo mode"; mode.className = "badge " + (data.dryRun ? "badge-preview" : config.publishableKey ? "badge-live" : "badge-demo"); }
    setText("#refresh-stat", `${Math.min(Number(data.refreshCount || 0), 10)} of 10`); setText("#budget-stat", hasPlan ? money(data.draft.total) : "$0"); setText("#memory-copy", hasPlan ? `${data.dryRun ? "Previewed" : "Loaded"} the trip ${data.trip.origin} to ${data.trip.destination} on ${dateTime(data.lastRunAt)}.` : "No previous trip is saved in this browser yet."); renderDestination(data, hasPlan); renderNavigation(data, hasPlan);
    const status = $("#plan-status"); if (status) { const label = !hasPlan ? "Waiting for trip" : data.paused ? "Paused" : data.dryRun ? "Preview only" : ({ held: "Needs review", approved: "Approved", changes_requested: "Changes requested", stopped: "Planning stopped" }[data.status] || data.status); status.textContent = label; status.className = "status-pill " + (data.paused ? "status-paused" : data.status === "approved" ? "status-approved" : data.status === "changes_requested" ? "status-changes" : data.status === "stopped" ? "status-paused" : data.dryRun ? "status-preview" : hasPlan ? "status-held" : ""); }
    $("#dashboard-section").hidden = !hasPlan; $("#results-panel").hidden = !hasPlan; $("#pause-button").disabled = !hasPlan || Boolean(data.dryRun) || data.status === "stopped"; $("#report-button").disabled = !hasPlan || Boolean(data.dryRun); $("#delete-button").disabled = !hasPlan || Boolean(data.dryRun); if ($("#pause-button")) $("#pause-button").textContent = data.paused ? "Resume trip" : "Pause trip"; const pauseState = $("#pause-state"); if (pauseState) { pauseState.textContent = data.paused ? "Paused" : "Active"; pauseState.className = "status-pill " + (data.paused ? "status-paused" : "status-approved"); }
    if (hasPlan) { renderOverview(data); renderCategories(data); renderOptions(data); renderFoodGuide(data, hasPlan); renderShortlist(data); renderActivity(data); setText("#refresh-summary", data.paused ? "Held while paused" : `${staleCategories(data.options).length} categor${staleCategories(data.options).length === 1 ? "y is" : "ies are"} missing or due`); } else { setText("#refresh-summary", ""); renderFoodGuide(data, hasPlan); renderActivity(data); renderShortlist(data); }
    renderCalendarPanel(data, hasPlan);
    renderItinerary(data, hasPlan); renderFinalPackage(data, hasPlan); $("#review-actions").hidden = !hasPlan || Boolean(data.dryRun) || data.status === "approved" || data.status === "stopped"; const reviewCopy = $(".itinerary-panel .panel-heading .section-copy"); if (reviewCopy) reviewCopy.textContent = data.dryRun ? "This is a dry-run preview. It cannot be approved or saved." : data.status === "stopped" ? "Planning stopped by the traveler. No itinerary was delivered." : hasPlan ? "Traveler approval is required before a major change, share, calendar write, booking, or payment." : "Create a draft to review its costs, evidence gaps, and tradeoffs.";
  }

  function fillSample() { const sample = { destination: "Vancouver", origin: "Seattle", startDate: "2027-06-12", endDate: "2027-06-15", travelers: "2", budget: "1800", transport: "Flight", lodging: "Central hotel", interests: "food, museums, neighborhoods", constraints: "Keep one afternoon flexible." }; const form = $("#trip-form"); Object.entries(sample).forEach(([key, value]) => { if (form.elements[key]) form.elements[key].value = value; }); alertUser("Sample trip loaded. Review the fields, then create the draft."); }
  function resetDemo() { window.localStorage.removeItem(storageKey); preview = null; Object.keys(state).forEach((key) => delete state[key]); Object.assign(state, { status: "waiting", refreshCount: 0, shortlist: [], dismissed: [], activity: [], paused: false }); render(); alertUser("Demo memory reset. No live records were changed."); }
  async function resetWebsiteForDemo() { if (!window.confirm("Reset TripSync for a class demo? This clears this browser's draft and signs out of Google. Saved trips and Google Calendar events will not be deleted.")) return; let signOutError = null; if (supabaseClient) { const result = await supabaseClient.auth.signOut({ scope: "local" }); signOutError = result.error || null; } window.localStorage.removeItem(storageKey); window.localStorage.removeItem(preferencesKey); preview = null; session = null; calendarState.connected = false; calendarState.account = ""; calendarState.events = []; Object.keys(state).forEach((key) => delete state[key]); Object.assign(state, { status: "waiting", refreshCount: 0, shortlist: [], dismissed: [], activity: [], paused: false }); if (signOutError) { alertUser("The local demo reset completed, but Google sign-out needs to be retried: " + signOutError.message); return; } window.location.assign(`${window.location.pathname}#auth-panel`); }
  function deleteTrip() { if (!window.confirm("Delete this saved demo trip and its local shortlist? This cannot be undone in the browser.")) return; resetDemo(); }
  function togglePause() { if (preview) return; state.paused = !state.paused; addActivity(state.paused ? "Paused TripSync" : "Resumed TripSync", state.paused ? "Refreshes are held until the traveler resumes the trip." : "The traveler allowed refresh checks again."); save(); render(); alertUser(state.paused ? "Trip paused. No refresh will run while it is paused." : "Trip resumed. Refreshes can run when results are missing or due."); }
  function stopPlanning() { if (preview || !window.confirm("Stop planning this trip? The draft will remain saved, but TripSync will not deliver it.")) return; state.status = "stopped"; state.paused = true; addActivity("Traveler stopped planning", "The draft remains available for reference; no final itinerary was delivered."); save(); render(); alertUser("Planning stopped. No itinerary was delivered or booked."); }
  function bindFreshControls() {
    ["#trip-form", "#sample-button", "#refresh-button", "#pause-button", "#report-button", "#delete-button", "#reset-button", "#approve-button", "#changes-button", "#stop-button", "#deliver-button", "#monitoring-form"].forEach((selector) => { const node = $(selector); if (!node) return; const clone = node.cloneNode(true); node.replaceWith(clone); });
    $("#trip-form").addEventListener("submit", (event) => { event.preventDefault(); createPlan(formTrip()); }); $("#sample-button").addEventListener("click", fillSample); $("#refresh-button").addEventListener("click", () => refreshCategories()); $("#pause-button").addEventListener("click", togglePause); $("#report-button").addEventListener("click", reportIssue); $("#delete-button").addEventListener("click", deleteTrip); $("#reset-button").addEventListener("click", resetDemo); $("#reset-website-button").addEventListener("click", resetWebsiteForDemo); $("#stop-button").addEventListener("click", stopPlanning); $("#deliver-button").addEventListener("click", deliverFinal); $("#monitoring-form").addEventListener("submit", saveMonitoring); $("#approve-button").addEventListener("click", async () => { if (preview) return; try { await liveDecision("approve", { trip_id: state.tripId, reason: "Traveler approved the draft after reviewing the evidence." }); state.status = "approved"; state.delivered = false; state.monitoring = null; addActivity("Traveler approved the draft", "TripSync did not book, pay, or share anything."); save(); render(); alertUser("Approved. TripSync saved the traveler decision; it did not book or pay."); } catch (error) { alertUser(error.message || "The approval was not saved."); } }); $("#changes-button").addEventListener("click", async () => { if (preview) return; const reason = window.prompt("Why should TripSync revise this draft?", "Please adjust the recommendations to better match my preferences."); if (!reason) return; try { await liveDecision("request_changes", { trip_id: state.tripId, reason }); state.status = "changes_requested"; state.delivered = false; state.monitoring = null; addActivity("Traveler requested changes", "The draft remains visible and no outside action was taken."); save(); render(); alertUser("Changes requested. TripSync saved the feedback and kept the draft for review."); } catch (error) { alertUser(error.message || "The change request was not saved."); } }); $("#category-filter").addEventListener("change", () => { renderOptions(current()); renderNavigation(current(), Boolean(current().trip && current().draft)); }); $("#sort-select").addEventListener("change", () => renderOptions(current())); ["#activity-budget-filter", "#activity-interest-filter", "#activity-location-filter", "#activity-type-filter"].forEach((selector) => $(selector)?.addEventListener("change", () => renderOptions(current())));
  }

  async function setupAuth() {
    const panel = $("#auth-panel"); if (!panel) return;
    const googleButton = $("#google-sign-in"); const signOutButton = $("#sign-out-button");
    const updateAuthUi = (nextSession) => { session = nextSession || null; const signedIn = Boolean(session); setText("#auth-state", signedIn ? "Signed in with Google. Live records use this traveler’s private rows." : config.publishableKey ? "Sign in with Google to keep live trip records private." : "Add the Supabase publishable key to enable Google sign-in on this hosted build."); if (googleButton) googleButton.hidden = signedIn; if (signOutButton) signOutButton.hidden = !signedIn; const mode = $("#mode-badge"); if (mode) { mode.textContent = signedIn ? "Google connected" : config.publishableKey ? "Connected mode" : "Demo mode"; mode.className = "badge " + (signedIn ? "badge-live" : config.publishableKey ? "badge-live" : "badge-demo"); } };
    if (googleButton) googleButton.addEventListener("click", async () => { if (!supabaseClient) { alertUser("Google sign-in is not configured yet. Add the Supabase publishable key in config.js, then enable Google under Supabase Auth → Providers."); return; } const redirectUrl = new URL(window.location.href); redirectUrl.hash = ""; redirectUrl.search = ""; const authParams = new URLSearchParams({ provider: "google", redirect_to: redirectUrl.href, query_params: JSON.stringify({ prompt: "select_account" }) }); const authUrl = `${config.supabaseUrl.replace(/\/$/, "")}/auth/v1/authorize?${authParams.toString()}`; googleButton.disabled = true; googleButton.textContent = "Opening Google…"; window.location.assign(authUrl); });
    if (signOutButton) signOutButton.addEventListener("click", async () => { if (supabaseClient) { const result = await supabaseClient.auth.signOut(); if (result.error) { alertUser("Sign-out failed: " + result.error.message); return; } } updateAuthUi(null); render(); alertUser("Signed out. Your local demo draft remains in this browser."); });
    if (!config.publishableKey || !config.supabaseUrl || !window.supabase) { updateAuthUi(null); return; }
    panel.hidden = false; supabaseClient = window.supabase.createClient(config.supabaseUrl, config.publishableKey); const currentSession = await supabaseClient.auth.getSession(); updateAuthUi(currentSession.data.session); await refreshCalendarStatus(); const calendarParams = new URLSearchParams(window.location.search); if (calendarParams.get("calendar") === "connected") setCalendarAlert("Google Calendar connected.", "alert-success"); if (calendarParams.get("calendar") === "error") setCalendarAlert(calendarParams.get("reason") || "Google Calendar could not be connected.", "alert-error"); if (calendarParams.has("calendar")) window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.hash}`); supabaseClient.auth.onAuthStateChange((_event, nextSession) => { updateAuthUi(nextSession); refreshCalendarStatus(); render(); });
    $("#auth-form")?.addEventListener("submit", async (event) => { event.preventDefault(); const result = await supabaseClient.auth.signInWithPassword({ email: $("#auth-email").value, password: $("#auth-password").value }); if (result.error) { alertUser("Sign-in failed: " + result.error.message); return; } updateAuthUi(result.data.session); alertUser("Signed in. Live saves are enabled."); });
  }

  if (state.trip && (!state.options.length || state.options.some((option) => option.sample || option.testMode) || optionCategories.some((category) => state.options.filter((option) => option.category === category).length < 3))) state.options = hydrateDemoOptions(state.trip, state.options);
  bindStaticImageFallbacks(); bindGlobeWidget(); bindCityGuide(); bindFreshControls(); bindDesignControls(); bindCalendarControls(); render(); setupAuth();
})();
