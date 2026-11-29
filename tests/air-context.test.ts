import assert from 'node:assert/strict';
import test from 'node:test';
import { getAirContext } from '../src/server/air';
import type { City } from '../src/shared/contracts';

const city: City = {
  id: 'delhi', name: 'Delhi', region: 'Delhi',
  latitude: 28.6139, longitude: 77.209, provenance: 'chosen',
};
const now = new Date('2026-11-29T10:30:00.000Z');
const model = {
  latitude: 28.599998, longitude: 77.20001,
  current: {
    time: Date.parse('2026-11-29T10:00:00Z') / 1000,
    pm2_5: 72.6, pm10: 75.2, us_aqi: 229,
  },
};

test('returns general guidance context with no city and no provider call', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error('Unexpected provider call'); }) as typeof fetch;
  try {
    const context = await getAirContext(null, {}, now);
    assert.equal(context.status, 'general');
    assert.equal(context.reading, null);
  } finally {
    globalThis.fetch = previous;
  }
});

test('uses a labeled model estimate when no OpenAQ key is configured', async () => {
  const previous = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return Response.json(model);
  }) as typeof fetch;
  try {
    const context = await getAirContext(city, {}, now);
    assert.equal(urls.length, 1);
    assert.match(urls[0] ?? '', /open-meteo/);
    assert.equal(context.status, 'ready');
    assert.equal(context.reading?.kind, 'modeled');
    assert.match(context.reason ?? '', /not configured/i);
  } finally {
    globalThis.fetch = previous;
  }
});

test('prefers a recent measured station over the model', async () => {
  const previous = globalThis.fetch;
  const urls: string[] = [];
  const station = {
    id: 42, name: 'Station', distance: 1000, country: { code: 'IN' },
    sensors: [{ id: 1001, parameter: { name: 'pm25', units: 'µg/m³' } }],
  };
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    if (url.endsWith('/latest')) return Response.json({ results: [{
      sensorsId: 1001, value: 72.6,
      datetime: { utc: '2026-11-29T10:00:00Z' },
      coordinates: { latitude: 28.6, longitude: 77.2 },
    }] });
    return Response.json({ results: [station] });
  }) as typeof fetch;
  try {
    const context = await getAirContext(city, { OPENAQ_API_KEY: 'test-only-key' }, now);
    assert.equal(urls.length, 2);
    assert.ok(urls.every((url) => url.includes('openaq.org')));
    assert.equal(context.reading?.kind, 'observed');
    assert.equal(context.reading?.usAqi, null);
  } finally {
    globalThis.fetch = previous;
  }
});

test('falls back to a model when station data is stale', async () => {
  const previous = globalThis.fetch;
  const urls: string[] = [];
  const station = {
    id: 42, name: 'Station', distance: 1000, country: { code: 'IN' },
    sensors: [{ id: 1001, parameter: { name: 'pm25', units: 'µg/m³' } }],
  };
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    if (url.includes('open-meteo')) return Response.json(model);
    if (url.endsWith('/latest')) return Response.json({ results: [{
      sensorsId: 1001, value: 72.6,
      datetime: { utc: '2026-11-29T03:00:00Z' },
      coordinates: { latitude: 28.6, longitude: 77.2 },
    }] });
    return Response.json({ results: [station] });
  }) as typeof fetch;
  try {
    const context = await getAirContext(city, { OPENAQ_API_KEY: 'test-only-key' }, now);
    assert.equal(urls.length, 3);
    assert.equal(context.reading?.kind, 'modeled');
    assert.match(context.reason ?? '', /no recent nearby station/i);
  } finally {
    globalThis.fetch = previous;
  }
});

test('shows unavailable rather than a stale or invented value if providers fail', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error('Provider unavailable'); }) as typeof fetch;
  try {
    const context = await getAirContext(city, {}, now);
    assert.equal(context.status, 'unavailable');
    assert.equal(context.reading, null);
  } finally {
    globalThis.fetch = previous;
  }
});

test('coalesces concurrent public air fetches while keeping each location label', async () => {
  const previous = globalThis.fetch;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let calls = 0;
  const first: City = {
    id: 'first', name: 'First location', region: '',
    latitude: 20.1234, longitude: 80.1234, provenance: 'precise',
  };
  const second: City = { ...first, id: 'second', name: 'Second location' };
  globalThis.fetch = (async () => {
    calls += 1;
    await gate;
    return Response.json({
      latitude: 20.12, longitude: 80.12,
      current: { time: Math.floor(Date.now() / 1000), pm2_5: 42, pm10: 60, us_aqi: 120 },
    });
  }) as typeof fetch;
  try {
    const firstPending = getAirContext(first, {});
    const secondPending = getAirContext(second, {});
    assert.equal(calls, 1);
    release();
    const [firstContext, secondContext] = await Promise.all([firstPending, secondPending]);
    assert.equal(firstContext.city?.name, 'First location');
    assert.equal(secondContext.city?.name, 'Second location');
    assert.equal(firstContext.reading?.kind, 'modeled');
    const cached = await getAirContext(second, {});
    assert.equal(cached.city?.name, 'Second location');
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = previous;
  }
});

test('nearby distinct coordinates do not share a cached air snapshot', async () => {
  const previous = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return Response.json({ current: {
      time: Math.floor(Date.now() / 1000), pm2_5: 42, pm10: 60, us_aqi: 120,
    } });
  }) as typeof fetch;
  const first: City = {
    id: 'point-a', name: 'Point A', region: '',
    latitude: 22.1234, longitude: 82.1234, provenance: 'precise',
  };
  const second: City = { ...first, id: 'point-b', name: 'Point B', latitude: 22.1244, longitude: 82.1244 };
  try {
    await getAirContext(first, {});
    await getAirContext(second, {});
    assert.equal(urls.length, 2);
    assert.notEqual(new URL(urls[0]!).searchParams.get('latitude'), new URL(urls[1]!).searchParams.get('latitude'));
  } finally {
    globalThis.fetch = previous;
  }
});
