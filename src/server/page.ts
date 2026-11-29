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
      <button type="button" class="city-button" id="city-button" aria-haspopup="dialog" aria-controls="city-dialog">
        <span class="city-pin" aria-hidden="true">●</span>
        <span id="header-city">Choose a place</span>
      </button>
    </div>
  </header>

  <main id="main-content" class="workspace-shell">
    <div class="mobile-air-summary" id="mobile-air-summary" aria-live="polite">
      <div><strong id="mobile-air-title">General guidance</strong><span id="mobile-air-source">Choose a place for local air information</span></div>
      <span id="mobile-air-metric" hidden></span>
      <button type="button" id="mobile-air-toggle" aria-controls="air-card" aria-expanded="false">Air details</button>
    </div>
    <aside class="air-card" id="air-card" aria-live="polite" aria-busy="false" aria-label="Current air information">
      <div class="card-topline">
        <span class="status-pill" id="reading-kind">General guidance</span>
        <span class="card-topline-label">AIR CONTEXT</span>
      </div>
      <h2 id="air-headline">Start with useful steps</h2>
      <p class="air-description" id="air-description">Choose a place for local information</p>
      <div class="metric-row" id="metrics" hidden></div>
      <p class="source-line" id="source-line">No local reading is shown yet.</p>
      <p class="air-caution" id="air-caution">A single outdoor reading cannot identify a safe hour or measure your indoor air.</p>
      <div class="reading-footer">
        <button type="button" class="inline-link" id="reading-data-button">Source and limits</button>
        <button type="button" class="inline-link" id="retry-button" hidden>Try again</button>
      </div>
      <div id="about-data">
        <details id="data-details">
          <summary>How this reading works</summary>
          <div id="data-content"><p>Choose a place to see source details.</p></div>
        </details>
      </div>
    </aside>
    <div class="workspace-content">
    <section class="view today-view" id="view-today" aria-labelledby="today-heading">
      <div class="workspace-heading">
        <div>
          <p class="eyebrow">YOUR DAILY PLAN</p>
          <h1 id="today-heading">Today</h1>
          <div class="source-summary">
            <p id="source-strip">General guidance · Choose a place for local air information</p>
            <span class="top-metric" id="top-metric" hidden></span>
          </div>
        </div>
        <div class="workspace-controls">
          <button type="button" class="secondary-button" id="choose-city-button">Choose a place</button>
          <button type="button" class="text-button" id="precise-button">Use my location</button>
        </div>
      </div>
      <p class="location-note" id="location-note">No account needed. If air data is unavailable, Open-Meteo may receive this lookup's coordinates and your IP.</p>
      <div class="today-path" id="today-path" hidden aria-live="polite"></div>

      <div class="daily-layout">
        <div class="task-panel">
          <div class="panel-head">
            <div><h2>Actions for today</h2><p id="task-context">General actions you can use now.</p></div>
            <strong id="task-progress-text" aria-live="polite">0 of 3 done</strong>
          </div>
          <div class="task-progress" id="task-progress" role="progressbar" aria-label="Actions completed today" aria-valuemin="0" aria-valuemax="3" aria-valuenow="0">
            <span id="task-progress-fill"></span>
          </div>
          <div class="task-list" id="advice-list">
            <article class="task-row"><div class="task-main"><input type="checkbox" id="starter-task-1"><div><label for="starter-task-1">Choose lower-traffic outdoor space</label><p>Put longer outdoor activity away from busy roads when possible.</p></div></div></article>
            <article class="task-row"><div class="task-main"><input type="checkbox" id="starter-task-2"><div><label for="starter-task-2">Reduce indoor smoke</label><p>Keep smoke and other particle sources out of living spaces.</p></div></div></article>
            <article class="task-row"><div class="task-main"><input type="checkbox" id="starter-task-3"><div><label for="starter-task-3">Choose a lower-emission trip</label><p>For a suitable trip, compare shared travel with driving alone.</p></div></div></article>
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
          <p class="eyebrow">CHOOSE A PATH</p>
          <h2 class="section-title" id="plan-heading">Plan</h2>
          <p id="plan-status">Start with these general paths. Choose a place for local context.</p>
        </div>
      </div>
      <div class="plan-workspace">
        <div class="plan-main">
          <h2>What matters most today?</h2>
          <div class="goal-switch" id="plan-goals" role="group" aria-label="Choose a plan goal">
            <button type="button" data-goal="lowerExposure" aria-pressed="false">Reduce exposure</button>
            <button type="button" data-goal="lowerEmissions" aria-pressed="false">Lower emissions</button>
            <button type="button" data-goal="balanced" aria-pressed="false">Balance both</button>
          </div>
          <div class="selected-plan" id="selected-plan" aria-live="polite">
            <h3>Reduce exposure</h3>
            <ol><li>Keep optional outdoor activity flexible.</li><li>Choose a route away from heavy traffic when possible.</li><li>Reduce particle sources indoors.</li></ol>
            <p>Choose a place to see the source behind this path.</p>
          </div>
        </div>
        <aside class="preference-panel">
          <h2>Make it yours <span>Optional</span></h2>
          <p>Your choices stay in this browser.</p>
          <label for="travel-mode">How do you usually travel?</label>
          <select id="travel-mode">
            <option value="">Choose if helpful</option>
            <option value="walk">Walk</option>
            <option value="cycle">Cycle</option>
            <option value="transit">Public transport</option>
            <option value="car">Car or taxi</option>
            <option value="mixed">A mix of these</option>
          </select>
          <label for="outdoor-time">How much time do you spend outside?</label>
          <select id="outdoor-time">
            <option value="">Choose if helpful</option>
            <option value="little">A little</option>
            <option value="some">Some</option>
            <option value="a_lot">A lot</option>
          </select>
          <label class="check-label">
            <input type="checkbox" id="sensitive-household">
            <span>Someone at home is more sensitive to air pollution</span>
          </label>
          <label class="check-label">
            <input type="checkbox" id="indoor-concern">
            <span>I'm concerned about indoor air</span>
          </label>
        </aside>
      </div>
    </section>

    <section class="view ask-view" id="view-ask" aria-labelledby="ask-heading">
      <div class="workspace-heading">
        <div>
          <p class="eyebrow">A PRACTICAL FOLLOW-UP</p>
          <h2 class="section-title" id="ask-heading">Ask</h2>
          <p id="ask-context">Choose a place to use local air information in your answer.</p>
        </div>
      </div>
      <div class="ask-layout">
        <div class="ask-main">
          <div class="ask-city-gate" id="ask-city-gate">
            <p>Choose a place first so your answer can use local air information.</p>
            <button type="button" class="secondary-button" id="ask-choose-city">Choose a place</button>
          </div>
          <form id="ask-form">
            <label for="question">Your question</label>
            <textarea id="question" name="question" maxlength="500" rows="3" placeholder="Can we adjust our school run today?"></textarea>
            <div class="ask-form-footer">
              <span>Keep it practical. Leave out personal medical details.</span>
              <button type="submit" class="primary-button" id="ask-button" disabled>Ask SaansSaathi</button>
            </div>
            <p class="ask-privacy">For AI answers, we send your question, selected location and optional choices to Google Gemini. Avoid personal details.</p>
          </form>
          <div class="answer-card" id="answer-card" aria-live="polite" tabindex="-1" hidden></div>
        </div>
        <aside class="ask-examples">
          <h2>Try a question</h2>
          <button type="button" class="example-question">How can we reduce pollution on a school run?</button>
          <button type="button" class="example-question">What can I do about indoor air today?</button>
          <button type="button" class="example-question">Is a shared trip a good option?</button>
          <p>Guidance only. For symptoms, speak with a clinician.</p>
        </aside>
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
      <button type="button" id="close-city-dialog" class="icon-button" aria-label="Close city search">×</button>
    </div>
    <label for="city-search">Search city or neighborhood</label>
    <input id="city-search" type="search" autocomplete="off" placeholder="Try Bellandur, Bengaluru">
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
