/** The HTML shell is useful even before the client script or air data loads. */
export function renderPage(clientJs: string, css: string): Response {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const safeCss = css.replace(/<\/style/gi, '<\\/style');
  const safeJs = clientJs.replace(/<\/script/gi, '<\\/script');

  return new Response(
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#10313b">
  <meta name="description" content="Location-aware air quality guidance for practical, lower-emission days in India.">
  <title>SaansSaathi — Make a better move today</title>
  <style nonce="${nonce}">${safeCss}</style>
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to main content</a>
  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="/" aria-label="SaansSaathi home">
        <span class="brand-mark" aria-hidden="true"><span></span><span></span></span>
        <span>saans<span class="brand-accent">saathi</span></span>
      </a>
      <nav class="main-nav" aria-label="Main navigation">
        <a class="nav-button is-active" data-view="today" href="#view-today" aria-current="location">Today</a>
        <a class="nav-button" data-view="plan" href="#view-plan">Plan</a>
        <a class="nav-button" data-view="ask" href="#view-ask">Ask</a>
      </nav>
      <button type="button" class="city-button btn btn-ghost" id="city-button" aria-haspopup="dialog" aria-controls="city-dialog">
        <span class="city-pin" aria-hidden="true">●</span>
        <span id="header-city">Choose a place</span>
      </button>
    </div>
  </header>

  <main id="main-content" class="workspace-shell">
    <div class="mobile-air-summary card" id="mobile-air-summary" aria-live="polite">
      <div><strong id="mobile-air-title">General guidance</strong><span id="mobile-air-source">Choose a place for local air information</span></div>
      <span id="mobile-air-metric" hidden></span>
      <button type="button" class="btn btn-ghost btn-sm" id="mobile-air-toggle" aria-controls="air-card" aria-expanded="false">Details</button>
    </div>
    <aside class="air-card card bg-base-100 border border-base-300" id="air-card" aria-live="polite" aria-busy="false" aria-label="Current air information">
      <div class="card-topline">
        <span class="status-pill badge" id="reading-kind">General guidance</span>
        <span class="card-topline-label" id="air-place-label">TODAY'S AIR</span>
      </div>
      <h2 id="air-headline">Make a plan for your place</h2>
      <p class="air-description" id="air-description">See what to change today, based on local air information.</p>
      <button type="button" class="btn btn-primary air-action" id="air-action-button">Find my place</button>
      <p class="source-line" id="source-line">No local reading yet.</p>
      <div class="reading-footer">
        <button type="button" class="btn btn-link btn-sm" id="retry-button" hidden>Try again</button>
      </div>
      <div id="about-data">
        <details id="data-details">
          <summary>See reading and limits</summary>
          <div class="metric-row" id="metrics" hidden></div>
          <p class="air-caution" id="air-caution">An outdoor reading cannot identify a safe hour or measure indoor air.</p>
          <div id="data-content"><p>Choose a place to see source details.</p></div>
        </details>
      </div>
    </aside>
    <div class="workspace-content">
    <section class="view today-view" id="view-today" aria-labelledby="today-heading">
      <div class="workspace-heading">
        <div>
          <h1 id="today-heading">Today</h1>
          <div class="source-summary">
            <p id="source-strip">General guidance · Choose a place for local air information</p>
            <span class="top-metric" id="top-metric" hidden></span>
          </div>
        </div>
        <div class="workspace-controls">
          <button type="button" class="btn btn-outline" id="choose-city-button">Choose a place</button>
        </div>
      </div>
      <button type="button" class="demo-place btn btn-primary btn-sm" id="demo-place-button">Try Bellandur</button>
      <p class="location-note" id="location-note">No account needed. If air data is unavailable, Open-Meteo may receive this lookup's coordinates and your IP.</p>
      <div class="today-path" id="today-path" hidden aria-live="polite"></div>

      <div class="daily-layout">
        <div class="task-panel card bg-base-100 border border-base-300">
          <div class="panel-head">
            <div><h2>Actions for today</h2><p id="task-context">General actions you can use now.</p></div>
            <strong id="task-progress-text" aria-live="polite">0 of 3 done</strong>
          </div>
          <div class="task-progress" id="task-progress" role="progressbar" aria-label="Actions completed today" aria-valuemin="0" aria-valuemax="3" aria-valuenow="0">
            <span id="task-progress-fill"></span>
          </div>
          <div class="task-list" id="advice-list">
            <article class="task-row"><div class="task-main"><div><h3 class="task-heading">Choose lower-traffic outdoor space</h3><p>Put longer outdoor activity away from busy roads when possible.</p></div></div></article>
            <article class="task-row"><div class="task-main"><div><h3 class="task-heading">Reduce indoor smoke</h3><p>Keep smoke and other particle sources out of living spaces.</p></div></div></article>
            <article class="task-row"><div class="task-main"><div><h3 class="task-heading">Choose a lower-emission trip</h3><p>For a suitable trip, compare shared travel with driving alone.</p></div></div></article>
          </div>
          <div class="action-output" id="outdoor-output" hidden aria-live="polite" tabindex="-1"></div>
          <div class="action-output" id="room-reset" hidden>
            <div class="action-output-head"><strong>Room reset in progress</strong><span id="room-timer">2:00</span></div>
            <p>The timer helps you focus. It does not measure indoor air.</p>
            <label><input type="checkbox" id="room-smoke-step"> Check for smoke or incense and stop it if present</label>
            <label><input type="checkbox" id="room-filter-step"> Use a suitable HEPA cleaner if you have one</label>
            <p id="room-reset-status" role="status">Check only what you actually do.</p>
            <button type="button" class="text-button" id="room-reset-stop">Stop timer</button>
          </div>
          <div class="action-output" id="transit-output" hidden aria-live="polite"></div>
          <div class="task-outcome" id="task-outcome" hidden>
            <span aria-hidden="true">✓</span>
            <div><strong>Today's choices completed</strong><p>Three actions checked for this day.</p></div>
          </div>
          <p class="progress-note">Progress shows only actions checked here, not a measured change in air quality.</p>
        </div>

      </div>
    </section>

    <section class="view plan-view" id="view-plan" aria-labelledby="plan-heading">
      <div class="workspace-heading">
        <div>
          <h2 class="section-title" id="plan-heading">Plan</h2>
          <p id="plan-status">Start with these general paths. Choose a place for local context.</p>
        </div>
      </div>
      <div class="plan-workspace">
        <div class="plan-main card bg-base-100 border border-base-300">
          <h3>What matters most today?</h3>
          <div class="goal-switch" id="plan-goals" role="group" aria-label="Choose a plan goal">
            <button type="button" class="btn btn-outline" data-goal="lowerExposure" aria-pressed="false">Reduce exposure</button>
            <button type="button" class="btn btn-outline" data-goal="lowerEmissions" aria-pressed="false">Lower emissions</button>
            <button type="button" class="btn btn-outline" data-goal="balanced" aria-pressed="false">Balance both</button>
          </div>
          <div class="selected-plan" id="selected-plan" aria-live="polite">
            <h3>Reduce exposure</h3>
            <ol><li>Keep optional outdoor activity flexible.</li><li>Choose a route away from heavy traffic when possible.</li><li>Reduce particle sources indoors.</li></ol>
            <p>Choose a place to see the source behind this path.</p>
          </div>
        </div>
        <details class="preference-panel card bg-base-100 border border-base-300">
          <summary>Adjust my plan <span>Optional</span></summary>
          <div class="preference-fields">
            <p>Your choices stay in this browser.</p>
            <label for="travel-mode">How do you usually travel?</label>
            <select class="select select-bordered" id="travel-mode">
              <option value="">Choose if helpful</option>
              <option value="walk">Walk</option>
              <option value="cycle">Cycle</option>
              <option value="transit">Public transport</option>
              <option value="car">Car or taxi</option>
              <option value="mixed">A mix of these</option>
            </select>
            <label for="outdoor-time">How much time do you spend outside?</label>
            <select class="select select-bordered" id="outdoor-time">
              <option value="">Choose if helpful</option>
              <option value="little">A little</option>
              <option value="some">Some</option>
              <option value="a_lot">A lot</option>
            </select>
            <label class="check-label">
              <input class="checkbox checkbox-sm" type="checkbox" id="sensitive-household">
              <span>Someone at home is more sensitive to air pollution</span>
            </label>
            <label class="check-label">
              <input class="checkbox checkbox-sm" type="checkbox" id="indoor-concern">
              <span>I'm concerned about indoor air</span>
            </label>
          </div>
        </details>
      </div>
    </section>

    <section class="view ask-view" id="view-ask" aria-labelledby="ask-heading">
      <div class="workspace-heading">
        <div>
          <h2 class="section-title" id="ask-heading">Ask</h2>
          <p id="ask-context">Choose a place to use local air information in your answer.</p>
        </div>
      </div>
      <div class="ask-layout">
        <div class="ask-main">
          <div class="ask-city-gate" id="ask-city-gate">
            <p>Choose a place first so your answer can use local air information.</p>
            <button type="button" class="btn btn-outline" id="ask-choose-city">Choose a place</button>
          </div>
          <form class="card bg-base-100 border border-base-300" id="ask-form">
            <label for="question">Your question</label>
            <textarea class="textarea textarea-bordered" id="question" name="question" maxlength="500" rows="3" placeholder="Can we adjust our school run today?"></textarea>
            <div class="ask-form-footer">
              <span>Keep it practical. Leave out personal medical details.</span>
              <button type="submit" class="btn btn-primary" id="ask-button" disabled>Get an answer</button>
            </div>
            <p class="ask-privacy">For AI answers, we send your question, selected location and optional choices to Google Gemini. Avoid personal details.</p>
          </form>
          <div class="ask-examples">
            <span>Try asking</span>
            <button type="button" class="example-question btn btn-outline btn-sm">How can we reduce pollution on a school run?</button>
            <button type="button" class="example-question btn btn-outline btn-sm">What can I do about indoor air today?</button>
            <button type="button" class="example-question btn btn-outline btn-sm">Is a shared trip a good option?</button>
          </div>
          <div class="answer-card" id="answer-card" aria-live="polite" tabindex="-1" hidden></div>
        </div>
      </div>
    </section>
    </div>
  </main>

  <footer class="site-footer">
    <div class="footer-inner">
      <span>saans<span class="brand-accent">saathi</span></span>
      <p>Air choices with visible sources.</p>
    </div>
  </footer>

  <dialog class="city-dialog" id="city-dialog" aria-labelledby="city-dialog-heading">
    <div class="dialog-head">
      <div>
        <p class="eyebrow">Find your place</p>
        <h2 id="city-dialog-heading">Choose a place in India</h2>
      </div>
      <button type="button" id="close-city-dialog" class="icon-button btn btn-circle btn-ghost" aria-label="Close city search">×</button>
    </div>
    <label for="city-search">Search city or neighborhood</label>
    <input class="input input-bordered" id="city-search" type="search" autocomplete="off" placeholder="Try Bellandur, Bengaluru">
    <button type="button" class="btn btn-ghost btn-sm dialog-location" id="precise-button">Use my location</button>
    <p class="dialog-help" id="city-search-status" aria-live="polite">Search across India. Results come from a live geocoding service.</p>
    <p class="dialog-attribution">City and neighborhood search: Open-Meteo and Photon · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a></p>
    <p class="dialog-attribution">If air data is unavailable, Open-Meteo may receive this place's coordinates and your IP.</p>
    <ul id="city-results" class="city-results" aria-label="City results"></ul>
  </dialog>
  <div class="live-status" id="live-status" role="status" aria-live="polite"></div>
  <script type="module" nonce="${nonce}">${safeJs}</script>
</body>
</html>`,
    {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin',
        'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self' https://air-quality-api.open-meteo.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      },
    },
  );
}
