import type { Advice, AirContext, City } from '../shared/contracts';
import { isFresh } from '../shared/airRules';

/** A note that keeps the action separate from the provenance of any air reading. */
export function buildOutdoorNote(item: Advice, context: AirContext): string {
  const action = `${item.title} — ${item.action}`;
  const reading = context.reading;
  const fresh = context.status === 'ready'
    && reading !== null
    && !reading.stale
    && isFresh(reading.sampledAt, new Date(), reading.kind === 'observed' ? 6 : 3);

  if (!fresh || !reading) {
    return `${action}\nThis is general guidance; no current local air reading is verified.\n${item.evidenceUrl}`;
  }

  const place = context.city?.provenance === 'chosen'
    ? [context.city.name, context.city.region].filter(Boolean).join(', ')
    : 'your current area';
  const source = `${reading.kind === 'observed' ? 'Measured' : 'Modeled'} air data from ${reading.provider}${reading.station ? ` (${reading.station})` : ''}`;
  const time = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(reading.sampledAt));
  const particles = [
    reading.pm25 === null ? null : `PM2.5 ${reading.pm25.toLocaleString('en-IN', { maximumFractionDigits: 1 })} µg/m³`,
    reading.pm10 === null ? null : `PM10 ${reading.pm10.toLocaleString('en-IN', { maximumFractionDigits: 1 })} µg/m³`,
  ].filter(Boolean).join('; ');
  return `${action}\nShown area: ${place}. Source: ${source}, ${time} IST.${particles ? ` ${particles}.` : ''} Air can vary nearby.\n${item.evidenceUrl}`;
}

/** Let the caller show the note for manual copying when clipboard access is denied. */
export async function copyOutdoorNote(item: Advice, context: AirContext): Promise<{ ok: boolean; text: string }> {
  const text = buildOutdoorNote(item, context);
  try {
    if (typeof navigator === 'undefined' || !('clipboard' in navigator)) return { ok: false, text };
    await navigator.clipboard.writeText(text);
    return { ok: true, text };
  } catch {
    return { ok: false, text };
  }
}

/** Open an official Maps search without passing application coordinates or claiming a route. */
export function buildTransitSearchUrl(city: City | null): URL {
  const url = new URL('https://www.google.com/maps/search/');
  const chosenPlace = city?.provenance === 'chosen'
    ? [city.name.trim(), city.region.trim()].filter(Boolean).join(', ')
    : '';
  url.searchParams.set('api', '1');
  url.searchParams.set('query', chosenPlace ? `public transport near ${chosenPlace}` : 'public transport near me');
  return url;
}

/** Invite a person to coordinate a shared ride, without making route or emissions claims. */
export async function shareRideInvite(_context: AirContext): Promise<string> {
  const message = 'Could we share a ride for a trip today? Let’s agree on a pickup place and time together.';
  if (typeof navigator !== 'undefined' && 'share' in navigator) {
    try {
      await navigator.share({ title: 'Share a ride', text: message });
      return 'Ride invitation shared.';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'Share cancelled.';
    }
  }
  try {
    if (typeof navigator === 'undefined' || !('clipboard' in navigator)) return 'Sharing is unavailable in this browser.';
    await navigator.clipboard.writeText(message);
    return 'Ride invitation copied.';
  } catch {
    return 'Sharing is unavailable in this browser.';
  }
}
