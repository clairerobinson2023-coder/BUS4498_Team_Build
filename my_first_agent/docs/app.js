(function () {
  "use strict";

  const config = window.TRIPSYNC_CONFIG || {};
  const storageKey = "tripsync-demo-memory-v1";
  const state = loadState();
  let supabaseClient = null;
  let session = null;
  const $ = (selector) => document.querySelector(selector);

  function loadState() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) || "null");
      return saved && typeof saved === "object" ? saved : { status: "waiting" };
    } catch (_) {
      return { status: "waiting" };
    }
  }

  function saveState() {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  }

  function setText(selector, value) {
    const node = $(selector);
    if (node) node.textContent = String(value == null ? "" : value);
  }

  function showAlert(message) {
    const node = $("#alert");
    node.textContent = message;
    node.hidden = !message;
  }

  function money(value) {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Number(value || 0));
  }

  function formData() {
    const form = $("#trip-form");
    return Object.fromEntries(new FormData(form).entries());
  }

  function validate(trip) {
    const errors = [];
    if (!trip.destination || !trip.origin) errors.push("Add a destination and departure city.");
    if (!trip.startDate || !trip.endDate) errors.push("Add both travel dates.");
    if (trip.startDate && trip.endDate && trip.endDate < trip.startDate) errors.push("The end date must be on or after the start date.");
    if (!Number(trip.budget) || Number(trip.budget) <= 0) errors.push("Enter a positive total budget.");
    if (!trip.interests) errors.push("Add at least one interest so the plan can be personalized.");
    return errors;
  }

  function daysBetween(start, end) {
    const a = new Date(start + "T00:00:00");
    const b = new Date(end + "T00:00:00");
    return Math.max(1, Math.round((b - a) / 86400000) + 1);
  }

  function sampleOptions(trip) {
    const budget = Number(trip.budget);
    return [
      { provider: "Duffel test mode", category: "Flight", name: "Northstar Air test flight", price: Math.round(Math.min(budget * 0.38, 620)), detail: "Made-up flight data for safe building and testing." },
      { provider: "SerpApi saved result", category: "Lodging", name: "Harbor District Hotel", price: Math.round(Math.min(budget * 0.34, 540)), detail: "Saved comparison result; verify live availability before purchase." },
      { provider: "Google Places API sample", category: "Activity", name: "Neighborhood food walk", price: 85, detail: "Public place data used to shape a realistic day." },
      { provider: "Google Places API sample", category: "Activity", name: "Museum and waterfront afternoon", price: 42, detail: "Public place data; timing remains an estimate." },
    ];
  }

  function buildDraft(trip, options) {
    const days = daysBetween(trip.startDate, trip.endDate);
    const total = options.reduce((sum, option) => sum + Number(option.price || 0), 0);
    const overBudget = total > Number(trip.budget);
    const activities = options.filter((option) => option.category === "Activity");
    const rows = [];
    for (let index = 0; index < Math.min(days, 3); index += 1) {
      const activity = activities[index % activities.length];
      rows.push({ day: "Day " + (index + 1), title: index === 0 ? "Arrive and settle in" : activity.name, detail: index === 0 ? trip.transport + " arrival, " + trip.lodging.toLowerCase() + ", and a flexible evening." : activity.detail });
    }
    return { total, overBudget, days, rows, reviewed: false };
  }

  async function requestLivePlan(trip) {
    if (!config.publishableKey || !config.supabaseUrl) return null;
    if (!session) throw new Error("Live mode requires the team test traveler to sign in first.");
    const endpoint = config.supabaseUrl.replace(/\/$/, "") + "/functions/v1/" + (config.agentFunction || "agent");
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: config.publishableKey, Authorization: "Bearer " + session.access_token },
      body: JSON.stringify({ action: "plan", trip, dry_run: false }),
    });
    if (!response.ok) throw new Error("The live planning function returned " + response.status + ".");
    return response.json();
  }

  async function runPlanner(trip) {
    const errors = validate(trip);
    if (errors.length) {
      showAlert(errors.join(" "));
      return;
    }
    showAlert("");
    setText("#plan-status", "Researching...");
    try {
      const live = await requestLivePlan(trip);
      if (live && live.itinerary) {
        state.trip = trip;
        state.options = live.options || [];
        state.draft = live.itinerary;
        state.status = live.status || "held";
        state.lastRunAt = new Date().toISOString();
      } else {
        state.trip = trip;
        state.options = sampleOptions(trip);
        state.draft = buildDraft(trip, state.options);
        state.status = "held";
        state.lastRunAt = new Date().toISOString();
      }
      state.refreshCount = 0;
      saveState();
      render();
    } catch (error) {
      showAlert(error.message + " The demo plan remains available locally.");
      state.trip = trip;
      state.options = sampleOptions(trip);
      state.draft = buildDraft(trip, state.options);
      state.status = "held";
      state.lastRunAt = new Date().toISOString();
      saveState();
      render();
    }
  }

  function fillSample() {
    const sample = { destination: "Vancouver", origin: "Seattle", startDate: "2027-06-12", endDate: "2027-06-15", travelers: "2", budget: "1800", transport: "Flight", lodging: "Central hotel", interests: "food, museums, neighborhoods", constraints: "Keep one afternoon flexible." };
    const form = $("#trip-form");
    Object.entries(sample).forEach(([key, value]) => { if (form.elements[key]) form.elements[key].value = value; });
    showAlert("Sample trip loaded. Review the fields, then create the draft.");
  }

  function render() {
    const hasPlan = Boolean(state.trip && state.draft);
    const badge = $("#mode-badge");
    if (config.publishableKey) { badge.textContent = "Connected mode"; badge.className = "badge badge-live"; }
    setText("#budget-stat", hasPlan ? money(state.draft.total) : "$0");
    const status = $("#plan-status");
    status.textContent = hasPlan ? ({ held: "Needs review", approved: "Approved", changes_requested: "Changes requested" }[state.status] || state.status) : "Waiting for trip";
    status.className = "status-pill " + (state.status === "approved" ? "status-approved" : state.status === "held" ? "status-held" : state.status === "changes_requested" ? "status-changes" : "");
    renderItinerary(hasPlan);
    renderSources(hasPlan);
    renderMemory();
    $("#refresh-button").disabled = !hasPlan;
    $("#review-actions").hidden = !hasPlan || state.status === "approved";
  }

  async function setupAuth() {
    const panel = $("#auth-panel");
    if (!config.publishableKey || !config.supabaseUrl || !window.supabase) return;
    panel.hidden = false;
    supabaseClient = window.supabase.createClient(config.supabaseUrl, config.publishableKey);
    const current = await supabaseClient.auth.getSession();
    session = current.data.session;
    updateAuthState();
    $("#auth-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const email = $("#auth-email").value;
      const password = $("#auth-password").value;
      const result = await supabaseClient.auth.signInWithPassword({ email, password });
      if (result.error) { showAlert("Sign-in failed: " + result.error.message); return; }
      session = result.data.session;
      updateAuthState();
      showAlert("Signed in as the test traveler. Live saves are enabled.");
    });
  }

  function updateAuthState() {
    setText("#auth-state", session ? "Signed in. Live records will use this traveler’s private rows." : "Sign in with the team test traveler to save live records.");
  }

  function renderItinerary(hasPlan) {
    const node = $("#itinerary-content");
    while (node.firstChild) node.removeChild(node.firstChild);
    if (!hasPlan) {
      const icon = document.createElement("span"); icon.className = "empty-icon"; icon.textContent = "✦";
      const title = document.createElement("h3"); title.textContent = "Your plan will appear here";
      const copy = document.createElement("p"); copy.textContent = "Enter a trip request to compare options and see the evidence behind the draft.";
      node.append(icon, title, copy); return;
    }
    const draft = state.draft;
    const wrapper = document.createElement("div"); wrapper.className = "itinerary-card";
    const summary = document.createElement("div"); summary.className = "trip-summary";
    [["Route", state.trip.origin + " to " + state.trip.destination], ["Dates", state.trip.startDate + " to " + state.trip.endDate], ["Estimate", money(draft.total)], ["Budget", money(state.trip.budget)]].forEach(([label, value]) => { const item = document.createElement("div"); const small = document.createElement("span"); small.textContent = label; const strong = document.createElement("strong"); strong.textContent = value; item.append(small, strong); summary.append(item); });
    wrapper.append(summary);
    (draft.rows || []).forEach((row) => { const day = document.createElement("div"); day.className = "day-row"; const label = document.createElement("span"); label.className = "day-label"; label.textContent = row.day; const content = document.createElement("div"); const title = document.createElement("strong"); title.textContent = row.title; const detail = document.createElement("p"); detail.textContent = row.detail; content.append(title, detail); day.append(label, content); wrapper.append(day); });
    if (draft.overBudget) { const warning = document.createElement("p"); warning.className = "alert"; warning.textContent = "This draft is above the stated budget and is held for traveler approval."; wrapper.append(warning); }
    node.append(wrapper);
  }

  function renderSources(hasPlan) {
    const list = $("#source-list");
    while (list.firstChild) list.removeChild(list.firstChild);
    if (!hasPlan) { const text = document.createElement("span"); text.className = "muted"; text.textContent = "No sources checked yet."; list.append(text); return; }
    state.options.forEach((option) => { const row = document.createElement("div"); row.className = "source-row"; const name = document.createElement("strong"); name.textContent = option.provider + " · " + option.category; const detail = document.createElement("span"); detail.textContent = option.name + " · " + money(option.price); row.append(name, detail); list.append(row); });
  }

  function renderMemory() {
    const copy = $("#memory-copy");
    if (!state.lastRunAt) { copy.textContent = "No previous trip is saved in this browser yet."; return; }
    copy.textContent = "Loaded the last saved trip and its review state from this browser on " + new Date(state.lastRunAt).toLocaleString() + ".";
  }

  $("#trip-form").addEventListener("submit", (event) => { event.preventDefault(); runPlanner(formData()); });
  $("#sample-button").addEventListener("click", fillSample);
  $("#approve-button").addEventListener("click", () => { state.status = "approved"; state.approvedAt = new Date().toISOString(); saveState(); showAlert("Approved. TripSync saved the traveler decision; it did not book or pay."); render(); });
  $("#changes-button").addEventListener("click", () => { state.status = "changes_requested"; saveState(); showAlert("Changes requested. The draft remains visible and no outside action was taken."); render(); });
  $("#refresh-button").addEventListener("click", () => { state.refreshCount = Number(state.refreshCount || 0) + 1; state.options = sampleOptions(state.trip); state.draft = buildDraft(state.trip, state.options); state.lastSkillRun = "refresh-travel-options"; state.lastRunAt = new Date().toISOString(); saveState(); showAlert("Saved results refreshed using the refresh-travel-options Skill rules; the plan is held for review again."); render(); });
  $("#reset-button").addEventListener("click", () => { window.localStorage.removeItem(storageKey); window.location.reload(); });
  render();
  setupAuth();
})();
