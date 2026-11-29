import assert from 'node:assert/strict';
import test from 'node:test';
import { routeApi } from '../src/server/api';
import { splitAnswerSteps } from '../src/client/ask';
import { DEFAULT_PREFERENCES, type City, type PlanGenerationResponse } from '../src/shared/contracts';

const city: City = {
  id: 'current-location', name: 'Spoofed name', region: 'Spoofed region',
  latitude: 12.93, longitude: 77.68, provenance: 'precise',
};

test('AI plan uses a verified air snapshot and returns three numbered steps', async () => {
  const previous = globalThis.fetch;
  let modelInput = '';
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('air-quality-api.open-meteo.com')) return Response.json({
      current: { time: Math.floor(Date.now() / 1000), pm2_5: 120, pm10: 170, us_aqi: 215 },
    });
    if (url.includes('/v1beta/interactions')) {
      modelInput = String(init?.body);
      return Response.json({ status: 'completed', steps: [{ type: 'model_output', content: [
        { type: 'text', text: 'Three actions for today:' },
        { type: 'text', text: '1. Arrange a shared school ride for the next necessary trip.' },
        { type: 'text', text: '2. Wait for pickup away from idling traffic when practical.' },
        { type: 'text', text: '3. Stop incense in the main room today.' },
      ] }] });
    }
    throw new Error(`Unexpected provider: ${url}`);
  }) as typeof fetch;
  try {
    const response = await routeApi(new Request('https://example.test/api/plan', {
      method: 'POST', headers: { Origin: 'https://example.test', 'Content-Type': 'application/json' },
      body: JSON.stringify({ city, goal: 'lowerExposure', preferences: { ...DEFAULT_PREFERENCES, sensitiveHousehold: true } }),
    }), { GEMINI_API_KEY: 'test-only-secret' });
    assert.equal(response?.status, 200);
    const result = await response!.json() as PlanGenerationResponse;
    assert.equal(result.generatedBy, 'ai');
    assert.equal(result.plan.steps.length, 3);
    assert.match(result.plan.steps[0] ?? '', /shared school ride/);
    assert.match(result.sourceLabel, /Regional model/);
    assert.match(modelInput, /Your location/);
    assert.doesNotMatch(modelInput, /Spoofed name|Spoofed region/);
  } finally {
    globalThis.fetch = previous;
  }
});

test('plan keeps built-in steps when the model is unavailable', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    assert.match(String(input), /air-quality-api\.open-meteo\.com/);
    return Response.json({ current: { time: Math.floor(Date.now() / 1000), pm2_5: 30, pm10: 45, us_aqi: 65 } });
  }) as typeof fetch;
  try {
    const response = await routeApi(new Request('https://example.test/api/plan', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ city, goal: 'balanced', preferences: DEFAULT_PREFERENCES }),
    }), {});
    assert.equal(response?.status, 200);
    const result = await response!.json() as PlanGenerationResponse;
    assert.equal(result.generatedBy, 'built-in');
    assert.equal(result.plan.steps.length, 3);
  } finally {
    globalThis.fetch = previous;
  }
});

test('plan rejects an invalid goal before calling providers', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error('Unexpected provider call'); }) as typeof fetch;
  try {
    const response = await routeApi(new Request('https://example.test/api/plan', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ city, goal: 'invented', preferences: DEFAULT_PREFERENCES }),
    }), {});
    assert.equal(response?.status, 400);
  } finally {
    globalThis.fetch = previous;
  }
});

test('Ask shows short sentences and provider-numbered text as numbered steps', () => {
  assert.deepEqual(splitAnswerSteps('Stop indoor smoke today. Run a suitable HEPA cleaner if available. Outdoor data cannot measure indoor air.'), [
    'Stop indoor smoke today.', 'Run a suitable HEPA cleaner if available.', 'Outdoor data cannot measure indoor air.',
  ]);
  assert.deepEqual(splitAnswerSteps('1. Choose a shared ride.\n2. Wait away from traffic.\n3. Check the source time.'), [
    'Choose a shared ride.', 'Wait away from traffic.', 'Check the source time.',
  ]);
});
