import { DEFAULT_PREFERENCES, type Advice, type AirContext, type City, type ContextPayload, type PlanGenerationResponse, type PlanOption, type Preferences } from '../shared/contracts';
import { buildAdvice } from '../shared/advice';
import { buildPlan } from '../shared/plan';
import { renderToday, renderProgress } from './today';
import { copySelectedPlan, generatePlan, renderPlan } from './plan';
import { renderData } from './data';
import { renderAskContext, submitQuestion } from './ask';
import { findCity, chooseCity } from './city';
import { currentIndiaDay, dailyKey, readDailyCompletion, readPreferences, readSelectedGoal, saveDailyCompletion, savePreferences, saveSelectedGoal } from './storage';
import { shareAction } from './share';
import { buildOutdoorNoteParts, copyOutdoorNote, shareRideInvite } from './actionOutcomes';
import { fetchBrowserModel } from './browserModel';

let preferences: Preferences = { ...DEFAULT_PREFERENCES };
let payload: ContextPayload | null = null;
let activeCity: City | null = null;
let contextController: AbortController | null = null;
let announceTimer = 0;
let indiaDay = currentIndiaDay();
let completed = new Set<string>();
let selectedGoal: PlanOption['goal'] = 'lowerExposure';
let generatedPlan: PlanGenerationResponse | null = null;
let planController: AbortController | null = null;
let roomTimer = 0;
let outcomeGeneration = 0;

const GENERAL_CONTEXT: AirContext = {
  city: null,
  reading: null,
  status: 'general',
  fetchedAt: new Date(0).toISOString(),
  reason: null,
};

/** Wire the first-use flow, optional preferences, search, and question form. */
export function initApp(): void {
  preferences = readPreferences();
  completed = readDailyCompletion(indiaDay);
  const savedGoal = readSelectedGoal(indiaDay);
  if (savedGoal) selectedGoal = savedGoal;
  renderDaily(GENERAL_CONTEXT, buildAdvice(GENERAL_CONTEXT, preferences));
  renderPlan(buildPlan(GENERAL_CONTEXT, preferences), GENERAL_CONTEXT, selectedGoal);
  renderAskContext(GENERAL_CONTEXT);
  renderData(GENERAL_CONTEXT);
  syncPreferenceControls();
  bindNavigation();
  bindCityPicker();
  bindDemoPlace();
  bindPreciseLocation();
  bindReadingControls();
  bindPreferences();
  bindTaskChecklist();
  bindActionOutcomes();
  bindPlanSelection();
  bindPlanGeneration();
  bindAsk();
  bindSharing();
  void loadContext(readSavedCity());
}

function bindNavigation(): void {
  document.querySelectorAll<HTMLAnchorElement>('.main-nav [data-view]').forEach((link) => {
    link.addEventListener('click', () => {
      const view = link.dataset.view;
      if (view !== 'today' && view !== 'ask') return;
      setActiveNav(view);
      const heading = document.getElementById(`${view}-heading`) as HTMLElement;
      heading.setAttribute('tabindex', '-1');
      window.setTimeout(() => heading.focus({ preventScroll: true }), 50);
    });
  });
  const observer = new IntersectionObserver((entries) => {
    const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    const view = visible?.target.id.replace('view-', '');
    if (view === 'today' || view === 'ask') setActiveNav(view);
  }, { rootMargin: '-12% 0px -55% 0px', threshold: [0, .25, .5] });
  for (const view of ['ask', 'today']) observer.observe(document.getElementById(`view-${view}`) as HTMLElement);
}

