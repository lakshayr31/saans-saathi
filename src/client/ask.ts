import type { AirContext, AskResponse, City, Preferences } from '../shared/contracts';

type AskState = AskResponse | { status: 'loading' | 'error' | 'empty'; message?: string };

const ANSWER_PRESENTATION: Record<AskResponse['answerType'], { title: string; provenance: string; grounding?: string }> = {
  'ai-generated': {
    title: 'An answer for today',
    provenance: 'AI-generated guidance',
  },
  'rule-based': {
    title: 'A next step for today',
    provenance: 'Built-in guidance',
  },
  'safety-guidance': {
    title: 'Safety guidance',
    provenance: 'Safety guidance · no AI answer',
    grounding: 'This answer does not assess symptoms or diagnose a condition.',
  },
};

function answerPresentation(state: AskResponse): { title: string; provenance: string; grounding: string } {
  const presentation = ANSWER_PRESENTATION[state.answerType];
  return {
    ...presentation,
    grounding: presentation.grounding ?? (state.grounded
      ? 'Based on the selected air reading. The source verifies the reading only.'
      : 'No verified local reading was used.'),
  };
}

/** Turn a short answer into scannable steps without changing its wording. */
export function splitAnswerSteps(answer: string): string[] {
  const lines = answer.trim().split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const numbered = lines.length > 1 && lines.every((line) => /^\d+[.)]\s+/.test(line));
  const parts = numbered
    ? lines.map((line) => line.replace(/^\d+[.)]\s+/, ''))
    : answer.trim().replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z])/);
  const clean = parts.map((part) => part.trim()).filter(Boolean);
  return clean.length > 3 ? [...clean.slice(0, 2), clean.slice(2).join(' ')] : clean;
}

/** Keep the question anchored to the same visible place and air source as Today. */
export function renderAskContext(context: AirContext, browserModelOnly = false): void {
  const label = document.getElementById('ask-context') as HTMLElement;
  if (browserModelOnly && context.city) {
    label.textContent = `${context.city.name} · Regional air model. Answers will show their own source.`;
    return;
  }
  if (context.reading && context.city) {
    const place = context.city.provenance === 'precise' ? 'Your location' : context.city.name;
    const kind = context.reading.kind === 'observed' ? 'station measurement' : 'model estimate';
    const date = new Date(context.reading.sampledAt);
    const time = Number.isNaN(date.getTime()) ? 'time unavailable'
      : `${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(date)} IST`;
    label.textContent = `${place} · ${kind} · ${time}`;
  } else if (context.city) {
    label.textContent = `${context.city.name} · Local reading unavailable. General guidance is still available.`;
  } else {
    label.textContent = 'Choose a place to use local air information in your answer.';
  }
}

/** Render model output as text, with server-owned provenance alongside it. */
export function renderAsk(state: AskState): void {
  const card = document.getElementById('answer-card') as HTMLElement;
  card.replaceChildren();
  card.hidden = false;

  const title = document.createElement('h2');
  if ('status' in state) {
    const body = document.createElement('div');
    body.className = 'answer-status';
    title.textContent = state.status === 'loading' ? 'Finding a useful answer' : state.status === 'empty' ? 'Choose a place first' : 'We could not answer just now';
    body.textContent = state.message ?? (state.status === 'loading' ? 'Checking the selected place and latest available air data…' : 'Please try again.');
    card.append(title, body);
    if (state.status !== 'loading') focusResult(card);
    return;
  }

  const presentation = answerPresentation(state);
  title.textContent = presentation.title;
  const steps = document.createElement('ol');
  steps.className = 'answer-steps';
  for (const step of splitAnswerSteps(state.answer)) {
    const item = document.createElement('li');
    item.textContent = step;
    steps.append(item);
  }
  card.append(title, steps);
  const meta = document.createElement('div');
  meta.className = 'answer-meta';
  const provenance = document.createElement('strong');
  provenance.textContent = presentation.provenance;
  meta.append(provenance, ' · ');
  const grounding = document.createElement('span');
  grounding.textContent = presentation.grounding;
  meta.append(grounding);
  if (state.sampledAt) {
    const date = new Date(state.sampledAt);
    if (!Number.isNaN(date.getTime())) {
      const time = document.createElement('span');
      time.textContent = ` Source reading time: ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(date)} IST.`;
      meta.append(time);
    }
  }
  if (state.citedSourceUrl?.startsWith('https://')) {
    const source = document.createElement('a');
    source.href = state.citedSourceUrl;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    source.textContent = 'View source';
    meta.append(' ', source);
  }
  card.append(meta);
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'btn btn-outline btn-sm answer-copy';
  copy.textContent = 'Copy answer';
  const copyStatus = document.createElement('span');
  copyStatus.className = 'copy-status';
  copyStatus.setAttribute('role', 'status');
  copy.addEventListener('click', async () => {
    const text = buildAnswerCopyText(state);
    try {
      await navigator.clipboard.writeText(text);
      copyStatus.textContent = ' Answer copied.';
    } catch {
      copyStatus.textContent = ' Copy unavailable. Select the answer above to copy it.';
    }
  });
  card.append(copy, copyStatus);
  focusResult(card);
}

/** Keep copied answers free of source URLs that may embed precise coordinates. */
export function buildAnswerCopyText(state: AskResponse): string {
  return [state.answer, answerPresentation(state).provenance, state.sampledAt ? `Source reading time: ${state.sampledAt}` : '']
    .filter(Boolean).join('\n');
}

function focusResult(card: HTMLElement): void {
  card.focus({ preventScroll: true });
  if (window.matchMedia('(max-width: 700px)').matches) {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    card.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' });
  }
}

/** Send only question and optional context; the server obtains its own reading. */
export async function submitQuestion(question: string, city: City | null, preferences: Preferences): Promise<void> {
  const askButton = document.getElementById('ask-button') as HTMLButtonElement;
  const trimmed = question.trim();
  if (!city) {
    renderAsk({ status: 'empty', message: 'Choose your place to get an answer using local air information. Today still has general actions.' });
    return;
  }
  if (!trimmed || trimmed.length > 500) {
    renderAsk({ status: 'error', message: 'Write a question of up to 500 characters.' });
    return;
  }

  askButton.disabled = true;
  renderAsk({ status: 'loading' });
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: trimmed, city, preferences }),
      signal: controller.signal,
    });
    if (response.status === 429) throw new Error('rate-limited');
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    const answer = await response.json() as AskResponse;
    if (typeof answer.answer !== 'string' || !answer.answer.trim()
      || (answer.answerType !== 'ai-generated' && answer.answerType !== 'rule-based' && answer.answerType !== 'safety-guidance')) {
      throw new Error('Invalid answer');
    }
    renderAsk(answer);
  } catch (error) {
    renderAsk({ status: 'error', message: error instanceof Error && error.message === 'rate-limited'
      ? 'Questions are busy. Wait a moment, then try again.'
      : 'The answer service is temporarily unavailable. Today still has useful actions.' });
  } finally {
    window.clearTimeout(timeout);
    askButton.disabled = false;
  }
}
