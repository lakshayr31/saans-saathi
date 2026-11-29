import { DEFAULT_PREFERENCES, type Advice, type AirContext, type City, type ContextPayload, type Preferences } from '../shared/contracts';
import { buildAdvice } from '../shared/advice';
import { buildPlan } from '../shared/plan';
import { renderToday, renderProgress } from './today';
import { copySelectedPlan, renderPlan } from './plan';
import { renderData } from './data';
import { renderAskContext, submitQuestion } from './ask';
import { findCity, chooseCity } from './city';
import { currentIndiaDay, dailyKey, readDailyCompletion, readPreferences, saveDailyCompletion, savePreferences } from './storage';
import { shareAction } from './share';

let preferences: Preferences = { ...DEFAULT_PREFERENCES };
let payload: ContextPayload | null = null;
let activeCity: City | null = null;
let contextController: AbortController | null = null;
let announceTimer = 0;
let indiaDay = currentIndiaDay();
let completed = new Set<string>();
let selectedGoal: 'lowerExposure' | 'lowerEmissions' | 'balanced' = 'lowerExposure';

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
  renderDaily(GENERAL_CONTEXT, buildAdvice(GENERAL_CONTEXT, preferences));
  renderPlan(buildPlan(GENERAL_CONTEXT, preferences), GENERAL_CONTEXT, selectedGoal);
  renderAskContext(GENERAL_CONTEXT);
  renderData(GENERAL_CONTEXT);
  syncPreferenceControls();
  bindNavigation();
  bindCityPicker();
  bindPreciseLocation();
  bindReadingControls();
  bindPreferences();
  bindTaskChecklist();
  bindPlanSelection();
  bindAsk();
  bindSharing();
  void loadContext(readSavedCity());
}

function bindNavigation(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
    button.addEventListener('click', () => showView(button.dataset.view as 'today' | 'plan' | 'ask'));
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
      searchStatus.textContent = 'Type at least two letters to search cities across India.';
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
          : 'No matching city found. Try a nearby town or different spelling.';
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
      announce('This browser cannot share your location. Search for your city instead.');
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
  (document.getElementById('reading-data-button') as HTMLButtonElement).addEventListener('click', () => {
    const details = document.getElementById('data-details') as HTMLDetailsElement;
    details.open = true;
    details.scrollIntoView({ behavior: 'smooth', block: 'center' });
    details.querySelector('summary')?.focus();
  });
  (document.getElementById('retry-button') as HTMLButtonElement).addEventListener('click', () => { void loadContext(activeCity); });
}

function bindPreferences(): void {
  for (const id of ['travel-mode', 'outdoor-time', 'sensitive-household', 'indoor-concern']) {
    document.getElementById(id)?.addEventListener('change', () => {
      preferences = readPreferenceControls();
      savePreferences(preferences);
      if (!payload) return;
      const advice = buildAdvice(payload.context, preferences);
      const plan = buildPlan(payload.context, preferences);
      payload = { ...payload, advice, plan };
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

function bindPlanSelection(): void {
  (document.getElementById('plan-goals') as HTMLElement).addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-goal]');
    const goal = button?.dataset.goal;
    if (goal !== 'lowerExposure' && goal !== 'lowerEmissions' && goal !== 'balanced') return;
    selectedGoal = goal;
    const context = payload?.context ?? GENERAL_CONTEXT;
    renderPlan(payload?.plan ?? buildPlan(context, preferences), context, selectedGoal);
  });
  (document.getElementById('selected-plan') as HTMLElement).addEventListener('click', (event) => {
    if (!(event.target as HTMLElement).closest('[data-copy-plan]')) return;
    const context = payload?.context ?? GENERAL_CONTEXT;
    const options = payload?.plan ?? buildPlan(context, preferences);
    const selected = options.find((option) => option.goal === selectedGoal);
    if (selected) void copySelectedPlan(selected, context).then(announce);
  });
}

function ensureCurrentDay(): string {
  const current = currentIndiaDay();
  if (current !== indiaDay) {
    indiaDay = current;
    completed = readDailyCompletion(current);
  }
  return indiaDay;
}

function renderDaily(context: AirContext, advice: Advice[]): void {
  renderToday(context, advice, completed, ensureCurrentDay());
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
  const airCard = document.getElementById('air-card') as HTMLElement;
  airCard.setAttribute('aria-busy', 'true');
  (document.getElementById('answer-card') as HTMLElement).hidden = true;
  (document.getElementById('source-line') as HTMLElement).textContent = 'Checking current air information…';
  (document.getElementById('source-strip') as HTMLElement).textContent = 'Checking current air information…';
  (document.getElementById('top-metric') as HTMLElement).hidden = true;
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
    applyContext(next.context);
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
        ? 'This location could not be verified in India. Please choose a city.'
        : rateLimited
          ? 'Air data is busy. Wait a moment, then try again.'
          : 'The data service could not be reached.',
    };
    applyContext(context);
  } finally {
    if (contextController === controller) airCard.setAttribute('aria-busy', 'false');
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

function applyContext(context: AirContext): void {
  activeCity = context.city;
  payload = {
    context,
    advice: buildAdvice(context, preferences),
    plan: buildPlan(context, preferences),
  };
  syncAskCityGate(activeCity);
  renderDaily(context, payload.advice);
  renderPlan(payload.plan, context, selectedGoal);
  renderAskContext(context);
  renderData(context);
  (document.getElementById('header-city') as HTMLElement).textContent = activeCity?.name ?? 'Choose a city';
  (document.getElementById('choose-city-button') as HTMLButtonElement).textContent = activeCity ? 'Change city' : 'Choose a city';
  (document.getElementById('location-note') as HTMLElement).textContent = activeCity?.provenance === 'precise'
    ? 'Using your coordinates for this lookup. They are not stored in this browser.'
    : activeCity?.provenance === 'inferred'
      ? 'Approximate location. Change city if this is not right.'
      : activeCity ? 'City selected by you. No account needed.' : 'No account or questionnaire needed.';
}

function showView(view: 'today' | 'plan' | 'ask'): void {
  for (const name of ['today', 'plan', 'ask'] as const) {
    (document.getElementById(`view-${name}`) as HTMLElement).hidden = name !== view;
  }
  document.querySelectorAll<HTMLButtonElement>('.main-nav [data-view]').forEach((button) => {
    const selected = button.dataset.view === view;
    button.classList.toggle('is-active', selected);
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  const heading = document.getElementById(`${view}-heading`) as HTMLElement;
  heading.setAttribute('tabindex', '-1');
  heading.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'smooth' });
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
