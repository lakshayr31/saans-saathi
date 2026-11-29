import type { Advice, AirContext } from '../shared/contracts';
import { dailyKey } from './storage';
import { buildTransitSearchUrl } from './actionOutcomes';

/** Keep the source, visible tasks, and checked progress on one air context. */
export function renderToday(context: AirContext, advice: Advice[], completed: Set<string>, date: string, animate = false): void {
  renderReading(context);
  renderTaskList(context, advice, completed, date);
  renderProgress(advice, completed, date, animate);
}

function renderReading(context: AirContext): void {
  const kind = document.getElementById('reading-kind') as HTMLElement;
  const headline = document.getElementById('air-headline') as HTMLElement;
  const description = document.getElementById('air-description') as HTMLElement;
  const source = document.getElementById('source-line') as HTMLElement;
  const strip = document.getElementById('source-strip') as HTMLElement;
  const topMetric = document.getElementById('top-metric') as HTMLElement;
  const taskContext = document.getElementById('task-context') as HTMLElement;
  const caution = document.getElementById('air-caution') as HTMLElement;
  const retry = document.getElementById('retry-button') as HTMLButtonElement;
  const reading = context.reading;

  kind.className = 'status-pill';
  topMetric.hidden = true;
  retry.hidden = context.status !== 'unavailable';
  caution.textContent = 'A single outdoor reading cannot identify a safe hour or measure your indoor air.';

  if (reading && context.city) {
    const modeled = reading.kind === 'modeled';
    const place = context.city.provenance === 'precise' ? 'your location' : context.city.name;
    kind.textContent = modeled ? 'Model estimate' : 'Station measurement';
    kind.classList.add(modeled ? 'modeled' : 'observed');
    headline.textContent = `Air near ${place}`;
    description.textContent = modeled ? 'Regional air estimate' : 'Nearby monitor reading';
    source.textContent = `${reading.provider}${reading.station ? ` · ${reading.station}` : ''} · ${formatTime(reading.sampledAt)}${reading.stale ? ' · Older data' : ''}`;
    strip.textContent = `${place} · ${modeled ? 'Model estimate' : 'Station measurement'} · ${formatTime(reading.sampledAt)}`;
    if (context.status === 'ready' && !reading.stale && reading.pm25 !== null && Number.isFinite(reading.pm25)) {
      topMetric.textContent = `PM2.5 ${formatParticle(reading.pm25)} µg/m³ · ${modeled ? 'Model estimate' : 'Station measurement'}`;
      topMetric.hidden = false;
    }
    taskContext.textContent = `Suggested for ${place} using ${modeled ? 'a regional model estimate' : 'a nearby station reading'}.`;
  } else if (context.status === 'unavailable') {
    kind.textContent = 'Local data unavailable';
    kind.classList.add('unavailable');
    headline.textContent = 'Use the general steps today';
    description.textContent = 'No usable current local reading';
    source.textContent = context.reason ?? 'Try again or choose another city.';
    strip.textContent = context.reason?.includes('busy')
      ? context.reason
      : 'Local data unavailable · General actions below';
    taskContext.textContent = 'General actions while local air data is unavailable.';
  } else {
    kind.textContent = 'General guidance';
    headline.textContent = 'Start with useful steps';
    description.textContent = context.reason ?? 'Choose a place for local information';
    source.textContent = 'No local reading is shown yet.';
    strip.textContent = 'General guidance · Choose a place for local air information';
    taskContext.textContent = 'General actions you can use now.';
  }
  renderMetrics(context);
  renderMobileAirSummary(context);
}

/** Keep the sticky mobile summary on the same reading and timestamp as the full card. */
function renderMobileAirSummary(context: AirContext): void {
  const title = document.getElementById('mobile-air-title') as HTMLElement;
  const source = document.getElementById('mobile-air-source') as HTMLElement;
  const metric = document.getElementById('mobile-air-metric') as HTMLElement;
  const reading = context.reading;
  metric.hidden = true;
  if (reading && context.city) {
    title.textContent = context.city.provenance === 'precise' ? 'Your location' : context.city.name;
    source.textContent = `${reading.kind === 'observed' ? 'Station measurement' : 'Model estimate'} · ${reading.provider}${reading.station ? ` · ${reading.station}` : ''} · ${formatTime(reading.sampledAt)}${reading.stale ? ' · Older data' : ''}`;
    if (context.status === 'ready' && !reading.stale && reading.pm25 !== null && Number.isFinite(reading.pm25)) {
      metric.textContent = `PM2.5 ${formatParticle(reading.pm25)} µg/m³`;
      metric.hidden = false;
    }
  } else {
    title.textContent = context.status === 'unavailable' ? 'Local data unavailable' : 'General guidance';
    source.textContent = context.reason ?? 'Choose a place for local air information';
  }
}

