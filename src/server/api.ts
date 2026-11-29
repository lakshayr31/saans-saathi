import type { City, ContextPayload, Preferences } from '../shared/contracts';
import { buildAdvice } from '../shared/advice';
import { buildPlan } from '../shared/plan';
import { isWithinIndiaBounds } from '../shared/geo';
import { getAirContext } from './air';
import { answerQuestion, generatePersonalizedPlan, medicalQuestionResponse, validateAsk, validatePlanRequest, type AskEnvironment } from './ask';
import { respondJson } from './http';
import { resolveApproximateCity, resolveChosenCity, searchCities } from './location';

export interface ServerEnv extends AskEnvironment {}

type BodyResult = { ok: true; value: unknown } | { ok: false; status: number; error: string };
const MAX_INTERACTIVE_BODY_BYTES = 4000;

type RouteKind = 'cities' | 'context' | 'ask' | 'plan';
const ROUTE_LIMITS: Record<RouteKind, { perIp: number; global: number }> = {
  cities: { perIp: 30, global: 600 },
  context: { perIp: 12, global: 240 },
  ask: { perIp: 6, global: 120 },
  plan: { perIp: 3, global: 90 },
};
const ROUTE_WINDOW_MS = 60_000;
const MAX_ROUTE_BUCKETS = 1000;
type RouteWindow = { count: number; resetAt: number };
const globalWindows = new Map<RouteKind, RouteWindow>();
const ipWindows = new Map<string, RouteWindow>();

/** Best-effort isolate limits; a missing Cloudflare IP uses only a higher global backstop. */
function consumeRouteBudget(request: Request, kind: RouteKind): boolean {
  const ip = request.headers.get('CF-Connecting-IP')?.trim().slice(0, 80);
  const now = Date.now();
  const ipKey = ip ? `ip:${kind}:${ip}` : null;
  const limits = ROUTE_LIMITS[kind];
  const globalWindow = globalWindows.get(kind);
  const ipWindow = ipKey ? ipWindows.get(ipKey) : null;
  if (globalWindow && globalWindow.resetAt > now && globalWindow.count >= limits.global) return false;
  if (ipWindow && ipWindow.resetAt > now && ipWindow.count >= limits.perIp) return false;
  if (globalWindow && globalWindow.resetAt > now) globalWindow.count += 1;
  else globalWindows.set(kind, { count: 1, resetAt: now + ROUTE_WINDOW_MS });
  if (ipKey) {
    if (ipWindow && ipWindow.resetAt > now) ipWindow.count += 1;
    else {
      if (ipWindows.size >= MAX_ROUTE_BUCKETS) {
        for (const [entry, window] of ipWindows) {
          if (window.resetAt <= now) ipWindows.delete(entry);
        }
        if (ipWindows.size >= MAX_ROUTE_BUCKETS) ipWindows.delete(ipWindows.keys().next().value ?? '');
      }
      ipWindows.set(ipKey, { count: 1, resetAt: now + ROUTE_WINDOW_MS });
    }
  }
  return true;
}

/** Bound streamed JSON before parsing, including requests without Content-Length. */
async function readBoundedJson(request: Request): Promise<BodyResult> {
  const contentLength = Number(request.headers.get('Content-Length') ?? 0);
  if (contentLength > MAX_INTERACTIVE_BODY_BYTES) return { ok: false, status: 413, error: 'Request is too large.' };
  const reader = request.body?.getReader();
  if (!reader) return { ok: false, status: 400, error: 'Invalid JSON.' };
  const chunks: Uint8Array[] = [];
  let bytesRead = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytesRead += value.byteLength;
    if (bytesRead > MAX_INTERACTIVE_BODY_BYTES) {
      await reader.cancel();
      return { ok: false, status: 413, error: 'Request is too large.' };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(bytesRead);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON.' };
  }
}

/** Return India-filtered provider search results; no supported-city list is stored. */
async function handleCitySearch(request: Request, url: URL): Promise<Response> {
  if (request.method !== 'GET') return respondJson({ error: 'Method not allowed' }, 405);
  const query = url.searchParams.get('q') ?? '';
  if (query.trim().length < 2 || query.length > 80) return respondJson({ cities: [] });
  if (!consumeRouteBudget(request, 'cities')) return respondJson({ error: 'Too many searches. Please wait a minute and try again.' }, 429);
  return respondJson({ cities: await searchCities(query) });
}

