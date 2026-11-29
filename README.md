# SaansSaathi

**PromptWars Virtual, Challenge 6: Urban Air Quality Assistant**

[Live public demo](https://saans-saathi-promptwars-2026.marvelousray1.chatgpt.site) · [Public GitHub repository](https://github.com/lakshayr31/saans-saathi)

SaansSaathi is a one-page daily task workspace for a family making choices on a polluted day. It turns a current, source-labelled air snapshot into a plain-language decision and actions someone can use immediately. No sign-up or questionnaire is required.

## The problem and approach

Air-quality numbers alone do not tell a parent what to do about a commute, an outdoor errand, or an indoor routine. Generic AI text can sound specific while using old or invented data. SaansSaathi combines a provider response, its sample time, and explicit decision rules in two sections on one page:

- **Ask, first:** example questions fill the input for review. An answer appears as numbered steps using the selected location and source as context. If the model is unavailable, a clearly marked rule-based answer remains usable. Symptom and medication questions receive deterministic safety guidance without an air-data or model call. A data citation identifies the input, not independent verification of generated text.
- **Today:** a plain-language air decision stays visible in a desktop card or compact mobile strip. The desktop card shows source type and sample time; the mobile strip shows source type, with time, particle values, and limits under **See reading and limits**. Three numbered action cards let a visitor prepare a family note, start a two-minute room reset, or open a public-transport search. A shared-ride invitation is also available. An optional **Adjust my plan with AI** panel generates three steps for a selected goal and household choices; if Gemini is unavailable, it labels the built-in plan. The done count tracks checked tasks in this browser, not cleaner air, lower exposure, or emissions saved.

The task list includes indoor-air and travel choices, and an action can be shared. The transit link opens a Google Maps search, not a promised route. The app does not invent collective participation or numerical emissions savings.

## First-use workflow

1. Open the page. Ask examples and three Today actions appear while the app checks for an approximate Indian city. No sign-up or questionnaire is needed.
2. If a city is found, its current context loads automatically. Otherwise, use the one-click **Try Bellandur** live example or search for any Indian city or neighborhood. The example resolves a real geocoder result; no place coordinates or air values are bundled. Chosen results are verified again by provider ID. **Use my location** is optional and may trigger a browser permission prompt.
3. Read the air decision, then click **Prepare a family note** to reveal a short message addressed to someone else, with the selected place and real source. Copying is a separate choice. The room reset, transport search, shared-ride invite, AI plan, and Ask are available on the same page.

Approximate geolocation can be wrong, particularly with VPNs. The city name is visible and can always be changed. A local preview has no Cloudflare geolocation metadata, so choose a city there.

## Data honesty

The app tries [OpenAQ v3](https://docs.openaq.org/resources/latest) for nearby station measurements when `OPENAQ_API_KEY` is configured. OpenAQ reports pollutant concentrations; it does **not** directly provide India's CPCB AQI. If a fresh nearby measurement is unavailable, the app uses [Open-Meteo's CAMS air-quality model](https://open-meteo.com/en/docs/air-quality-api) and labels the result **modeled estimate**. If the Worker returns an unavailable context with no reading, such as after a provider outage or upstream limit, the browser can request this keyless model directly for the selected or allowed place. An HTTP 429 from the app's own route remains a wait-and-retry response. Open-Meteo's `us_aqi` is a **US-scale, modeled AQI**, never an Indian AQI or a station observation. Station coverage and model precision vary by place. Each usable reading shows its source and sample time; stale or failed data is not presented as current.

For an observed station reading, the app applies its own **precaution heuristic** when the latest PM2.5 is at least 60 µg/m³ or PM10 is at least 100 µg/m³. This selects more cautious action wording. It is not a CPCB AQI category, a health threshold, or a claim about personal exposure.

Advice is intentionally conservative: one current reading cannot prove a future “safe hour,” indoor air is not automatically cleaner, and houseplants are not a substitute for particulate filtration. These boundaries follow [WHO personal-intervention guidance](https://www.who.int/news-room/questions-and-answers/item/air-pollution-personal-interventions-and-risk-communication) and [EPA air-cleaner guidance](https://www.epa.gov/indoor-air-quality-iaq/guide-air-cleaners-home). The app is informational and does not diagnose or replace medical care.

If a visitor asks for their exact personal pollution dose, Ask gives a deterministic limitation: one outdoor snapshot cannot calculate individual exposure. It may cite the air snapshot as context but does not send that question to Gemini.

## How the solution works

The browser and API use one `AirContext` contract. The server validates a location and verifies chosen places by their provider ID: [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api) for cities and [Photon](https://photon.komoot.io/) for neighborhood results based on [OpenStreetMap](https://www.openstreetmap.org/copyright). Search queries both providers when the name has at least three characters, so coverage depends on their data and availability. The Worker queries a measured source first when configured, then falls back to a labeled model estimate. When that route returns an unavailable context without a reading, the browser may fetch the same model directly and clearly label it. A short, bounded in-memory air-snapshot cache reduces repeat Worker calls without replacing the provider's sample time. Today, the optional AI plan, and the source panel show the active context. Ask independently fetches server-side context; if its request is limited or unavailable, its answer can remain general even while Today shows a browser-fetched model estimate. The generative endpoints never trust an AQI supplied by the browser.

Place search keeps up to 100 public queries for five minutes in each Worker instance and combines simultaneous identical searches. Chosen-place verification by provider ID has a separate bounded five-minute cache and also combines identical in-flight lookups. Air snapshots use a separate bounded two-minute cache; unavailable results are cached briefly. None of these caches changes the sample time or creates a durable user history.

Precise coordinates are sent only after the visitor chooses the browser's location action. When direct model fallback runs, the browser sends the selected, approximate, or permission-granted precise coordinates to Open-Meteo; Open-Meteo also receives the browser IP as part of the request. No provider key is needed or sent by the browser. The app does not create accounts or keep persistent server-side location histories. The browser stores the selected city, optional preferences, checked action IDs/text, and selected plan goal for the current IST day. Checked progress and the plan choice do not store coordinates or past-day history.

## Run locally

Requires Node.js 22 or newer and npm.

```bash
npm ci
cp .env.example .env
npm run dev
```

Open `http://localhost:8787`. Add the optional keys to your **local** `.env` file to exercise observed data and generated answers. Without keys, the real modeled-data path and grounded rule-based Ask fallback still work. Never commit `.env`.

```bash
npm run check
```

`check` runs TypeScript validation, automated tests, the deployable Worker build, and a submission-source size check. `npm run build` writes `dist/server/index.js` and copies the Sites hosting manifest into `dist/.openai/hosting.json`. The `dist` and `node_modules` directories are ignored by Git.

The interface uses [daisyUI](https://daisyui.com/) components on [Tailwind CSS](https://tailwindcss.com/). The build compiles these into the self-contained Worker response, so visitors do not need a third-party CSS request.

## Configuration and deployment

| Server setting | Purpose | Required? |
| --- | --- | --- |
| `OPENAQ_API_KEY` | Nearby measured station concentrations | Optional; model estimate is the fallback |
| `GEMINI_API_KEY` | Generated guidance using source data as context | Optional for local exploration; required to demonstrate live GenAI answers |
| `GEMINI_MODEL` | Model override | Optional; defaults to `gemini-3.5-flash-lite` |

The [public Sites deployment](https://saans-saathi-promptwars-2026.marvelousray1.chatgpt.site) is live and was checked in an anonymous browser. That check displayed an OpenAQ station reading for Delhi and a Gemini-generated answer; other places may use a labelled model estimate or have unavailable data. `OPENAQ_API_KEY` and `GEMINI_API_KEY` are configured as **Sites Secrets**; values are never placed in browser JavaScript, the hosting manifest, or the repository. This repository includes `.openai/hosting.json` for its Sites deployment.

### Request limits

The public API uses 60-second, best-effort counters **within each Worker instance**:

| Route | Per IP when `CF-Connecting-IP` is available | Instance-wide backstop |
| --- | ---: | ---: |
| City search | 30 | 600 |
| Air context, including first load | 12 | 240 |
| Ask | 6 | 120 |
| AI plan | 3 | 90 |

Without the Cloudflare IP header, only the instance-wide backstop applies. Worker outbound calls are also limited per instance: OpenAQ to 50/minute and 1,800/hour, Open-Meteo air data to 30/minute and 300/hour, Photon search/verification to 20/minute and 300/hour, and Gemini to 5/minute and 100/day. A public-route limit returns HTTP 429 with a wait-and-retry message; the direct browser fallback does not bypass that limit. A direct model request after a successful but unavailable app response is subject to Open-Meteo availability and provider limits, rather than these Worker outbound counters. When the Gemini budget is exhausted, Ask returns labeled rule-based guidance. These counters are **not shared across instances** and are not a global abuse-prevention guarantee. Photon’s public demo service has no guaranteed availability or freshness; caching and caps reduce our load but do not reserve capacity.

## Project map

| Path | Responsibility |
| --- | --- |
| `src/shared/` | Contracts, freshness checks, advice and plan decisions |
| `src/server/` | HTTP routes, city and air providers, grounded Ask and AI plan endpoints, page response |
| `src/client/` | Accessible one-page Ask and Today sections, source card and action outcomes |
| `scripts/` | Deterministic build, local preview, submission-size check |
| `tests/` | Data, fallback and user-decision behavior |

## Assumptions and limits

- The intended persona is a family making urban winter-smog decisions in India; the product works with India-wide city search and available coordinates, while station coverage varies.
- A six-hour freshness threshold distinguishes nearby station data from stale readings. A modeled estimate is labelled and not passed off as observed. The short cache reduces repeat calls; it does not make an older provider sample newer.
- Travel comparisons are qualitative unless the visitor supplies enough real trip detail. The app does not claim an exact route, exposure reduction, or carbon saving.
- A model can still err. Generated text uses actual source context and is visibly labeled as guidance; its data citation does not verify every statement. Important actions remain available without it.
- Today's completion count records checked tasks only. It is not an air-quality, health, or emissions impact metric; choosing an AI plan goal stores the goal only for the current IST day in this browser. The room-reset countdown is a task aid and does not automatically mark a task done.
- Symptom and medication questions return safety guidance rather than a personalized medical assessment. A model answer that tries to give medication instructions is replaced by the rule-based fallback.
- Open-Meteo's free noncommercial access and attribution terms apply to this prototype. Photon is a public demo geocoder backed by OpenStreetMap and carries attribution and fair-use expectations; its search may be unavailable or incomplete. Review provider terms and capacity before any commercial deployment.

## Submission materials

See [submission checklist](docs/SUBMISSION_CHECKLIST.md), [demo script](docs/DEMO_SCRIPT.md), [LinkedIn draft](docs/LINKEDIN_DRAFT.md), [security notes](SECURITY.md), and [accessibility checklist](ACCESSIBILITY.md). The repository should be public, contain only `main`, and remain under 10 MB before submission. The organizer's three-attempt rule applies to the **submission form**; the final score counts.