function renderMetrics(context: AirContext): void {
  const metrics = document.getElementById('metrics') as HTMLElement;
  const reading = context.reading;
  metrics.replaceChildren();
  metrics.hidden = true;
  if (!reading || context.status !== 'ready') return;

  const values: Array<[string, string | null]> = [
    ['PM2.5 · µg/m³', reading.pm25 === null ? null : formatParticle(reading.pm25)],
    ['PM10 · µg/m³', reading.pm10 === null ? null : formatParticle(reading.pm10)],
    ['US AQI · model', reading.kind === 'modeled' && reading.usAqi !== null ? String(Math.round(reading.usAqi)) : null],
  ];
  for (const [label, value] of values) {
    if (value === null) continue;
    const item = document.createElement('div');
    item.className = 'metric';
    const number = document.createElement('strong');
    number.textContent = value;
    const caption = document.createElement('span');
    caption.textContent = label;
    item.append(number, caption);
    metrics.append(item);
  }
  metrics.hidden = metrics.childElementCount === 0;
}

function renderTaskList(context: AirContext, advice: Advice[], completed: Set<string>, date: string): void {
  const list = document.getElementById('advice-list') as HTMLElement;
  list.replaceChildren();
  for (const [index, item] of advice.slice(0, 3).entries()) {
    list.append(createTaskRow(item, context, index, completed.has(dailyKey(item, date)), date));
  }
}

function createTaskRow(item: Advice, context: AirContext, index: number, checked: boolean, date: string): HTMLElement {
  const row = document.createElement('article');
  row.className = `task-row${checked ? ' is-done' : ''}`;
  const main = document.createElement('div');
  main.className = 'task-main';
  const copy = document.createElement('div');
  const title = document.createElement('h3');
  title.className = 'task-heading';
  title.textContent = item.title;
  const action = document.createElement('p');
  action.textContent = item.action;
  copy.append(title, action);
  main.append(copy);
  const controls = createTaskActions(item, context, index, checked, date);
  row.append(main, controls, createTaskEvidence(item));
  return row;
}

function createTaskActions(item: Advice, context: AirContext, index: number, checked: boolean, date: string): HTMLElement {
  const controls = document.createElement('div');
  controls.className = 'task-actions';
  if (item.id === 'travel') {
    const transit = document.createElement('a');
    transit.className = 'primary-button task-primary';
    transit.href = buildTransitSearchUrl(context.city).href;
    transit.target = '_blank';
    transit.rel = 'noopener noreferrer';
    transit.dataset.outcome = 'transit';
    transit.textContent = context.city?.provenance === 'chosen' ? `Find transit in ${context.city.name}` : 'Find transit near me';
    controls.append(transit);
    const ride = document.createElement('button');
    ride.type = 'button';
    ride.className = 'text-button';
    ride.dataset.outcome = 'ride';
    ride.textContent = 'Ask to share a ride';
    controls.append(ride);
  } else {
    const outcome = document.createElement('button');
    outcome.type = 'button';
    outcome.className = 'primary-button task-primary';
    outcome.dataset.outcome = item.id === 'indoor' ? 'indoor' : 'outdoor';
    outcome.textContent = item.id === 'indoor' ? 'Start a 2-minute room reset' : "Copy today's outdoor plan";
    controls.append(outcome);
  }

  const doneLabel = document.createElement('label');
  doneLabel.className = 'task-done-label';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = `task-${index}`;
  checkbox.dataset.taskKey = dailyKey(item, date);
  checkbox.checked = checked;
  checkbox.setAttribute('aria-label', `Mark ${item.title} done`);
  doneLabel.append(checkbox, 'Mark done');
  controls.append(doneLabel);
  const share = document.createElement('button');
  share.type = 'button';
  share.className = 'task-share';
  share.dataset.shareIndex = String(index);
  share.textContent = 'Share';
  share.setAttribute('aria-label', `Share ${item.title}`);
  controls.append(share);
  return controls;
}

function createTaskEvidence(item: Advice): HTMLDetailsElement {
  const detail = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Why this helps';
  const reason = document.createElement('p');
  reason.textContent = item.reason;
  const impact = document.createElement('p');
  impact.textContent = `Expected direction: ${item.impactDirection}`;
  detail.append(summary, reason, impact);
  if (item.evidenceUrl.startsWith('https://')) {
    const source = document.createElement('a');
    source.href = item.evidenceUrl;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    source.textContent = 'Open guidance source';
    detail.append(source);
  }
  return detail;
}

/** Animate only an actual checkbox change, never an environmental outcome. */
export function renderProgress(advice: Advice[], completed: Set<string>, date: string, animate: boolean): void {
  const visible = advice.slice(0, 3);
  const count = visible.filter((item) => completed.has(dailyKey(item, date))).length;
  const label = document.getElementById('task-progress-text') as HTMLElement;
  const track = document.getElementById('task-progress') as HTMLElement;
  const fill = document.getElementById('task-progress-fill') as HTMLElement;
  const outcome = document.getElementById('task-outcome') as HTMLElement;
  label.textContent = `${count} of ${visible.length} done`;
  track.setAttribute('aria-valuenow', String(count));
  track.setAttribute('aria-valuemax', String(visible.length));
  fill.classList.toggle('animate', animate);
  fill.style.width = visible.length ? `${(count / visible.length) * 100}%` : '0%';
  outcome.hidden = count !== visible.length || visible.length === 0;
  outcome.classList.toggle('animate', animate && !outcome.hidden);
}

function formatParticle(value: number): string {
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }).format(value);
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  return `${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(date)} IST`;
}