function setActiveNav(view: 'today' | 'ask'): void {
  document.querySelectorAll<HTMLAnchorElement>('.main-nav [data-view]').forEach((link) => {
    const active = link.dataset.view === view;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
}

function openCityDialog(): void {
  const dialog = document.getElementById('city-dialog') as HTMLDialogElement;
  if (!dialog.open) dialog.showModal();
  (document.getElementById('city-search') as HTMLInputElement).focus();
}

function bindCityPicker(): void {
  const dialog = document.getElementById('city-dialog') as HTMLDialogElement;
  const search = document.getElementById('city-search') as HTMLInputElement;
  const results = document.getElementById('city-results') as HTMLUListElement;
  const searchStatus = document.getElementById('city-search-status') as HTMLElement;
  for (const id of ['city-button', 'choose-city-button', 'ask-choose-city']) {
    (document.getElementById(id) as HTMLButtonElement).addEventListener('click', openCityDialog);
  }
  (document.getElementById('close-city-dialog') as HTMLButtonElement).addEventListener('click', () => dialog.close());

  let searchTimer = 0;
  let searchController: AbortController | null = null;
  search.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchController?.abort();
    results.replaceChildren();
    const query = search.value.trim();
    if (query.length < 2) {
      searchStatus.textContent = 'Type at least two letters to search places across India.';
      return;
    }
    searchStatus.textContent = 'Searching cities…';
    searchTimer = window.setTimeout(async () => {
      const controller = new AbortController();
      searchController = controller;
      try {
        const cities = await findCity(query, controller.signal);
        if (controller.signal.aborted || search.value.trim() !== query) return;
        searchStatus.textContent = cities.length
          ? `${cities.length} matching places. Choose one to load its air data.`
          : 'No matching place found. Try a nearby area or different spelling.';
        renderCityResults(cities, results, dialog);
      } catch (error) {
        if (controller.signal.aborted) return;
        searchStatus.textContent = error instanceof Error && error.message === 'rate-limited'
          ? 'City search is busy. Wait a moment, then try again.'
          : 'City search is temporarily unavailable. Please try again.';
      }
    }, 260);
  });
}

/** Resolve the example through the live geocoder, never from bundled coordinates. */
function bindDemoPlace(): void {
  const button = document.getElementById('demo-place-button') as HTMLButtonElement;
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = 'Finding Bellandur…';
    try {
      const cities = await findCity('Bellandur', new AbortController().signal);
      const bellandur = cities.find((city) => /karnataka/i.test(city.region) && /bellandur/i.test(`${city.name} ${city.region}`));
      if (!bellandur) throw new Error('Example place unavailable');
      await chooseCity(bellandur, loadContext);
      (document.getElementById('view-today') as HTMLElement).scrollIntoView({ block: 'start' });
    } catch {
      openCityDialog();
      const search = document.getElementById('city-search') as HTMLInputElement;
      search.value = 'Bellandur';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      announce('Choose the Bellandur result in Karnataka.');
    } finally {
      button.disabled = false;
      button.textContent = 'Try Bellandur';
    }
  });
}

function renderCityResults(cities: City[], results: HTMLUListElement, dialog: HTMLDialogElement): void {
  for (const city of cities) {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    const name = document.createElement('strong');
    name.textContent = city.name;
    const region = document.createElement('small');
    region.textContent = city.region || 'India';
    button.append(name, region);
    button.addEventListener('click', async () => {
      dialog.close();
      await chooseCity({ ...city, provenance: 'chosen' }, loadContext);
      if (activeCity?.id !== city.id) {
        announce('That city could not be verified. Search again or try a nearby place.');
      } else if (payload?.context.status === 'ready') {
        announce(`Showing current air information for ${activeCity.name}.`);
      } else if (payload?.context.reason?.includes('busy')) {
        announce(payload.context.reason);
      } else {
        announce(`Local air information for ${activeCity.name} is unavailable. General actions are shown.`);
      }
    });
    row.append(button);
    results.append(row);
  }
}

function bindPreciseLocation(): void {
  (document.getElementById('precise-button') as HTMLButtonElement).addEventListener('click', () => {
    if (!navigator.geolocation) {
      announce('This browser cannot share your location. Search for your place instead.');
      return;
    }
    announce('Requesting your location. It is used for this lookup, not stored in this browser.');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          announce('Your location could not be read. Search for a city instead.');
          return;
        }
        (document.getElementById('city-dialog') as HTMLDialogElement).close();
        void loadContext({ id: 'precise-current-location', name: 'Your location', region: '', latitude, longitude, provenance: 'precise' });
      },
      (error) => {
        announce(error.code === error.PERMISSION_DENIED
          ? 'Location access was declined. You can still search for a city.'
          : 'Your location could not be found. Search for a city instead.');
      },
      { enableHighAccuracy: false, maximumAge: 5 * 60_000, timeout: 12_000 },
    );
  });
}

