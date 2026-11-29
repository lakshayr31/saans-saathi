import type { City } from '../shared/contracts';
import { isWithinIndiaBounds } from '../shared/geo';

type RequestWithCf = Request & {
  cf?: {
    country?: string | null;
    city?: string | null;
    region?: string | null;
    latitude?: string | null;
    longitude?: string | null;
  };
};

const SEARCH_COUNTRY = 'IN';
const SEARCH_CACHE_MS = 5 * 60_000;
const MAX_SEARCH_ENTRIES = 100;
const citySearches = new Map<string, { cities: City[]; expiresAt: number; fetchRef: typeof fetch }>();
const pendingCitySearches = new Map<string, { promise: Promise<City[]>; fetchRef: typeof fetch }>();
const CHOSEN_CACHE_MS = 5 * 60_000;
const MAX_CHOSEN_ENTRIES = 100;
const verifiedCities = new Map<string, { city: City; expiresAt: number; fetchRef: typeof fetch }>();
const pendingVerifications = new Map<string, { promise: Promise<City | null>; fetchRef: typeof fetch }>();

/** Use Cloudflare's coarse IP geolocation only when it points to India. */
export function resolveApproximateCity(request: Request): City | null {
  const cf = (request as RequestWithCf).cf;
  if (cf?.country !== 'IN') return null;
  const latitude = Number(cf.latitude);
  const longitude = Number(cf.longitude);
  if (!isWithinIndiaBounds(latitude, longitude)) return null;
  return {
    id: `approx-${latitude.toFixed(2)}-${longitude.toFixed(2)}`,
    name: 'Approximate location', region: '', latitude, longitude, provenance: 'inferred',
  };
}

/** Read all Indian places matching one normalized query from the provider. */
async function fetchCities(trimmed: string): Promise<City[]> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', trimmed);
  url.searchParams.set('countryCode', SEARCH_COUNTRY);
  url.searchParams.set('count', '8');
  url.searchParams.set('language', 'en');
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('City search unavailable');
  const payload: unknown = await response.json();
  const results = typeof payload === 'object' && payload !== null && 'results' in payload
    ? (payload as { results?: unknown }).results
    : null;
  if (!Array.isArray(results)) return [];
  return results.flatMap((entry: unknown): City[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const item = entry as Record<string, unknown>;
    const latitude = item.latitude;
    const longitude = item.longitude;
    if (item.country_code !== SEARCH_COUNTRY || typeof item.id !== 'number' || !Number.isSafeInteger(item.id)
      || typeof item.name !== 'string' || !item.name.trim()
      || typeof latitude !== 'number' || typeof longitude !== 'number'
      || !isWithinIndiaBounds(latitude, longitude)) return [];
    return [{
      id: String(item.id),
      name: item.name.trim().slice(0, 80),
      region: typeof item.admin1 === 'string' ? item.admin1.trim().slice(0, 80) : '',
      latitude,
      longitude,
      provenance: 'chosen',
    }];
  }).slice(0, 8);
}

/** Cache only public India search results and coalesce identical in-flight lookups. */
export async function searchCities(query: string): Promise<City[]> {
  const trimmed = query.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2 || trimmed.length > 80) return [];
  const key = `${SEARCH_COUNTRY}:${trimmed.toLowerCase()}`;
  const fetchRef = globalThis.fetch;
  const now = Date.now();
  const cached = citySearches.get(key);
  if (cached && cached.fetchRef === fetchRef && cached.expiresAt > now) return cached.cities;
  const pending = pendingCitySearches.get(key);
  if (pending && pending.fetchRef === fetchRef) return pending.promise;
  const promise = fetchCities(trimmed);
  pendingCitySearches.set(key, { promise, fetchRef });
  try {
    const cities = await promise;
    if (citySearches.size >= MAX_SEARCH_ENTRIES) citySearches.delete(citySearches.keys().next().value ?? '');
    citySearches.set(key, { cities, expiresAt: now + SEARCH_CACHE_MS, fetchRef });
    return cities;
  } finally {
    if (pendingCitySearches.get(key)?.promise === promise) pendingCitySearches.delete(key);
  }
}

/** Verify one provider ID against an Indian place, never trusting browser coordinates. */
async function fetchChosenCity(id: string): Promise<City | null> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/get');
  url.searchParams.set('id', id);
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('City verification unavailable');
  const payload: unknown = await response.json();
  if (typeof payload !== 'object' || payload === null) return null;
  const place = payload as Record<string, unknown>;
  if (place.country_code !== SEARCH_COUNTRY || typeof place.id !== 'number' || String(place.id) !== id
    || typeof place.name !== 'string' || !place.name.trim()
    || typeof place.latitude !== 'number' || typeof place.longitude !== 'number'
    || !isWithinIndiaBounds(place.latitude, place.longitude)) return null;
  return {
    id, name: place.name.trim().slice(0, 80),
    region: typeof place.admin1 === 'string' ? place.admin1.trim().slice(0, 80) : '',
    latitude: place.latitude, longitude: place.longitude, provenance: 'chosen',
  };
}

/** Resolve a chosen place once per short cache window, coalescing simultaneous views. */
export async function resolveChosenCity(id: string): Promise<City | null> {
  if (!/^\d{1,12}$/.test(id)) return null;
  const key = `${SEARCH_COUNTRY}:${id}`;
  const fetchRef = globalThis.fetch;
  const now = Date.now();
  const cached = verifiedCities.get(key);
  if (cached && cached.fetchRef === fetchRef && cached.expiresAt > now) return { ...cached.city };
  const pending = pendingVerifications.get(key);
  if (pending && pending.fetchRef === fetchRef) {
    const city = await pending.promise;
    return city ? { ...city } : null;
  }
  const promise = fetchChosenCity(id);
  pendingVerifications.set(key, { promise, fetchRef });
  try {
    const city = await promise;
    if (city) {
      if (verifiedCities.size >= MAX_CHOSEN_ENTRIES) verifiedCities.delete(verifiedCities.keys().next().value ?? '');
      verifiedCities.set(key, { city, expiresAt: now + CHOSEN_CACHE_MS, fetchRef });
    }
    return city ? { ...city } : null;
  } finally {
    if (pendingVerifications.get(key)?.promise === promise) pendingVerifications.delete(key);
  }
}
