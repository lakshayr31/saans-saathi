import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAdvice, CAUTIOUS_PM10_UG_M3, CAUTIOUS_PM25_UG_M3 } from '../src/shared/advice';
import { buildPlan } from '../src/shared/plan';
import { DEFAULT_PREFERENCES, type AirContext } from '../src/shared/contracts';

const general: AirContext = {
  city: null, reading: null, status: 'general',
  fetchedAt: '2026-11-29T10:30:00.000Z', reason: 'Choose a city.',
};

test('first value contains three useful actions without local data', () => {
  const advice = buildAdvice(general, DEFAULT_PREFERENCES);
  assert.equal(advice.length, 3);
  assert.equal(advice[0]?.title, 'Choose lower-traffic outdoor space');
  assert.equal(advice[1]?.title, 'Reduce indoor smoke');
  assert.ok(advice.every((item) => item.action && item.reason && item.evidenceUrl));
  assert.ok(advice.every((item) => item.confidence !== 'high' || item.id === 'indoor'));
});

test('plan uses optional household context without inventing a safe hour', () => {
  const options = buildPlan(general, { ...DEFAULT_PREFERENCES, travelMode: 'car', sensitiveHousehold: true });
  assert.deepEqual(options.map((option) => option.goal), ['lowerExposure', 'lowerEmissions', 'balanced']);
  assert.match(options[0]?.steps.join(' ') ?? '', /child or sensitive/i);
  assert.match(options[1]?.steps.join(' ') ?? '', /combine errands/i);
  assert.match(options[2]?.tradeoff ?? '', /cannot prove/i);
});

test('outdoor-time preference changes the first step without claiming a safe hour', () => {
  const short = buildPlan(general, { ...DEFAULT_PREFERENCES, outdoorTime: 'little' });
  const long = buildPlan(general, { ...DEFAULT_PREFERENCES, outdoorTime: 'a_lot' });
  assert.match(short[0]?.steps[0] ?? '', /short outdoor trips/i);
  assert.match(long[0]?.steps[0] ?? '', /break up long outdoor tasks/i);
  assert.notEqual(short[0]?.steps[0], long[0]?.steps[0]);
  assert.doesNotMatch(long[0]?.steps[0] ?? '', /safe hour/i);
});

test('a high single observed PM reading prompts cautious activity advice without claiming AQI', () => {
  const observed: AirContext = {
    ...general,
    status: 'ready',
    city: { id: '1', name: 'Delhi', region: 'Delhi', latitude: 28.6139, longitude: 77.209, provenance: 'chosen' },
    reading: {
      kind: 'observed', provider: 'OpenAQ', station: 'Station 1',
      sampledAt: '2026-11-29T10:00:00Z', latitude: 28.6, longitude: 77.2,
      pm25: CAUTIOUS_PM25_UG_M3 + 12.6, pm10: 75.2, usAqi: null, stale: false,
      sourceUrl: 'https://explore.openaq.org/locations/1',
    },
  };
  const action = buildAdvice(observed, DEFAULT_PREFERENCES)[0];
  assert.equal(action.title, 'Move optional strenuous activity indoors');
  assert.match(action.reason, /screening level/i);
  assert.match(action.reason, new RegExp(`PM2\\.5 ${CAUTIOUS_PM25_UG_M3} or PM10 ${CAUTIOUS_PM10_UG_M3}`));
  assert.match(action.reason, /not an Indian AQI category/i);
  const cautiousTravel = buildAdvice(observed, DEFAULT_PREFERENCES)[2];
  assert.match(cautiousTravel.action, /public transport or a shared ride/i);
  assert.match(cautiousTravel.action, /avoid unnecessary time near busy traffic/i);
  assert.doesNotMatch(cautiousTravel.action, /walking|cycling/i);
  const below = { ...observed, reading: { ...observed.reading!, pm25: CAUTIOUS_PM25_UG_M3 - 0.1, pm10: CAUTIOUS_PM10_UG_M3 - 0.1 } };
  assert.equal(buildAdvice(below, DEFAULT_PREFERENCES)[0].title, 'Choose lower-traffic outdoor space');
  assert.match(buildAdvice(below, DEFAULT_PREFERENCES)[2].action, /walking, or cycling/i);
});

test('modeled concern and sensitive households also favor lower-exposure travel', () => {
  const modeled: AirContext = {
    ...general,
    reading: {
      kind: 'modeled', provider: 'Open-Meteo / CAMS global model', station: null,
      sampledAt: '2026-11-29T10:00:00Z', latitude: 28.6, longitude: 77.2,
      pm25: 72.6, pm10: 75.2, usAqi: 229, stale: false,
      sourceUrl: 'https://air-quality-api.open-meteo.com/v1/air-quality',
    },
  };
  assert.match(buildAdvice(modeled, DEFAULT_PREFERENCES)[2].action, /public transport or a shared ride/i);
  assert.match(buildAdvice(general, { ...DEFAULT_PREFERENCES, sensitiveHousehold: true })[2].action, /public transport or a shared ride/i);
  assert.match(buildAdvice(modeled, { ...DEFAULT_PREFERENCES, travelMode: 'car' })[2].action, /Combine errands/i);
  assert.match(buildAdvice(general, DEFAULT_PREFERENCES)[2].action, /walking, or cycling/i);
});
