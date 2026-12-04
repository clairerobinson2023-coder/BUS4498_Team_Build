# BUS4498_Team_Build
# About the Agentic System

**BUS 4498 Team Build**

> **Problem to be solved**: Travelers often spend several hours planning a trip because they must repeatedly compare flights, hotels, transportation options, attractions, restaurant choices, and overall costs across multiple websites and apps. Plans can also become outdated when prices, availability, or personal preferences change. As a rough baseline, a traveler may spend 5–10 hours manually researching and organizing a single trip before finalizing an itinerary. The proposed system would reduce this planning burden by automatically gathering trip requirements, comparing available options, organizing them into an itinerary, tracking the budget, and recommending adjustments when conditions or preferences change.

## Team Charter

### Team Name

TripSync

### Team Members

- Claire Robinson
- Afreen Hossain


### System Name

TripSync Travel Planning Agent
### System Goal
The goal of the TripSync Travel Planning Agent is to reduce the time and effort required to plan a trip by automatically creating and updating a personalized travel itinerary based on the traveler’s destination, dates, budget, transportation needs, lodging preferences, interests, and scheduling constraints. The system will compare available options, organize selected activities into a realistic schedule, monitor the estimated total cost, identify conflicts or changes, and recommend adjustments that keep the trip aligned with the traveler’s preferences and budget.

### Who Is Better Off When This Works?

Travelers are better off when the system works because they can spend less time manually researching and coordinating trip details while receiving a more organized, personalized, and budget-conscious travel plan.

## Final build

The working frontend is in `my_first_agent/docs/` and is deployed by `.github/workflows/pages.yml` on every push to `main` after the repository’s Pages source is set to **GitHub Actions** in Settings → Pages. The Supabase runtime is represented by `supabase/migrations/20261203_tripsync_runtime.sql` and `supabase/functions/agent/index.ts`.

The recurring Skill is `my_first_agent/agent/skills/refresh-travel-options/SKILL.md`. It reuses current option snapshots before calling SerpApi, Duffel test mode, Google Places API, or TripSync sample data. See `my_first_agent/HANDOFF.md` for the public test steps, five normal cases, and three edge cases.

The product-brief interaction layer is `my_first_agent/docs/brief-app.js`. It adds the traveler dashboard, five category cards, freshness and daily-limit messaging, comparable option cards with source evidence, shortlist actions, dry-run previews, pause/resume controls, delete confirmation, and responsive accessibility-focused behavior. Sample and test results stay visibly labeled when provider credentials are not configured.