function bindReadingControls(): void {
  (document.getElementById('air-action-button') as HTMLButtonElement).addEventListener('click', () => {
    if (!activeCity) {
      (document.getElementById('demo-place-button') as HTMLButtonElement).click();
      return;
    }
    (document.querySelector('[data-outcome="outdoor"]') as HTMLButtonElement)?.click();
  });
  const mobileToggle = document.getElementById('mobile-air-toggle') as HTMLButtonElement;
  mobileToggle.addEventListener('click', () => {
    const card = document.getElementById('air-card') as HTMLElement;
    const open = !card.classList.contains('is-mobile-open');
    card.classList.toggle('is-mobile-open', open);
    mobileToggle.setAttribute('aria-expanded', String(open));
    mobileToggle.textContent = open ? 'Hide details' : 'Details';
    if (open) {
      card.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        block: 'start',
      });
    }
  });
  (document.getElementById('retry-button') as HTMLButtonElement).addEventListener('click', () => { void loadContext(activeCity); });
}

function bindPreferences(): void {
  for (const id of ['travel-mode', 'outdoor-time', 'sensitive-household', 'indoor-concern']) {
    document.getElementById(id)?.addEventListener('change', () => {
      preferences = readPreferenceControls();
      savePreferences(preferences);
      invalidateGeneratedPlan();
      if (!payload) return;
      const advice = buildAdvice(payload.context, preferences);
      const plan = buildPlan(payload.context, preferences);
      payload = { ...payload, advice, plan };
      clearContextOutcomes();
      renderDaily(payload.context, advice);
      renderPlan(plan, payload.context, selectedGoal);
      (document.getElementById('answer-card') as HTMLElement).hidden = true;
    });
  }
}

function bindTaskChecklist(): void {
  (document.getElementById('advice-list') as HTMLElement).addEventListener('change', (event) => {
    const checkbox = event.target as HTMLInputElement;
    if (checkbox.type !== 'checkbox' || !checkbox.dataset.taskKey || !payload) return;
    const date = ensureCurrentDay();
    if (!checkbox.dataset.taskKey.startsWith(`${date}:`)) {
      renderDaily(payload.context, payload.advice);
      return;
    }
    if (checkbox.checked) completed.add(checkbox.dataset.taskKey);
    else completed.delete(checkbox.dataset.taskKey);
    saveDailyCompletion(date, completed);
    const row = checkbox.closest<HTMLElement>('.task-row');
    row?.classList.toggle('is-done', checkbox.checked);
    row?.classList.toggle('just-completed', checkbox.checked);
    renderProgress(payload.advice, completed, date, true);
    const visible = payload.advice.slice(0, 3);
    const done = visible.filter((item) => completed.has(dailyKey(item, date))).length;
    announce(`${done} of ${visible.length} actions checked for today.`);
  });
}

function bindActionOutcomes(): void {
  (document.getElementById('advice-list') as HTMLElement).addEventListener('click', async (event) => {
    const control = (event.target as HTMLElement).closest<HTMLElement>('[data-outcome]');
    if (!control || !payload) return;
    const outcome = control.dataset.outcome;
    if (outcome === 'outdoor') {
      const advice = payload.advice.find((item) => item.id === 'exposure');
      if (!advice) return;
      showOutdoorOutcome(advice, payload.context);
    } else if (outcome === 'indoor') {
      startRoomReset();
    } else if (outcome === 'transit') {
      showTransitOutcome('Transit search opened in Google Maps. Choose a stop or route there; SaansSaathi has not checked a route.');
    } else if (outcome === 'ride') {
      const generation = outcomeGeneration;
      const message = await shareRideInvite(payload.context);
      if (generation === outcomeGeneration) showTransitOutcome(message);
    }
  });
  (document.getElementById('room-reset-stop') as HTMLButtonElement).addEventListener('click', () => {
    window.clearInterval(roomTimer);
    (document.getElementById('room-reset-status') as HTMLElement).textContent = 'Timer stopped. Mark only the steps you actually did.';
  });
  for (const id of ['room-smoke-step', 'room-filter-step']) {
    (document.getElementById(id) as HTMLInputElement).addEventListener('change', updateRoomStepStatus);
  }
}

