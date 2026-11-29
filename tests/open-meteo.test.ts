import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchModeled } from '../src/server/openMeteo';
import type { City } from '../src/shared/contracts';

const city: City = {
  id: 'delhi', name: 'Delhi', region: 'Delhi',
  latitude: 28.6139, longitude: 77.209, provenance: 'chosen',
};
const now = new Date('2026-11-29T10:30:00.000Z');

test('labels a real-format Open-Meteo response as modeled US AQI', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    assert.match(String(input), /air-quality-api\.open-meteo\.com/);
    return Response.json({
      latitude: 28.599998,
      longitude: 77.20001,
      current: {
        time: Date.parse('2026-11-29T10:00:00Z') / 1000,
        pm2_5: 72.6,
        pm10: 75.2,
        us_aqi: 229,
      },
    });
  }) as typeof fetch;
  try {
    const reading = await fetchModeled(city, now);
    assert.ok(reading);
    assert.equal(reading.kind, 'modeled');
    assert.equal(reading.station, null);
    assert.equal(reading.pm25, 72.6);
    assert.equal(reading.usAqi, 229);
    assert.equal(reading.latitude, 28.599998);
    assert.equal(reading.sampledAt, '2026-11-29T10:00:00.000Z');
  } finally {
    globalThis.fetch = previous;
  }
});

test('rejects stale model output instead of relabeling it current', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({
    current: { time: Date.parse('2026-11-29T05:00:00Z') / 1000, pm2_5: 72.6 },
  })) as typeof fetch;
  try {
    assert.equal(await fetchModeled(city, now), null);
  } finally {
    globalThis.fetch = previous;
  }
});
