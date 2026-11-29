# Security and privacy

SaansSaathi is a public, anonymous prototype. It does not create accounts or keep a persistent server-side location history. A short-lived in-memory air snapshot cache may temporarily hold a lookup coordinate.

- `OPENAQ_API_KEY` and `GEMINI_API_KEY` are configured as Sites Secrets for deployment. Never put their values in source files, browser code, screenshots, the hosting manifest, or Git history.
- The browser stores the selected city, optional preferences, checked action IDs/text, and selected Plan goal for the current IST day. Browser storage can be cleared by the visitor. The two-minute room-reset timer does not record a health or air-quality outcome.
- Precise location is requested only after the visitor chooses **Use my location**. The browser controls the permission prompt; the app receives coordinates only if permission is granted. It does not persist precise coordinates.
- Approximate city detection uses Cloudflare request metadata when available. The app labels this as approximate and offers an immediate city change.
- Chosen cities and neighborhoods are resolved by their geocoding-provider ID on the server; a modified browser name or coordinate is not treated as the canonical place. Photon neighborhood results are re-queried and matched by OpenStreetMap type and ID before coordinates are used.
- Public API routes validate coordinates, text length, and allowed preference values. A five-minute, 100-entry place-query cache combines identical in-flight searches across Open-Meteo cities and Photon neighborhoods. Chosen-place ID verification has its own bounded five-minute cache and in-flight coalescing; a separate bounded air-snapshot cache is short-lived. Generated text is rendered as text, not HTML.
- Public 60-second route budgets are 30 place searches, 12 air-context requests, and 6 Ask requests per IP when Cloudflare supplies `CF-Connecting-IP`, with larger instance-wide backstops. Without that header, only the instance-wide backstop applies. Per Worker instance, OpenAQ calls are capped at 50/minute and 1,800/hour, Open-Meteo air calls at 30/minute and 300/hour, Photon search/verification at 20/minute and 300/hour, and Gemini calls at 5/minute and 100/day. Public-route limits return a friendly HTTP 429; a spent Gemini budget produces labeled rule-based guidance. These in-memory counters are best effort, not shared across instances and not a robust global guarantee. Photon’s public demo service has fair-use expectations and no guaranteed availability or freshness.
- Air-quality readings can be delayed or missing. The interface shows provider, sample time, and observed versus modeled status. It never invents a current reading.
- A generated answer is guidance, not a verified medical or environmental conclusion. Its citation shows which data informed the prompt, not proof that every sentence is correct.
- Symptom and medication questions receive deterministic safety guidance without a provider or model call or an air-data citation. A generated medication instruction is discarded in favor of rule-based guidance. This does not replace clinical care.
- Exact personal pollution-dose questions receive deterministic limitation text rather than a Gemini answer. An outdoor snapshot can be cited as context, but it cannot measure an individual's dose.
- The outdoor note copies a task and current source/place/time only when the reading is fresh; otherwise it identifies itself as general guidance. The transit action opens a Google Maps search using a chosen place label or “near me,” without app coordinates. The ride invitation contains no route or emissions claim. Clipboard denial leaves the outdoor note selectable in the page.

## Reporting a vulnerability

Please open a GitHub issue without including credentials or private information. For a secret exposure, revoke the key at the provider first and contact the repository owner privately through GitHub.
