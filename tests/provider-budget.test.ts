import assert from 'node:assert/strict';
import test from 'node:test';
import { getAirContext } from '../src/server/air';
import { OPENAQ_MAX_CALLS_PER_HOUR, OPENAQ_MAX_CALLS_PER_MINUTE } from '../src/server/openaq';
import { createProviderBudget } from '../src/server/providerBudget';
import type { City } from '../src/shared/contracts';

test('provider budget enforces both short and long windows', () => {
  const consume = createProviderBudget([
    { maxCalls: 2, durationMs: 1000 },
    { maxCalls: 3, durationMs: 10_000 },
  ]);
  assert.equal(consume(0), true);
  assert.equal(consume(1), true);
  assert.equal(consume(2), false);
  assert.equal(consume(1000), true);
  assert.equal(consume(2000), false);
  assert.equal(consume(10_000), true);
});

test('OpenAQ caps one minute and 1800 calls across one hour', () => {
  const consume = createProviderBudget([
    { maxCalls: OPENAQ_MAX_CALLS_PER_MINUTE, durationMs: 60_000 },
    { maxCalls: OPENAQ_MAX_CALLS_PER_HOUR, durationMs: 60 * 60_000 },
  ]);
  for (let minute = 0; minute < 36; minute += 1) {
    for (let call = 0; call < OPENAQ_MAX_CALLS_PER_MINUTE; call += 1) {
      assert.equal(consume(minute * 60_000), true);
    }
    assert.equal(consume(minute * 60_000), false);
  }
  assert.equal(consume(36 * 60_000), false);
  assert.equal(consume(60 * 60_000), true);
});

test('exhausted model-call budget yields unavailable rather than a fabricated reading', async () => {
  const previous = globalThis.fetch;
  const now = new Date();
  const city: City = {
    id: 'test-point', name: 'Test point', region: '',
    latitude: 23.1234, longitude: 83.1234, provenance: 'precise',
  };
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return Response.json({ current: {
      time: Math.floor(now.getTime() / 1000), pm2_5: 42, pm10: 60, us_aqi: 120,
    } });
  }) as typeof fetch;
  try {
    for (let index = 0; index < 30; index += 1) {
      const context = await getAirContext(city, {}, now);
      assert.equal(context.status, 'ready');
    }
    const exhausted = await getAirContext(city, {}, now);
    assert.equal(exhausted.status, 'unavailable');
    assert.equal(exhausted.reading, null);
    assert.equal(calls, 30);
  } finally {
    globalThis.fetch = previous;
  }
});
