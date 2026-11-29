import type { AirReading, City } from '../shared/contracts';
import { isFresh } from '../shared/airRules';
import { createProviderBudget } from './providerBudget';

export const OPENAQ_MAX_CALLS_PER_MINUTE = 50;
export const OPENAQ_MAX_CALLS_PER_HOUR = 1800;
const consumeOpenAqCall = createProviderBudget([
  { maxCalls: OPENAQ_MAX_CALLS_PER_MINUTE, durationMs: 60_000 },
  { maxCalls: OPENAQ_MAX_CALLS_PER_HOUR, durationMs: 60 * 60_000 },
]);

type PmParameter = 'pm25' | 'pm10';
type PmRecord = { value: number; sampledAt: string; latitude: number; longitude: number };
const MAX_PM_SAMPLE_GAP_MS = 90 * 60_000;
const MAX_STATION_DISTANCE_METERS = 25_000;
const MAX_STATION_CANDIDATES = 5;
const MAX_LOCATION_RESULTS = 100;
const STATION_UPDATE_PRIORITY = { fresh: 0, unknown: 1, stale: 2 } as const;

/** Index only station sensors with supported PM units. */
function indexPmSensors(sensors: unknown[]): Map<number, PmParameter> {
  const parameters = new Map<number, PmParameter>();
  for (const sensor of sensors) {
    if (typeof sensor !== 'object' || sensor === null) continue;
    const item = sensor as Record<string, unknown>;
    const parameter = item.parameter;
    if (typeof item.id !== 'number' || typeof parameter !== 'object' || parameter === null) continue;
    const details = parameter as Record<string, unknown>;
    const name = details.name;
    const units = details.units;
    if ((name === 'pm25' || name === 'pm10') && typeof units === 'string' && /^(?:µg\/m³|μg\/m³|ug\/m3)$/.test(units)) {
      parameters.set(item.id, name);
    }
  }
  return parameters;
}

/** Select each pollutant's newest fresh record from this station's sensors. */
function selectLatestPmRecords(results: unknown[], sensorParameters: Map<number, PmParameter>, now: Date): Map<PmParameter, PmRecord> {
  const selected = new Map<PmParameter, PmRecord>();
  for (const record of results) {
    if (typeof record !== 'object' || record === null) continue;
    const item = record as Record<string, unknown>;
    const parameter = typeof item.sensorsId === 'number' ? sensorParameters.get(item.sensorsId) : undefined;
    const time = item.datetime;
    const sampledAt = typeof time === 'object' && time !== null ? (time as Record<string, unknown>).utc : null;
    const coordinates = item.coordinates;
    if (!parameter || typeof item.value !== 'number' || !Number.isFinite(item.value) || item.value < 0
      || typeof sampledAt !== 'string' || !isFresh(sampledAt, now, 6)
      || typeof coordinates !== 'object' || coordinates === null) continue;
    const position = coordinates as Record<string, unknown>;
    if (typeof position.latitude !== 'number' || typeof position.longitude !== 'number'
      || !Number.isFinite(position.latitude) || !Number.isFinite(position.longitude)) continue;
    const previous = selected.get(parameter);
    if (!previous || Date.parse(sampledAt) > Date.parse(previous.sampledAt)) {
      selected.set(parameter, { value: item.value, sampledAt, latitude: position.latitude, longitude: position.longitude });
    }
  }
  return selected;
}

/** Keep concentrations sampled close enough to describe one moment. */
function selectCompatiblePmRecords(selected: Map<PmParameter, PmRecord>): {
  pm25: PmRecord | null; pm10: PmRecord | null; sampledAt: string; latitude: number; longitude: number;
} | null {
  const pm25Record = selected.get('pm25');
  const pm10Record = selected.get('pm10');
  if (!pm25Record && !pm10Record) return null;
  const newest = [pm25Record, pm10Record].filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((a, b) => Date.parse(b.sampledAt) - Date.parse(a.sampledAt))[0];
  if (!newest) return null;
  const compatiblePm25 = pm25Record && Math.abs(Date.parse(pm25Record.sampledAt) - Date.parse(newest.sampledAt)) <= MAX_PM_SAMPLE_GAP_MS ? pm25Record : null;
  const compatiblePm10 = pm10Record && Math.abs(Date.parse(pm10Record.sampledAt) - Date.parse(newest.sampledAt)) <= MAX_PM_SAMPLE_GAP_MS ? pm10Record : null;
  const times = [compatiblePm25?.sampledAt, compatiblePm10?.sampledAt].filter((time): time is string => Boolean(time));
  const sampledAt = times.sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  if (!sampledAt) return null;
  return {
    pm25: compatiblePm25, pm10: compatiblePm10, sampledAt,
    latitude: newest.latitude, longitude: newest.longitude,
  };
}

