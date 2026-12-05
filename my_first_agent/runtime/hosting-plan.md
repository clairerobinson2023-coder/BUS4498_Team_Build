# Hosting plan

Written in plain words with the BUS 4498 Agent Builder Kit. Our AI assistant turns it into a GitHub Pages website and a Supabase backend, following `runtime/hosting-rules.md`. Where this plan and our task specifications disagree, this plan wins.

## Our project

- GitHub repository: https://github.com/clairerobinson2023-coder/BUS4498_Team_Build
- Our agent’s folder: `my_first_agent` (our plans are in `my_first_agent/runtime/`)
- Supabase project: https://sccwjompjfgvenqyvuhs.supabase.co
- Owner of the repository and the Supabase project: Claire
- Teammate: Afreen, a collaborator on GitHub and a Developer in the Supabase organization
- We say “I’m working on it” and “pushed” in: iMessage. One of us works at a time.

## What our agent does

The TripSync Travel Planning Agent collects travelers’ preferences, compares flights, hotels, transportation, and activities, and creates a personalized itinerary within their budget. It also tracks estimated costs, identifies scheduling conflicts, and recommends adjustments when plans or preferences change.

## Our tasks

Use the tasks in our task specifications: `my_first_agent/agent/workflow-of-tasks.md` and `my_first_agent/agent/task-specs/`.

## Who can see or change what

Travelers can view and edit their own trip preferences, itineraries, and budgets. Only authorized users can access or modify shared trip plans, and the agent can recommend changes but requires user approval before finalizing bookings or major itinerary adjustments.

## External tools and applications

| # | Tool or application | What the agent uses it for | What it does with it | Most sensitive data it touches | How it connects |
|---|---|---|---|---|---|
| 1 | SerpApi | Reads Google Flights and Google Hotels results to compare flight and lodging options, prices, airlines, dates, and availability. The agent saves retrieved results so it does not repeat searches unnecessarily. | Reads from it | Public | An API key (in Supabase Secrets) |
| 2 | Duffel | Provides made-up flight options and prices in test mode for building and testing the agent without making real bookings. | Reads from it | Public | An API key (in Supabase Secrets) |
| 3 | Google Places API | Finds restaurants, attractions, locations, map links, ratings, and review counts for the traveler's destination. | Reads from it | Public | An API key (in Supabase Secrets) |
| 4 | Yelp Places API | Finds nearby restaurants and public review metadata as a second restaurant source. | Reads from it | Public | An API key (in Supabase Secrets) |
| 5 | Google Calendar | Adds traveler-approved planned activities and travel reservations to the traveler's calendar to help prevent scheduling conflicts. | Writes to it | Confidential | A sign-in (OAuth) |
| 6 | Google Sheets | Records estimated travel costs and organizes the traveler's budget for flights, lodging, transportation, and activities. | Writes to it | Confidential | A sign-in (OAuth) |

## Files people upload

None.
