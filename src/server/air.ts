import type { AirContext, City } from '../shared/contracts';
import { isFresh } from '../shared/airRules';
import { fetchObserved } from './openaq';
import { fetchModeled } from './openMeteo';

export interface AirEnvironment {
  OPENAQ_API_KEY?: string;
}

type PublicSnapshot = Omit<AirContext, 'city'>;
type CacheEntry = { snapshot: PublicSnapshot; expiresAt: number; fetchRef: typeof fetch };
type InFlightEntry = { promise: Promise<PublicSnapshot>; fetchRef: typeof fetch };

const CACHE_TTL_MS = 2 * 60_000;
const MAX_CACHE_ENTRIES = 100;
const snapshots = new Map<string, CacheEntry>();
const inFlight = new Map<string, InFlightEntry>();

function safeModelFailureCode(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  if (/^MODEL_(?:HTTP_\d{3}|NO_CURRENT)$/.test(error.message)) return error.message;
  return error.name;
}

/** Fetch public provider data once, without retaining any visitor identity or preferences. */
async function loadSnapshot(city: City, env: AirEnvironment, now: Date): Promise<PublicSnapshot> {
  const fetchedAt = now.toISOString();
  let stationSourceUnavailable = false;
  let modelFailureCode: string | null = null;
  if (env.OPENAQ_API_KEY?.trim()) {
    try {
      const observed = await fetchObserved(city, env.OPENAQ_API_KEY, now);
      if (observed) return { reading: observed, status: 'ready', fetchedAt, reason: null };
    } catch {
      stationSourceUnavailable = true;
    }
  }

  try {
    const modeled = await fetchModeled(city, now);
    if (modeled) {
      const reason = stationSourceUnavailable
        ? 'The station source is unavailable. Showing a CAMS model estimate instead.'
        : env.OPENAQ_API_KEY?.trim()
          ? 'No recent nearby station measurement was available. Showing a CAMS model estimate instead.'
          : 'Station measurements are not configured for this demo. Showing a CAMS model estimate.';
      return { reading: modeled, status: 'ready', fetchedAt, reason };
    }
  } catch (error) {
    console.warn('Air model request failed', error instanceof Error ? error.name : 'unknown error');
    modelFailureCode = safeModelFailureCode(error);
    // The unavailable state below is more honest than a stale number.
  }

  return {
    reading: null, status: 'unavailable', fetchedAt,
    reason: `Current local air data is unavailable. The actions shown are general guidance.${modelFailureCode ? ` Diagnostic: ${modelFailureCode}.` : ''}`,
  };
}

/** Return one canonical context; reuse only short-lived, public air data within this Worker isolate. */
export async function getAirContext(city: City | null, env: AirEnvironment, now?: Date): Promise<AirContext> {
  const clock = now ?? new Date();
  if (!city) {
    return {
      city: null, reading: null, status: 'general', fetchedAt: clock.toISOString(),
      reason: 'Choose a city for local air data.',
    };
  }
  // Explicit clocks are used by deterministic tests and do not share a runtime cache.
  if (now) return { city, ...await loadSnapshot(city, env, clock) };

  const key = `${city.latitude.toFixed(4)}:${city.longitude.toFixed(4)}:${Boolean(env.OPENAQ_API_KEY?.trim())}`;
  const fetchRef = globalThis.fetch;
  const cached = snapshots.get(key);
  if (cached && cached.fetchRef === fetchRef && cached.expiresAt > clock.getTime()
    && (!cached.snapshot.reading || isFresh(
      cached.snapshot.reading.sampledAt, clock, cached.snapshot.reading.kind === 'observed' ? 6 : 3,
    ))) {
    return { city, ...cached.snapshot };
  }
  const pending = inFlight.get(key);
  if (pending && pending.fetchRef === fetchRef) return { city, ...await pending.promise };

  const promise = loadSnapshot(city, env, clock);
  inFlight.set(key, { promise, fetchRef });
  try {
    const snapshot = await promise;
    if (snapshots.size >= MAX_CACHE_ENTRIES) snapshots.delete(snapshots.keys().next().value ?? '');
    snapshots.set(key, {
      snapshot,
      expiresAt: clock.getTime() + (snapshot.status === 'ready' ? CACHE_TTL_MS : 15_000),
      fetchRef,
    });
    return { city, ...snapshot };
  } finally {
    if (inFlight.get(key)?.promise === promise) inFlight.delete(key);
  }
}
