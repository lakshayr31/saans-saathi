import type { City } from '../shared/contracts';
import { isWithinIndiaBounds } from '../shared/geo';
import { createProviderBudget } from './providerBudget';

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
const PHOTON_MAX_CALLS_PER_MINUTE = 20;
const PHOTON_MAX_CALLS_PER_HOUR = 300;
const consumePhotonCall = createProviderBudget([
  { maxCalls: PHOTON_MAX_CALLS_PER_MINUTE, durationMs: 60_000 },
  { maxCalls: PHOTON_MAX_CALLS_PER_HOUR, durationMs: 60 * 60_000 },
]);

type ChosenCityId = { provider: 'open-meteo'; id: string }
  | { provider: 'photon'; osmType: 'N' | 'W' | 'R'; osmId: number; query: string };

/** Parse provider IDs without accepting browser-owned coordinates or labels. */
function parseChosenCityId(id: string): ChosenCityId | null {
  if (/^\d{1,12}$/.test(id)) return { provider: 'open-meteo', id };
  const match = /^photon:([NWR]):([1-9]\d{0,14}):([^:]{3,720})$/.exec(id);
  if (!match) return null;
  const osmId = Number(match[2]);
  if (!Number.isSafeInteger(osmId)) return null;
  const encodedQuery = match[3];
  if (!encodedQuery) return null;
  try {
    const query = decodeURIComponent(encodedQuery);
    if (query.length < 3 || query.length > 80
      || query !== query.trim().replace(/\s+/g, ' ')
      || encodeURIComponent(query) !== encodedQuery) return null;
    return { provider: 'photon', osmType: match[1] as 'N' | 'W' | 'R', osmId, query };
  } catch {
    return null;
  }
}

export function isValidChosenCityId(id: string): boolean {
  return parseChosenCityId(id) !== null;
}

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

/** Convert one Photon place into a provider-owned India location. */
function parsePhotonPlace(feature: unknown, query: string): City | null {
  if (typeof feature !== 'object' || feature === null) return null;
  const item = feature as Record<string, unknown>;
  if (typeof item.properties !== 'object' || item.properties === null
    || typeof item.geometry !== 'object' || item.geometry === null) return null;
  const properties = item.properties as Record<string, unknown>;
  const geometry = item.geometry as Record<string, unknown>;
  const coordinates = geometry.coordinates;
  const { name, osm_id: osmId, osm_type: osmType } = properties;
  if (item.type !== 'Feature' || geometry.type !== 'Point' || !Array.isArray(coordinates)
    || coordinates.length < 2 || typeof coordinates[0] !== 'number' || typeof coordinates[1] !== 'number') return null;
  if (!isWithinIndiaBounds(coordinates[1], coordinates[0])) return null;
  if (properties.countrycode !== SEARCH_COUNTRY || properties.osm_key !== 'place'
    || typeof name !== 'string' || !name.trim()) return null;
  if (typeof osmId !== 'number' || !Number.isSafeInteger(osmId) || osmId <= 0
    || (osmType !== 'N' && osmType !== 'W' && osmType !== 'R')) return null;
  const district = typeof properties.district === 'string' ? properties.district.trim().slice(0, 80) : '';
  const city = typeof properties.city === 'string' ? properties.city.trim().slice(0, 80) : '';
  const state = typeof properties.state === 'string' ? properties.state.trim().slice(0, 80) : '';
  return {
    id: `photon:${osmType}:${osmId}:${encodeURIComponent(query)}`,
    name: name.trim().slice(0, 80),
    region: [...new Set([city, district, state].filter(Boolean))].join(' · '),
    latitude: coordinates[1], longitude: coordinates[0], provenance: 'chosen',
  };
}

/** Search Photon place records with a conservative demo-server call budget. */
async function fetchPhotonPlaces(query: string): Promise<City[]> {
  if (!consumePhotonCall()) throw new Error('Neighborhood provider budget exhausted');
  const url = new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q', query);
  url.searchParams.set('countrycode', SEARCH_COUNTRY);
  url.searchParams.set('osm_tag', 'place');
  url.searchParams.set('limit', '8');
  url.searchParams.set('lang', 'en');
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Neighborhood search unavailable');
  const payload: unknown = await response.json();
  if (typeof payload !== 'object' || payload === null
    || !Array.isArray((payload as Record<string, unknown>).features)) return [];
  return (payload as { features: unknown[] }).features.flatMap((feature): City[] => {
    const city = parsePhotonPlace(feature, query);
    return city ? [city] : [];
  }).slice(0, 8);
}

/** Read all Indian places matching one normalized query from the provider. */
async function fetchOpenMeteoCities(trimmed: string): Promise<City[]> {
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

/** Keep existing city coverage while adding provider-backed neighborhood choices. */
async function fetchCities(trimmed: string): Promise<City[]> {
  const [openMeteo, photon] = await Promise.allSettled([
    fetchOpenMeteoCities(trimmed),
    trimmed.length >= 3 ? fetchPhotonPlaces(trimmed) : Promise.resolve([]),
  ]);
  if (openMeteo.status === 'rejected' && (trimmed.length < 3 || photon.status === 'rejected')) {
    throw new Error('Location search unavailable');
  }
  const cities = openMeteo.status === 'fulfilled' ? openMeteo.value : [];
  const neighborhoods = photon.status === 'fulfilled' ? photon.value : [];
  const candidates = neighborhoods.length ? [...cities.slice(0, 6), ...neighborhoods] : cities;
  const seen = new Set<string>();
  return candidates.filter((city) => {
    const key = `${city.name.toLowerCase()}:${city.latitude.toFixed(2)}:${city.longitude.toFixed(2)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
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
async function fetchChosenCity(chosen: ChosenCityId): Promise<City | null> {
  if (chosen.provider === 'photon') {
    const matches = await fetchPhotonPlaces(chosen.query);
    return matches.find((city) => {
      const identity = parseChosenCityId(city.id);
      return identity?.provider === 'photon'
        && identity.osmType === chosen.osmType && identity.osmId === chosen.osmId;
    }) ?? null;
  }
  const { id } = chosen;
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
  const chosen = parseChosenCityId(id);
  if (!chosen) return null;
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
  const promise = fetchChosenCity(chosen);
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