function showOutdoorOutcome(advice: Advice, context: AirContext): void {
  const panel = document.getElementById('outdoor-output') as HTMLElement;
  const heading = document.createElement('strong');
  heading.textContent = 'Ready to send';
  const { message, provenance, evidenceUrl } = buildOutdoorNoteParts(advice, context, preferences);
  const note = document.createElement('blockquote');
  note.textContent = message;
  const source = document.createElement('small');
  source.textContent = provenance;
  const guidance = document.createElement('a');
  guidance.href = evidenceUrl;
  guidance.target = '_blank';
  guidance.rel = 'noopener noreferrer';
  guidance.textContent = 'Guidance source';
  panel.replaceChildren(heading, note, source, guidance, createOutdoorCopyButton(advice, context));
  panel.hidden = false;
  panel.scrollIntoView({ block: 'start' });
  announce('Your family note is ready.');
}

function createOutdoorCopyButton(advice: Advice, context: AirContext): HTMLButtonElement {
  const generation = outcomeGeneration;
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'btn btn-outline btn-sm';
  copy.textContent = 'Copy message';
  copy.addEventListener('click', () => {
    void copyOutdoorNote(advice, context, preferences).then((result) => {
      if (generation !== outcomeGeneration) return;
      copy.textContent = result.ok ? 'Copied ✓' : 'Copy unavailable';
      announce(result.ok ? 'Message copied.' : 'Copy unavailable in this browser.');
    });
  });
  return copy;
}

function updateRoomStepStatus(): void {
  const done = ['room-smoke-step', 'room-filter-step']
    .filter((step) => (document.getElementById(step) as HTMLInputElement).checked).length;
  (document.getElementById('room-reset-status') as HTMLElement).textContent = `${done} of 2 room steps checked. This does not measure indoor air.`;
}

function startRoomReset(): void {
  window.clearInterval(roomTimer);
  for (const id of ['room-smoke-step', 'room-filter-step']) {
    (document.getElementById(id) as HTMLInputElement).checked = false;
  }
  const panel = document.getElementById('room-reset') as HTMLElement;
  const clock = document.getElementById('room-timer') as HTMLElement;
  const status = document.getElementById('room-reset-status') as HTMLElement;
  const deadline = performance.now() + 120_000;
  panel.hidden = false;
  status.textContent = 'Check only what you actually do.';
  const tick = () => {
    const remaining = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
    clock.textContent = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
    if (remaining === 0) {
      window.clearInterval(roomTimer);
      status.textContent = 'Two minutes elapsed. Mark only the steps you actually did.';
    }
  };
  tick();
  roomTimer = window.setInterval(tick, 250);
  panel.scrollIntoView({ block: 'nearest' });
  announce('Room reset timer started. No action is marked done automatically.');
}

function showTransitOutcome(message: string): void {
  const panel = document.getElementById('transit-output') as HTMLElement;
  panel.textContent = message;
  panel.hidden = false;
  announce(message);
}

