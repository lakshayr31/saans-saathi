import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBrowserModelUrl, fetchBrowserModel } from '../src/client/browserModel';
import { renderPage } from '../src/server/page';
import type { City } from '../src/shared/contracts';

const city: City = {
  id: 'photon:example', name: 'Bellanduru', region: 'Bellandur · Karnataka',
  latitude: 12.9263, longitude: 77.6762, provenance: 'chosen',
};
const now = new Date('2026-11-29T10:30:00Z');
const validPayload = {
  latitude: 12.9, longitude: 77.7,
  current: { time: Date.parse('2026-11-29T10:00:00Z') / 1000, pm2_5: 52.1, pm10: 76.2, us_aqi: 141 },
};

test('browser fallback requests one CAMS global current point and labels real model values', async () => {
  const calls: URL[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(new URL(String(input)));
    assert.equal(init?.mode, 'cors');
    assert.equal(init?.credentials, 'omit');
    assert.equal(init?.referrerPolicy, 'no-referrer');
    return Response.json(validPayload);
  }) as typeof fetch;
  const reading = await fetchBrowserModel(city, new AbortController().signal, now, fetcher);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.host, 'air-quality-api.open-meteo.com');
  assert.equal(calls[0]?.searchParams.get('domains'), 'cams_global');
  assert.equal(calls[0]?.searchParams.get('current'), 'pm2_5,pm10,us_aqi');
  assert.equal(calls[0]?.searchParams.get('timeformat'), 'unixtime');
  assert.equal(reading?.kind, 'modeled');
  assert.equal(reading?.provider, 'Open-Meteo / CAMS global model');
  assert.equal(reading?.pm25, 52.1);
  assert.equal(reading?.pm10, 76.2);
  assert.equal(reading?.usAqi, 141);
  assert.equal(reading?.sampledAt, '2026-11-29T10:00:00.000Z');
  assert.equal(reading?.sourceUrl, calls[0]?.toString());
});

test('page CSP allows only the official model endpoint for direct data requests', () => {
  const csp = renderPage('', '').headers.get('content-security-policy');
  assert.match(csp ?? '', /connect-src 'self' https:\/\/air-quality-api\.open-meteo\.com;/);
  assert.doesNotMatch(csp ?? '', /connect-src[^;]*\*/);
});

test('browser fallback rejects stale or value-less model responses', async () => {
  const stale = { current: { ...validPayload.current, time: Date.parse('2026-11-29T05:00:00Z') / 1000 } };
  const fetcher = (async () => Response.json(stale)) as typeof fetch;
  assert.equal(await fetchBrowserModel(city, new AbortController().signal, now, fetcher), null);
  const empty = { current: { time: validPayload.current.time, pm2_5: null, pm10: -2, us_aqi: '141' } };
  assert.equal(await fetchBrowserModel(city, new AbortController().signal, now,
    (async () => Response.json(empty)) as typeof fetch), null);
});

test('browser fallback makes no retry after provider 429 and no call after abort', async () => {
  let calls = 0;
  const fetcher = (async () => { calls += 1; return new Response(null, { status: 429 }); }) as typeof fetch;
  assert.equal(await fetchBrowserModel(city, new AbortController().signal, now, fetcher), null);
  assert.equal(calls, 1);
  const controller = new AbortController();
  controller.abort();
  assert.equal(await fetchBrowserModel(city, controller.signal, now, fetcher), null);
  assert.equal(calls, 1);
  assert.equal(buildBrowserModelUrl(city).searchParams.get('latitude'), '12.9263');
});
