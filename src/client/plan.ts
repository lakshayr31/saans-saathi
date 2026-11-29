import type { AirContext, City, PlanGenerationResponse, PlanOption, Preferences } from '../shared/contracts';

const GOAL_LABELS: Record<PlanOption['goal'], string> = {
  lowerExposure: 'Reduce exposure',
  lowerEmissions: 'Lower your emissions',
  balanced: 'Find a workable balance',
};

/** Select a ready path while keeping its source and limits in a disclosure. */
export function renderPlan(options: PlanOption[], context: AirContext, selectedGoal: PlanOption['goal'], generated: PlanGenerationResponse | null = null): void {
  const status = document.getElementById('plan-status') as HTMLElement;
  const selected = generated?.plan.goal === selectedGoal
    ? generated.plan : options.find((option) => option.goal === selectedGoal) ?? options[0];

  if (context.reading && context.city) {
    const label = context.reading.kind === 'observed' ? 'a nearby station measurement' : 'a regional model estimate';
    const place = context.city.provenance === 'precise' ? 'your location' : context.city.name;
    status.textContent = `${place} · ${label} · ${formatTime(context.reading.sampledAt)}`;
  } else if (context.status === 'unavailable') {
    status.textContent = 'Local data unavailable · General paths only';
  } else {
    status.textContent = 'General paths · Choose a place for local context';
  }
  status.hidden = generated === null;

  document.querySelectorAll<HTMLButtonElement>('#plan-goals [data-goal]').forEach((button) => {
    const active = button.dataset.goal === selected?.goal;
    button.setAttribute('aria-pressed', String(active));
    button.classList.toggle('is-selected', active);
  });
  if (generated?.plan.goal === selectedGoal) status.textContent = generated.sourceLabel;
  if (selected) renderSelectedPlan(selected, generated?.plan.goal === selectedGoal ? generated.generatedBy : null);
}

function renderSelectedPlan(option: PlanOption, generatedBy: PlanGenerationResponse['generatedBy'] | null): void {
  const panel = document.getElementById('selected-plan') as HTMLElement;
  panel.hidden = generatedBy === null;
  panel.classList.add('is-ready');
  const title = document.createElement('h3');
  title.textContent = GOAL_LABELS[option.goal];
  const provenance = document.createElement('span');
  provenance.className = 'plan-provenance';
  provenance.textContent = generatedBy === 'ai' ? 'AI tailored' : 'Built-in steps';
  const steps = document.createElement('ol');
  for (const step of option.steps) {
    const item = document.createElement('li');
    item.textContent = step;
    steps.append(item);
  }
  const limits = document.createElement('details');
  const limitsLabel = document.createElement('summary');
  limitsLabel.textContent = 'Limits and tradeoff';
  const tradeoff = document.createElement('p');
  tradeoff.className = 'tradeoff';
  tradeoff.textContent = option.tradeoff;
  limits.append(limitsLabel, tradeoff);
  panel.replaceChildren(title, provenance, steps);
  if (option.evidenceUrl.startsWith('https://')) {
    const source = document.createElement('a');
    source.href = option.evidenceUrl;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    source.textContent = 'Guidance source';
    limits.append(source);
  }
  panel.append(limits);
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'btn btn-outline btn-sm copy-plan-button';
  copy.dataset.copyPlan = 'true';
  copy.textContent = 'Copy this path';
  panel.append(copy);
}

/** Request one tailored plan only when the user asks, leaving local steps in place while it loads. */
export async function generatePlan(city: City, preferences: Preferences, goal: PlanOption['goal'], signal: AbortSignal): Promise<PlanGenerationResponse> {
  const response = await fetch('/api/plan', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ city, preferences, goal }),
    signal,
  });
  if (response.status === 429) throw new Error('rate-limited');
  if (!response.ok) throw new Error(`Plan request failed: ${response.status}`);
  const result = await response.json() as unknown;
  if (!isValidPlanResponse(result, goal)) throw new Error('Invalid plan response');
  return result;
}

function isValidPlanResponse(value: unknown, goal: PlanOption['goal']): value is PlanGenerationResponse {
  if (typeof value !== 'object' || value === null) return false;
  const result = value as Partial<PlanGenerationResponse>;
  if (result.generatedBy !== 'ai' && result.generatedBy !== 'built-in') return false;
  if (result.plan?.goal !== goal || !Array.isArray(result.plan.steps) || result.plan.steps.length !== 3) return false;
  return result.plan.steps.every((step) => typeof step === 'string' && step.trim().length > 0)
    && typeof result.sourceLabel === 'string';
}

/** Copy only the selected practical steps and their actual source context. */
export async function copySelectedPlan(option: PlanOption, context: AirContext): Promise<string> {
  const text = buildPlanCopyText(option, context);
  try {
    await navigator.clipboard.writeText(text);
    return 'Selected path copied.';
  } catch {
    return 'Copying is unavailable in this browser.';
  }
}

/** Share the plan and source label without a URL that may contain precise coordinates. */
export function buildPlanCopyText(option: PlanOption, context: AirContext): string {
  const place = context.city?.provenance === 'precise' ? 'Your location' : context.city?.name ?? 'General guidance';
  const reading = context.reading;
  const source = reading
    ? `${reading.kind === 'observed' ? 'Station measurement' : 'Model estimate'} · ${reading.provider} · ${formatTime(reading.sampledAt)}`
    : 'No verified local reading';
  const text = [
    `${GOAL_LABELS[option.goal]} — ${place}`,
    ...option.steps.map((step, index) => `${index + 1}. ${step}`),
    `Tradeoff: ${option.tradeoff}`,
    `Source context: ${source}`,
  ].join('\n');
  return text;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'an unknown time';
  return `${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(date)} IST`;
}