function bindPlanSelection(): void {
  (document.getElementById('plan-goals') as HTMLElement).addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-goal]');
    const goal = button?.dataset.goal;
    if (goal !== 'lowerExposure' && goal !== 'lowerEmissions' && goal !== 'balanced') return;
    selectedGoal = goal;
    saveSelectedGoal(ensureCurrentDay(), goal);
    invalidateGeneratedPlan();
    const context = payload?.context ?? GENERAL_CONTEXT;
    renderPlan(payload?.plan ?? buildPlan(context, preferences), context, selectedGoal);
  });
  (document.getElementById('selected-plan') as HTMLElement).addEventListener('click', (event) => {
    if (!(event.target as HTMLElement).closest('[data-copy-plan]')) return;
    const context = payload?.context ?? GENERAL_CONTEXT;
    const options = payload?.plan ?? buildPlan(context, preferences);
    const selected = generatedPlan?.plan.goal === selectedGoal
      ? generatedPlan.plan : options.find((option) => option.goal === selectedGoal);
    if (selected) void copySelectedPlan(selected, context).then(announce);
  });
}

/** Discard a tailored plan when its place, goal or household choices change. */
function invalidateGeneratedPlan(): void {
  planController?.abort();
  planController = null;
  generatedPlan = null;
  const button = document.getElementById('generate-plan-button') as HTMLButtonElement;
  button.disabled = false;
  button.textContent = 'Generate with AI';
  (document.getElementById('plan-generation-status') as HTMLElement).textContent = '';
  (document.getElementById('selected-plan') as HTMLElement).hidden = true;
}

/** Ask for a tailored plan only on an explicit button click. */
function bindPlanGeneration(): void {
  const button = document.getElementById('generate-plan-button') as HTMLButtonElement;
  const status = document.getElementById('plan-generation-status') as HTMLElement;
  button.addEventListener('click', () => { void requestTailoredPlan(button, status); });
}

async function requestTailoredPlan(button: HTMLButtonElement, status: HTMLElement): Promise<void> {
  if (!activeCity) {
    openCityDialog();
    status.textContent = 'Choose a place, then generate your plan.';
    return;
  }
  planController?.abort();
  const controller = new AbortController();
  planController = controller;
  button.disabled = true;
  button.textContent = 'Generating…';
  status.textContent = 'Tailoring your three steps…';
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  try {
    const result = await generatePlan(activeCity, preferences, selectedGoal, controller.signal);
    if (!controller.signal.aborted) showTailoredPlan(result, status);
  } catch (error) {
    if (planController === controller) status.textContent = planRequestError(error, controller.signal.aborted);
  } finally {
    window.clearTimeout(timeout);
    if (planController === controller) {
      planController = null;
      button.disabled = false;
      button.textContent = 'Generate with AI';
    }
  }
}

function showTailoredPlan(result: PlanGenerationResponse, status: HTMLElement): void {
  generatedPlan = result;
  const context = payload?.context ?? GENERAL_CONTEXT;
  renderPlan(payload?.plan ?? buildPlan(context, preferences), context, selectedGoal, result);
  status.textContent = result.generatedBy === 'ai' ? 'AI plan ready.' : 'AI is unavailable. Built-in steps are ready.';
  (document.getElementById('selected-plan') as HTMLElement).scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start',
  });
}

function planRequestError(error: unknown, timedOut: boolean): string {
  if (timedOut) return 'This is taking too long. Try again.';
  if (error instanceof Error && error.message === 'rate-limited') return 'Plan requests are busy. Try again in a minute.';
  return 'Could not generate a new plan. Try again.';
}

function ensureCurrentDay(): string {
  const current = currentIndiaDay();
  if (current !== indiaDay) {
    indiaDay = current;
    completed = readDailyCompletion(current);
    const savedGoal = readSelectedGoal(current);
    selectedGoal = savedGoal ?? 'lowerExposure';
    invalidateGeneratedPlan();
  }
  return indiaDay;
}

function renderDaily(context: AirContext, advice: Advice[]): void {
  renderToday(context, advice, preferences, completed, ensureCurrentDay());
}

