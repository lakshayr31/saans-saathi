import type { AirReading, City } from '../shared/contracts';
import { isFresh } from '../shared/airRules';
import { isWithinIndiaBounds } from '../shared/geo';

/** Match the server's keyless CAMS global request for one Indian point. */
export function buildBrowserModelUrl(city: City): URL {
  const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
  url.searchParams.set('latitude', city.latitude.toFixed(4));
  url.searchParams.set('longitude', city.longitude.toFixed(4));
  url.searchParams.set('current', 'pm2_5,pm10,us_aqi');
  url.searchParams.set('domains', 'cams_global');
  url.searchParams.set('timeformat', 'unixtime');
  return url;
}

/** Accept only a recent model snapshot with at least one usable measure. */
export function normalizeBrowserModel(payload: unknown, city: City, url: URL, now: Date): AirReading | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const body = payload as Record<string, unknown>;
  if (!body.current || typeof body.current !== 'object' || Array.isArray(body.current)) return null;
  const current = body.current as Record<string, unknown>;
  const timestamp = current.time;
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return null;
  const sampledMs = timestamp * 1000;
  if (!Number.isFinite(sampledMs) || !Number.isFinite(new Date(sampledMs).getTime())) return null;
  const sampledAt = new Date(sampledMs).toISOString();
  if (!isFresh(sampledAt, now, 3)) return null;

  const validMeasure = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  const pm25 = validMeasure(current.pm2_5);
  const pm10 = validMeasure(current.pm10);
  const usAqi = validMeasure(current.us_aqi);
  if (pm25 === null && pm10 === null && usAqi === null) return null;

  const latitude = typeof body.latitude === 'number' && Number.isFinite(body.latitude) ? body.latitude : city.latitude;
  const longitude = typeof body.longitude === 'number' && Number.isFinite(body.longitude) ? body.longitude : city.longitude;
  return {
    kind: 'modeled', provider: 'Open-Meteo / CAMS global model', station: null,
    sampledAt, latitude, longitude, pm25, pm10, usAqi, stale: false,
    sourceUrl: url.toString(),
  };
}

/** One direct browser attempt; an unavailable or rate-limited provider stays unavailable. */
export async function fetchBrowserModel(
  city: City, signal: AbortSignal, now = new Date(), fetcher: typeof fetch = fetch,
): Promise<AirReading | null> {
  if (signal.aborted || !isWithinIndiaBounds(city.latitude, city.longitude)) return null;
  const url = buildBrowserModelUrl(city);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 6500);
  try {
    const response = await fetcher(url, {
      signal: controller.signal, mode: 'cors', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    });
    if (!response.ok || controller.signal.aborted) return null;
    const payload: unknown = await response.json();
    if (controller.signal.aborted) return null;
    return normalizeBrowserModel(payload, city, url, now);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}
