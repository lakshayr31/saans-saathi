import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchObserved, normalizeObserved } from '../src/server/openaq';
import type { City } from '../src/shared/contracts';

const now = new Date('2026-11-29T10:30:00.000Z');
const station = {
  id: 42,
  name: 'Test station',
  sensors: [
    { id: 1001, parameter: { name: 'pm25', units: 'µg/m³' } },
    { id: 1002, parameter: { name: 'pm10', units: 'µg/m³' } },
  ],
};
const coordinates = { latitude: 28.6, longitude: 77.2 };

test('normalizes fresh station PM readings without inventing AQI', () => {
  const reading = normalizeObserved({ results: [
    { sensorsId: 1001, value: 72.6, datetime: { utc: '2026-11-29T10:00:00Z' }, coordinates },
    { sensorsId: 1002, value: 75.2, datetime: { utc: '2026-11-29T09:30:00Z' }, coordinates },
  ] }, station, now);
  assert.ok(reading);
  assert.equal(reading.kind, 'observed');
  assert.equal(reading.pm25, 72.6);
  assert.equal(reading.pm10, 75.2);
  assert.equal(reading.usAqi, null);
  assert.equal(reading.sampledAt, '2026-11-29T09:30:00Z');
  assert.match(reading.sourceUrl, /locations\/42/);
});

test('excludes a PM value sampled much earlier than the other pollutant', () => {
  const reading = normalizeObserved({ results: [
    { sensorsId: 1001, value: 72.6, datetime: { utc: '2026-11-29T10:00:00Z' }, coordinates },
    { sensorsId: 1002, value: 75.2, datetime: { utc: '2026-11-29T05:00:00Z' }, coordinates },
  ] }, station, now);
  assert.ok(reading);
  assert.equal(reading.pm25, 72.6);
  assert.equal(reading.pm10, null);
  assert.equal(reading.sampledAt, '2026-11-29T10:00:00Z');
});

test('rejects stale station readings', () => {
  const reading = normalizeObserved({ results: [
    { sensorsId: 1001, value: 72.6, datetime: { utc: '2026-11-29T03:00:00Z' }, coordinates },
  ] }, station, now);
  assert.equal(reading, null);
});

test('checks only nearby Indian PM stations and uses the nearest fresh reading', async () => {
  const previous = globalThis.fetch;
  const urls: string[] = [];
  const pmStation = (id: number, country: string, distance: number) => ({
    id, name: `Station ${id}`, distance, country: { code: country },
    sensors: [{ id: id * 1000 + 1, parameter: { name: 'pm25', units: 'µg/m³' } }],
  });
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    if (new URL(url).pathname === '/v3/locations') return Response.json({ results: [
      pmStation(1, 'US', 100),
      { id: 2, name: 'No PM', distance: 200, country: { code: 'IN' }, sensors: [] },
      pmStation(4, 'IN', 1000),
      pmStation(3, 'IN', 500),
    ] });
    const stationId = url.includes('/3/latest') ? 3 : 4;
    return Response.json({ results: [{
      sensorsId: stationId * 1000 + 1, value: stationId === 3 ? 72.6 : 80,
      datetime: { utc: '2026-11-29T10:00:00Z' }, coordinates,
    }] });
  }) as typeof fetch;
  const city: City = {
    id: 'point', name: 'Point', region: '',
    latitude: 28.6139, longitude: 77.209, provenance: 'precise',
  };
  try {
    const reading = await fetchObserved(city, 'test-only-key', now);
    assert.equal(reading?.station, 'Station 3');
    assert.equal(reading?.pm25, 72.6);
    assert.equal(urls.length, 3);
    assert.ok(urls.every((url) => !url.includes('/1/latest') && !url.includes('/2/latest')));
  } finally {
    globalThis.fetch = previous;
  }
});

test('finds a fresh measured station beyond closer stale stations in a broad search', async () => {
  const previous = globalThis.fetch;
  const latestIds: number[] = [];
  const stationAt = (id: number, distance: number, updated: string) => ({
    id, name: `Station ${id}`, distance, country: { code: 'IN' },
    datetimeLast: { utc: updated },
    sensors: [{ id: id * 1000 + 1, parameter: { name: 'pm25', units: 'µg/m³' } }],
  });
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname === '/v3/locations') {
      assert.equal(url.searchParams.get('radius'), '25000');
      assert.equal(url.searchParams.get('limit'), '100');
      return Response.json({ results: [
        stationAt(101, 1000, '2026-11-29T01:00:00Z'),
        stationAt(102, 2000, '2026-11-29T01:00:00Z'),
        stationAt(103, 3000, '2026-11-29T01:00:00Z'),
        stationAt(104, 4000, '2026-11-29T01:00:00Z'),
        stationAt(105, 13000, '2026-11-29T10:00:00Z'),
        stationAt(106, 26000, '2026-11-29T10:00:00Z'),
      ] });
    }
    const id = Number(url.pathname.split('/')[3]);
    latestIds.push(id);
    return Response.json({ results: [{
      sensorsId: id * 1000 + 1, value: 77,
      datetime: { utc: '2026-11-29T10:00:00Z' },
      coordinates: { latitude: 12.9756843, longitude: 77.5660749 },
    }] });
  }) as typeof fetch;
  const bellandur: City = {
    id: 'photon:N:456016705:Bellandur%2C%20Bangalore', name: 'Bellanduru',
    region: 'Bellandur · Karnataka', latitude: 12.9292114, longitude: 77.6770417,
    provenance: 'chosen',
  };
  try {
    const reading = await fetchObserved(bellandur, 'test-only-key', now);
    assert.equal(reading?.kind, 'observed');
    assert.equal(reading?.station, 'Station 105');
    assert.equal(reading?.pm25, 77);
    assert.equal(reading?.usAqi, null);
    assert.deepEqual(latestIds, [105]);
  } finally {
    globalThis.fetch = previous;
  }
});