function bindAsk(): void {
  (document.getElementById('ask-form') as HTMLFormElement).addEventListener('submit', (event) => {
    event.preventDefault();
    const question = (document.getElementById('question') as HTMLTextAreaElement).value;
    void submitQuestion(question, activeCity, preferences);
  });
  document.querySelectorAll<HTMLButtonElement>('.example-question').forEach((button) => {
    button.addEventListener('click', () => {
      const question = document.getElementById('question') as HTMLTextAreaElement;
      question.value = button.textContent?.trim() ?? '';
      question.focus();
      announce('Question added. Edit it or get an answer.');
    });
  });
}

function bindSharing(): void {
  (document.getElementById('advice-list') as HTMLElement).addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-share-index]');
    if (!button || !payload) return;
    const item = payload.advice[Number(button.dataset.shareIndex)];
    if (item) void shareAction(item, payload.context).then(announce);
  });
}

function readSavedCity(): City | null {
  try {
    const raw = JSON.parse(localStorage.getItem('saanssaathi-city') ?? 'null') as Partial<City> | null;
    if (raw && typeof raw.name === 'string' && typeof raw.id === 'string' && typeof raw.region === 'string'
      && typeof raw.latitude === 'number' && Number.isFinite(raw.latitude)
      && typeof raw.longitude === 'number' && Number.isFinite(raw.longitude)
      && raw.provenance !== 'precise') {
      return { id: raw.id, name: raw.name, region: raw.region, latitude: raw.latitude, longitude: raw.longitude, provenance: 'chosen' };
    }
  } catch {
    // A malformed or unavailable browser store does not block first value.
  }
  return null;
}

/** Fetch one canonical context and update every consumer together. */
export async function loadContext(city: City | null): Promise<void> {
  contextController?.abort();
  const controller = new AbortController();
  contextController = controller;
  clearContextOutcomes();
  const airCard = document.getElementById('air-card') as HTMLElement;
  airCard.setAttribute('aria-busy', 'true');
  (document.getElementById('answer-card') as HTMLElement).hidden = true;
  (document.getElementById('source-line') as HTMLElement).textContent = 'Checking current air information…';
  (document.getElementById('source-strip') as HTMLElement).textContent = 'Checking current air information…';
  (document.getElementById('top-metric') as HTMLElement).hidden = true;
  (document.getElementById('mobile-air-source') as HTMLElement).textContent = 'Checking current air information…';
  (document.getElementById('mobile-air-metric') as HTMLElement).hidden = true;
  let locationRejected = false;
  let rateLimited = false;
  try {
    const response = await fetch(contextEndpoint(city), { signal: controller.signal });
    if (!response.ok) {
      locationRejected = response.status === 400;
      rateLimited = response.status === 429;
      throw new Error(`Air request failed: ${response.status}`);
    }
    const next = await response.json() as ContextPayload;
    if (!next.context || !Array.isArray(next.advice) || !Array.isArray(next.plan)) throw new Error('Invalid air response');
    if (controller.signal.aborted) return;
    const serverContext = next.context;
    if (serverContext.status === 'unavailable' && !serverContext.reading && serverContext.city) {
      const reading = await fetchBrowserModel(serverContext.city, controller.signal);
      if (controller.signal.aborted) return;
      if (reading) {
        applyContext({
          ...serverContext,
          reading,
          status: 'ready',
          fetchedAt: new Date().toISOString(),
          reason: 'The app data route had no current reading. This browser fetched a CAMS model estimate directly from Open-Meteo.',
        }, { browserModelOnly: true });
        return;
      }
    }
    applyContext(serverContext);
  } catch {
    if (controller.signal.aborted) return;
    if (locationRejected && city?.provenance === 'chosen') {
      try { localStorage.removeItem('saanssaathi-city'); } catch { /* Storage is optional. */ }
    }
    const context: AirContext = {
      city: locationRejected ? null : city,
      reading: null,
      status: locationRejected ? 'general' : 'unavailable',
      fetchedAt: new Date().toISOString(),
      reason: locationRejected
        ? 'This location could not be verified in India. Please choose a place.'
        : rateLimited
          ? 'Air data is busy. Wait a moment, then try again.'
          : 'The data service could not be reached.',
    };
    applyContext(context);
  } finally {
    if (contextController === controller) airCard.setAttribute('aria-busy', 'false');
  }
}