/** Resolve a trusted place, fetch its one air context, and render decision cards. */
async function handleContext(request: Request, url: URL, env: ServerEnv): Promise<Response> {
  if (request.method !== 'GET') return respondJson({ error: 'Method not allowed' }, 405);
  if (!consumeRouteBudget(request, 'context')) return respondJson({ error: 'Too many updates. Please wait a minute and try again.' }, 429);
  let city: City | null;
  if (url.pathname === '/api/bootstrap') {
    city = resolveApproximateCity(request);
  } else if (url.searchParams.get('origin') === 'chosen') {
    city = await resolveChosenCity(url.searchParams.get('id') ?? '');
    if (!city) return respondJson({ error: 'Choose a valid Indian location.' }, 400);
  } else {
    const latitude = Number(url.searchParams.get('lat'));
    const longitude = Number(url.searchParams.get('lon'));
    const origin = url.searchParams.get('origin');
    if (!isWithinIndiaBounds(latitude, longitude) || (origin !== 'precise' && origin !== 'inferred')) {
      return respondJson({ error: 'Choose a valid Indian location.' }, 400);
    }
    city = {
      id: origin === 'precise' ? 'current-location' : 'approximate-location',
      name: origin === 'precise' ? 'Your location' : 'Approximate location',
      region: '', latitude, longitude, provenance: origin,
    };
  }
  const mode = url.searchParams.get('mode');
  const outdoor = url.searchParams.get('outdoor');
  const preferences: Preferences = {
    travelMode: mode && ['car', 'transit', 'walk', 'cycle', 'mixed'].includes(mode) ? mode as Preferences['travelMode'] : null,
    outdoorTime: outdoor && ['little', 'some', 'a_lot'].includes(outdoor) ? outdoor as Preferences['outdoorTime'] : null,
    sensitiveHousehold: url.searchParams.get('sensitive') === 'true',
    indoorConcern: url.searchParams.get('indoor') === 'true',
  };
  const context = await getAirContext(city, env);
  const payload: ContextPayload = {
    context,
    advice: buildAdvice(context, preferences),
    plan: buildPlan(context, preferences),
  };
  return respondJson(payload);
}

/** Resolve the selected place before any data or model request. */
async function canonicalizeCity(city: City): Promise<City | null> {
  if (city.provenance === 'chosen') return resolveChosenCity(city.id);
  return {
    ...city,
    id: city.provenance === 'precise' ? 'current-location' : 'approximate-location',
    name: city.provenance === 'precise' ? 'Your location' : 'Approximate location',
    region: '',
  };
}

/** Canonicalize a question's city before any data or model request. */
async function handleAsk(request: Request, url: URL, env: ServerEnv): Promise<Response> {
  if (request.method !== 'POST') return respondJson({ error: 'Method not allowed' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return respondJson({ error: 'Cross-site requests are not accepted.' }, 403);
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    return respondJson({ error: 'Send JSON.' }, 415);
  }
  const body = await readBoundedJson(request);
  if (!body.ok) return respondJson({ error: body.error }, body.status);
  const input = validateAsk(body.value);
  if (!input) return respondJson({ error: 'Enter a question and choose a valid location.' }, 400);
  if (!consumeRouteBudget(request, 'ask')) return respondJson({ error: 'Too many questions. Please wait a minute and try again.' }, 429);
  const medical = medicalQuestionResponse(input.question);
  if (medical) return respondJson(medical);
  const city = await canonicalizeCity(input.city);
  if (!city) return respondJson({ error: 'Choose a valid Indian location.' }, 400);
  input.city = city;
  return respondJson(await answerQuestion(input, env));
}

/** Generate a three-step plan from the same trusted place and household choices. */
async function handlePersonalizedPlan(request: Request, url: URL, env: ServerEnv): Promise<Response> {
  if (request.method !== 'POST') return respondJson({ error: 'Method not allowed' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return respondJson({ error: 'Cross-site requests are not accepted.' }, 403);
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) return respondJson({ error: 'Send JSON.' }, 415);
  const body = await readBoundedJson(request);
  if (!body.ok) return respondJson({ error: body.error }, body.status);
  const input = validatePlanRequest(body.value);
  if (!input) return respondJson({ error: 'Choose a valid place, goal and plan options.' }, 400);
  if (!consumeRouteBudget(request, 'plan')) return respondJson({ error: 'Too many plan requests. Please wait a minute.' }, 429);
  const city = await canonicalizeCity(input.city);
  if (!city) return respondJson({ error: 'Choose a valid Indian location.' }, 400);
  return respondJson(await generatePersonalizedPlan({ ...input, city }, env));
}

/** Route only API paths; the outer Worker handles the HTML shell and assets. */
export async function routeApi(request: Request, env: ServerEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return null;
  try {
    if (url.pathname === '/api/cities') return await handleCitySearch(request, url);
    if (url.pathname === '/api/bootstrap' || url.pathname === '/api/context') return await handleContext(request, url, env);
    if (url.pathname === '/api/ask') return await handleAsk(request, url, env);
    if (url.pathname === '/api/plan') return await handlePersonalizedPlan(request, url, env);
    return respondJson({ error: 'Not found' }, 404);
  } catch {
    return respondJson({ error: 'This service is temporarily unavailable. Please try again.' }, 503);
  }
}
