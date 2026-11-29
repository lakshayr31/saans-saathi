# Challenge 6 submission checklist

Use this before spending an attempt in the Hack2skill form. The exact logged-in guide takes precedence if it adds fields or clarifies the event page. The [live demo](https://saans-saathi-promptwars-2026.marvelousray1.chatgpt.site) and [public code](https://github.com/lakshayr31/saans-saathi) are ready; owner-published materials and the form remain separate steps.

- [x] Repository is public and anonymous visitors can read it.
- [x] Repository has only the `main` branch and is under 10 MB (0.23 MB source at the verified check).
- [x] README explains the vertical, approach, logic, assumptions, setup, and live URL.
- [x] `npm run check` passed with 46 tests, and the live app loaded in an anonymous browser.
- [x] The live app showed an OpenAQ Delhi station reading and a Gemini-generated answer.
- [ ] Complete live walkthrough: provider/time and observed-versus-modeled states, city search, optional precise location, Today checklist, selected Plan path, and compact Ask fallback.
- [ ] On mobile, the PM2.5 chip appears only for a fresh local value and includes a station/model source label; Today task titles start with actions.
- [ ] Today progress counts checked tasks only, persists for the current IST day in the browser, and is never presented as measured air, health, or emissions impact.
- [ ] Plan selection is clearly a session choice; **Copy this path** includes steps and source context, not a saved or verified outcome.
- [ ] Symptom/medication questions show safety guidance without an AI or air-data citation; 429 limits show a friendly retry message.
- [ ] Personal pollution-dose questions give deterministic limitation text; a spent Gemini budget shows labeled rule-based guidance.
- [ ] Chosen-city lookup uses the provider city ID; a modified name or coordinate is not accepted as the canonical result.
- [ ] A generated answer is described as guidance with an input-data citation, not as independently verified advice.
- [x] Both provider keys are configured as Sites Secrets; no values are committed.
- [x] README documents the per-instance city-query cache, public route budgets, and OpenAQ/Open-Meteo/Gemini call budgets as best effort rather than global guarantees.
- [ ] LinkedIn narrative is published by the owner and its URL is ready.
- [ ] Screen recording shows the live app and its actual data, and its URL is ready.
- [ ] Four form fields are collected: deployed app URL, public GitHub URL, LinkedIn URL, screen-recording URL.
- [ ] Verify the logged-in organizer guide for the conflicting Antigravity/blog wording.

The organizer states a maximum of three submission attempts; the final submitted score counts. Challenge 6 closes 29 November 2026 at 11:59 p.m. IST according to Hack2skill's official LinkedIn feed. Confirm the portal's current state before submitting.
