import type { AirReading, City } from '../shared/contracts';
import { isFresh } from '../shared/airRules';
import { createProviderBudget } from './providerBudget';

const MODELED_MAX_CALLS_PER_MINUTE = 30;
const MODELED_MAX_CALLS_PER_HOUR = 300;
const consumeModelCall = createProviderBudget([
  { maxCalls: MODELED_MAX_CALLS_PER_MINUTE, durationMs: 60_000 },
  { maxCalls: MODELED_MAX_CALLS_PER_HOUR, durationMs: 60 * 60_000 },
]);

/** Normalize one current CAMS grid cell; this is a forecast model, never a station observation. */
export async function fetchModeled(city: City, now = new Date()): Promise<AirReading | null> {
  const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
  url.searchParams.set('latitude', city.latitude.toFixed(4));
  url.searchParams.set('longitude', city.longitude.toFixed(4));
  url.searchParams.set('current', 'pm2_5,pm10,us_aqi');
  url.searchParams.set('domains', 'cams_global');
  url.searchParams.set('timeformat', 'unixtime');
  if (!consumeModelCall()) {
    console.warn('Air model request budget exhausted');
    return null;
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(6500) });
  if (!response.ok) {
    console.warn('Air model returned HTTP', response.status);
    throw new Error(`MODEL_HTTP_${response.status}`);
  }
  const payload: unknown = await response.json();
  if (typeof payload !== 'object' || payload === null) {
    console.warn('Air model returned an invalid payload');
    return null;
  }
  const body = payload as Record<string, unknown>;
  if (typeof body.current !== 'object' || body.current === null) {
    console.warn('Air model response has no current reading');
    throw new Error('MODEL_NO_CURRENT');
  }
  const current = body.current as Record<string, unknown>;
  const timestamp = current.time;
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
    console.warn('Air model response has no valid sample time');
    return null;
  }
  const sampledAt = new Date(timestamp * 1000).toISOString();
  if (!isFresh(sampledAt, now, 3)) {
    console.warn('Air model returned an old sample');
    return null;
  }
  const pm25 = typeof current.pm2_5 === 'number' && Number.isFinite(current.pm2_5) && current.pm2_5 >= 0 ? current.pm2_5 : null;
  const pm10 = typeof current.pm10 === 'number' && Number.isFinite(current.pm10) && current.pm10 >= 0 ? current.pm10 : null;
  const usAqi = typeof current.us_aqi === 'number' && Number.isFinite(current.us_aqi) && current.us_aqi >= 0 ? current.us_aqi : null;
  if (pm25 === null && pm10 === null && usAqi === null) {
    console.warn('Air model response has no usable measures');
    return null;
  }
  const latitude = typeof body.latitude === 'number' && Number.isFinite(body.latitude) ? body.latitude : city.latitude;
  const longitude = typeof body.longitude === 'number' && Number.isFinite(body.longitude) ? body.longitude : city.longitude;
  return {
    kind: 'modeled', provider: 'Open-Meteo / CAMS global model', station: null,
    sampledAt, latitude, longitude, pm25, pm10, usAqi, stale: false,
    sourceUrl: url.toString(),
  };
}