/** Keep pollutant names, units, and timestamps attached to the station that supplied them. */
export function normalizeObserved(latestPayload: unknown, stationPayload: unknown, now = new Date()): AirReading | null {
  if (typeof stationPayload !== 'object' || stationPayload === null
    || typeof latestPayload !== 'object' || latestPayload === null) return null;
  const station = stationPayload as Record<string, unknown>;
  const latest = latestPayload as Record<string, unknown>;
  if (!Array.isArray(station.sensors) || !Array.isArray(latest.results)) return null;
  const stationId = station.id;
  if (typeof stationId !== 'number' || !Number.isInteger(stationId)) return null;
  const sensors = indexPmSensors(station.sensors);
  const aligned = selectCompatiblePmRecords(selectLatestPmRecords(latest.results, sensors, now));
  if (!aligned) return null;
  return {
    kind: 'observed', provider: 'OpenAQ',
    station: typeof station.name === 'string' && station.name.trim() ? station.name.trim() : `Station ${stationId}`,
    sampledAt: aligned.sampledAt,
    latitude: aligned.latitude, longitude: aligned.longitude,
    pm25: aligned.pm25?.value ?? null, pm10: aligned.pm10?.value ?? null,
    usAqi: null, stale: false,
    sourceUrl: `https://explore.openaq.org/locations/${stationId}`,
  };
}

/** Identify nearby Indian stations worth checking for fresh PM readings. */
function isIndianPmStation(candidate: unknown): candidate is Record<string, unknown> {
  if (typeof candidate !== 'object' || candidate === null) return false;
  const station = candidate as Record<string, unknown>;
  return typeof station.id === 'number' && Number.isInteger(station.id)
    && (station.country as Record<string, unknown> | undefined)?.code === 'IN'
    && (typeof station.distance !== 'number'
      || (Number.isFinite(station.distance) && station.distance >= 0 && station.distance <= MAX_STATION_DISTANCE_METERS))
    && Array.isArray(station.sensors) && station.sensors.some((sensor: unknown) => {
      if (typeof sensor !== 'object' || sensor === null) return false;
      const parameter = (sensor as Record<string, unknown>).parameter;
      return typeof parameter === 'object' && parameter !== null
        && ['pm25', 'pm10'].includes(String((parameter as Record<string, unknown>).name));
    });
}

/** Prefer stations with a recent provider update, then the nearest distance. */
function stationPriority(station: Record<string, unknown>, now: Date): number {
  const timestamp = (station.datetimeLast as Record<string, unknown> | undefined)?.utc;
  if (typeof timestamp !== 'string') return STATION_UPDATE_PRIORITY.unknown;
  return isFresh(timestamp, now, 6) ? STATION_UPDATE_PRIORITY.fresh : STATION_UPDATE_PRIORITY.stale;
}

function stationDistance(station: Record<string, unknown>): number {
  return typeof station.distance === 'number' ? station.distance : Number.POSITIVE_INFINITY;
}

/** Fetch and normalize one station's latest record without failing the whole search. */
async function fetchLatestStationReading(
  station: Record<string, unknown>, headers: { 'X-API-Key': string }, now: Date,
): Promise<AirReading | null> {
  const stationId = station.id as number;
  try {
    if (!consumeOpenAqCall()) return null;
    const response = await fetch(`https://api.openaq.org/v3/locations/${stationId}/latest`, {
      headers, signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    return normalizeObserved(await response.json(), station, now);
  } catch {
    return null;
  }
}

/** Search nearby stations broadly, then check a bounded set for fresh PM readings. */
export async function fetchObserved(city: City, apiKey: string, now = new Date()): Promise<AirReading | null> {
  const url = new URL('https://api.openaq.org/v3/locations');
  url.searchParams.set('coordinates', `${city.latitude.toFixed(4)},${city.longitude.toFixed(4)}`);
  url.searchParams.set('radius', String(MAX_STATION_DISTANCE_METERS));
  url.searchParams.set('iso', 'IN');
  url.searchParams.set('limit', String(MAX_LOCATION_RESULTS));
  const headers = { 'X-API-Key': apiKey };
  if (!consumeOpenAqCall()) throw new Error('Station provider budget exhausted');
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Station search unavailable');
  const body: unknown = await response.json();
  if (typeof body !== 'object' || body === null || !Array.isArray((body as Record<string, unknown>).results)) return null;
  const locations = ((body as { results: unknown[] }).results)
    .filter(isIndianPmStation)
    .filter((station) => stationPriority(station, now) !== STATION_UPDATE_PRIORITY.stale);
  locations.sort((a, b) => {
    return stationPriority(a, now) - stationPriority(b, now) || stationDistance(a) - stationDistance(b);
  });
  const readings = await Promise.all(locations.slice(0, MAX_STATION_CANDIDATES).map((station) => fetchLatestStationReading(station, headers, now)));
  return readings.find((reading): reading is AirReading => reading !== null) ?? null;
}
