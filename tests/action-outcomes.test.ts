import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOutdoorNote, buildTransitSearchUrl, copyOutdoorNote, shareRideInvite,
} from '../src/client/actionOutcomes';
import { buildPlanCopyText } from '../src/client/plan';
import { buildAnswerCopyText } from '../src/client/ask';
import type { Advice, AirContext, AskResponse, City, PlanOption } from '../src/shared/contracts';

const chosenCity: City = {
  id: '123', name: 'Sadar Bazar', region: 'Delhi',
  latitude: 28.66, longitude: 77.21, provenance: 'chosen',
};
const item: Advice = {
  id: 'outdoor', title: 'Shift optional outdoor time',
  action: 'Move a flexible outdoor errand to another day if practical.',
  reason: 'Particle exposure can vary.', impactDirection: 'May reduce exposure.',
  evidenceUrl: 'https://example.org/guidance', confidence: 'medium',
};
function context(sampledAt = new Date(Date.now() - 10 * 60_000).toISOString()): AirContext {
  return {
    city: chosenCity, status: 'ready', fetchedAt: new Date().toISOString(), reason: null,
    reading: {
      kind: 'observed', provider: 'OpenAQ', station: 'Station A', sampledAt,
      latitude: 28.65, longitude: 77.2, pm25: 72.6, pm10: null, usAqi: null,
      stale: false, sourceUrl: 'https://openaq.org/locations/123',
    },
  };
}

function withNavigator<T>(value: object, run: () => Promise<T>): Promise<T> {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value });
  return run().finally(() => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else Reflect.deleteProperty(globalThis, 'navigator');
  });
}

test('outdoor note uses the actual place, source and time only for a fresh reading', () => {
  const note = buildOutdoorNote(item, context());
  assert.match(note, /For our plans in Sadar Bazar, Delhi: could we move optional hard outdoor activity indoors today\?/);
  assert.match(note, /Sadar Bazar, Delhi/);
  assert.match(note, /Measured air data from OpenAQ \(Station A\)/);
  assert.match(note, /PM2\.5 72\.6 µg\/m³/);
  assert.match(note, /IST/);
  assert.doesNotMatch(note, /https:\/\/openaq.org\/locations\/123/);
  assert.doesNotMatch(note, /28\.66|77\.21/);
});

test('copy actions never disclose a precise point hidden in a model source URL', () => {
  const precise = context();
  precise.city = { ...chosenCity, provenance: 'precise' };
  precise.reading = {
    ...precise.reading!, kind: 'modeled', provider: 'Open-Meteo', station: null,
    sourceUrl: 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=28.6601&longitude=77.2101',
  };
  const plan: PlanOption = {
    goal: 'lowerExposure', steps: ['Move the optional errand indoors.'],
    tradeoff: 'The trip may take longer.', evidenceUrl: 'https://example.org/guidance',
  };
  const answer: AskResponse = {
    answer: 'Move the optional errand indoors.', citedSourceUrl: precise.reading.sourceUrl,
    sampledAt: precise.reading.sampledAt, answerType: 'rule-based', grounded: true, fallback: true,
  };
  for (const copied of [buildOutdoorNote(item, precise), buildPlanCopyText(plan, precise), buildAnswerCopyText(answer)]) {
    assert.doesNotMatch(copied, /28\.6601|77\.2101|latitude=|longitude=/);
    assert.match(copied, /Open-Meteo|Source reading time/);
  }
});

test('outdoor note downgrades old and general contexts without stale source claims', () => {
  const old = buildOutdoorNote(item, context(new Date(Date.now() - 8 * 3_600_000).toISOString()));
  assert.match(old, /no current local air reading is verified/i);
  assert.doesNotMatch(old, /OpenAQ|Station A|IST|openaq.org/i);
  assert.doesNotMatch(old, /72\.6 µg\/m³/);

  const general: AirContext = { city: null, reading: null, status: 'general', fetchedAt: '', reason: null };
  assert.match(buildOutdoorNote(item, general), /general guidance/i);
  const sensitive = buildOutdoorNote(item, general, {
    travelMode: null, outdoorTime: null, sensitiveHousehold: true, indoorConcern: false,
  });
  assert.match(sensitive, /keep optional hard outdoor activity indoors/);
  assert.doesNotMatch(sensitive, /station|model|PM2\.5/i);
});

test('Maps search uses the chosen place or a generic near-me query, never app coordinates', () => {
  const chosen = buildTransitSearchUrl(chosenCity);
  assert.equal(chosen.origin, 'https://www.google.com');
  assert.equal(chosen.pathname, '/maps/search/');
  assert.equal(chosen.searchParams.get('api'), '1');
  assert.equal(chosen.searchParams.get('query'), 'public transport near Sadar Bazar, Delhi');
  assert.doesNotMatch(chosen.href, /28\.66|77\.21/);

  for (const city of [null, { ...chosenCity, provenance: 'precise' as const }, { ...chosenCity, provenance: 'inferred' as const }]) {
    assert.equal(buildTransitSearchUrl(city).searchParams.get('query'), 'public transport near me');
  }
});

test('outdoor copy reports success or a manual-copy text when clipboard is unavailable', async () => {
  let copied = '';
  await withNavigator({ clipboard: { writeText: async (text: string) => { copied = text; } } }, async () => {
    const result = await copyOutdoorNote(item, context());
    assert.equal(result.ok, true);
    assert.equal(result.text, copied);
  });
  await withNavigator({}, async () => {
    const result = await copyOutdoorNote(item, context());
    assert.equal(result.ok, false);
    assert.match(result.text, /For our plans in Sadar Bazar, Delhi/);
  });
});

test('ride invite shares first, then copies on share failure, without location or impact claims', async () => {
  let shared = '';
  await withNavigator({ share: async (payload: ShareData) => { shared = payload.text ?? ''; } }, async () => {
    assert.equal(await shareRideInvite(context()), 'Ride invitation shared.');
  });
  assert.match(shared, /share a ride/i);
  assert.doesNotMatch(shared, /28\.66|77\.21|emission|route|AQI/i);

  let copied = '';
  await withNavigator({
    share: async () => { throw new Error('share unavailable'); },
    clipboard: { writeText: async (text: string) => { copied = text; } },
  }, async () => {
    assert.equal(await shareRideInvite(context()), 'Ride invitation copied.');
  });
  assert.equal(copied, shared);
});
