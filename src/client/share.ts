import type { Advice, AirContext } from '../shared/contracts';

/** Share an individual action with a visible source, without exposing coordinates. */
export async function shareAction(item: Advice, context: AirContext): Promise<string> {
  const place = context.city?.provenance === 'precise' ? 'your location' : context.city?.name ?? 'your area';
  const source = context.reading
    ? `${context.reading.kind === 'observed' ? 'Measured' : 'Modeled'} air data: ${context.reading.provider}, ${context.reading.sampledAt}`
    : 'General guidance';
  const message = `${item.title} — ${item.action}\nWhy: ${item.reason}\nFor ${place}. ${source}\n${item.evidenceUrl}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: 'A SaansSaathi idea', text: message });
      return 'Idea shared.';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'Share cancelled.';
    }
  }
  try {
    await navigator.clipboard.writeText(message);
    return 'Idea copied to your clipboard.';
  } catch {
    return 'Sharing is unavailable in this browser.';
  }
}