/** Hide notes created for an earlier place or set of choices. */
function clearContextOutcomes(): void {
  outcomeGeneration += 1;
  for (const id of ['outdoor-output', 'transit-output']) {
    const panel = document.getElementById(id) as HTMLElement;
    panel.hidden = true;
    panel.replaceChildren();
  }
}

function contextEndpoint(city: City | null): URL {
  const endpoint = new URL(city ? '/api/context' : '/api/bootstrap', location.origin);
  if (!city) return endpoint;
  endpoint.searchParams.set('origin', city.provenance);
  if (city.provenance === 'chosen') {
    endpoint.searchParams.set('id', city.id);
  } else {
    endpoint.searchParams.set('lat', String(city.latitude));
    endpoint.searchParams.set('lon', String(city.longitude));
  }
  return endpoint;
}

function applyContext(context: AirContext, options: { browserModelOnly?: boolean } = {}): void {
  invalidateGeneratedPlan();
  activeCity = context.city;
  payload = {
    context,
    advice: buildAdvice(context, preferences),
    plan: buildPlan(context, preferences),
  };
  syncAskCityGate(activeCity);
  renderDaily(context, payload.advice);
  renderPlan(payload.plan, context, selectedGoal);
  renderAskContext(context, options.browserModelOnly);
  renderData(context);
  (document.getElementById('header-city') as HTMLElement).textContent = activeCity?.name ?? 'Choose a place';
  (document.getElementById('choose-city-button') as HTMLButtonElement).textContent = activeCity ? 'Change place' : 'Choose a place';
  (document.getElementById('demo-place-button') as HTMLButtonElement).hidden = activeCity !== null;
  (document.getElementById('location-note') as HTMLElement).textContent = locationNote(activeCity, Boolean(options.browserModelOnly));
}

function locationNote(city: City | null, browserModelOnly: boolean): string {
  if (browserModelOnly) return 'Model estimate from Open-Meteo. It received the lookup coordinates and your IP; no location history is kept here.';
  if (city?.provenance === 'precise') return 'Using your coordinates. If air data is unavailable, Open-Meteo may receive them and your IP.';
  if (city?.provenance === 'inferred') return 'Approximate location. Change if wrong. If needed, Open-Meteo receives lookup coordinates and your IP.';
  if (city) return 'Place selected. If needed, Open-Meteo receives lookup coordinates and your IP.';
  return 'No account or questionnaire needed.';
}

function syncAskCityGate(city: City | null): void {
  (document.getElementById('ask-city-gate') as HTMLElement).hidden = city !== null;
  (document.getElementById('ask-button') as HTMLButtonElement).disabled = city === null;
}

function syncPreferenceControls(): void {
  (document.getElementById('travel-mode') as HTMLSelectElement).value = preferences.travelMode ?? '';
  (document.getElementById('outdoor-time') as HTMLSelectElement).value = preferences.outdoorTime ?? '';
  (document.getElementById('sensitive-household') as HTMLInputElement).checked = preferences.sensitiveHousehold;
  (document.getElementById('indoor-concern') as HTMLInputElement).checked = preferences.indoorConcern;
}

function readPreferenceControls(): Preferences {
  return {
    travelMode: ((document.getElementById('travel-mode') as HTMLSelectElement).value || null) as Preferences['travelMode'],
    outdoorTime: ((document.getElementById('outdoor-time') as HTMLSelectElement).value || null) as Preferences['outdoorTime'],
    sensitiveHousehold: (document.getElementById('sensitive-household') as HTMLInputElement).checked,
    indoorConcern: (document.getElementById('indoor-concern') as HTMLInputElement).checked,
  };
}

function announce(message: string): void {
  const status = document.getElementById('live-status') as HTMLElement;
  status.textContent = message;
  status.classList.add('is-visible');
  window.clearTimeout(announceTimer);
  announceTimer = window.setTimeout(() => status.classList.remove('is-visible'), 4500);
}

initApp();
