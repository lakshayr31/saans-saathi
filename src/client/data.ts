import type { AirContext } from '../shared/contracts';

/** Explain exactly what the displayed value came from and what it cannot say. */
export function renderData(context: AirContext): void {
  const container = document.getElementById('data-content') as HTMLElement;
  container.replaceChildren();

  if (!context.reading) {
    appendParagraph(container, context.status === 'unavailable'
      ? 'No current local reading could be verified. The action cards use general guidance.'
      : 'Choose a city to see the source of a local reading. The opening guidance is general.');
    if (context.reason) appendParagraph(container, context.reason);
    return;
  }

  const reading = context.reading;
  appendParagraph(container, reading.kind === 'observed'
    ? `Measured by ${reading.provider}${reading.station ? ` at ${reading.station}` : ''}. The particle concentrations are observations from that monitor, not an Indian AQI.`
    : `Estimated by ${reading.provider} for a regional grid cell. This is a model result, not a station measurement. Its US AQI value is on the United States scale, not India's CPCB scale.`);
  appendParagraph(container, `Source time: ${formatTime(reading.sampledAt)}. Shown place: ${context.city?.name ?? 'selected coordinates'}.`);
  appendParagraph(container, `Source point: ${reading.latitude.toFixed(2)}° N, ${reading.longitude.toFixed(2)}° E.${reading.stale ? ' This reading may be older than the usual freshness window.' : ''}`);
  if (context.reason) appendParagraph(container, context.reason);
  appendParagraph(container, 'Air can vary by street, room, and activity. This app does not identify a guaranteed safe time outdoors.');
  appendParagraph(container, 'The selected coordinates are sent to the air data provider for this lookup. This app does not store a location history.');

  if (reading.sourceUrl.startsWith('https://')) {
    const link = document.createElement('a');
    link.href = reading.sourceUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Open the original data source';
    container.append(link);
  }
}

function appendParagraph(parent: HTMLElement, text: string): void {
  const paragraph = document.createElement('p');
  paragraph.textContent = text;
  parent.append(paragraph);
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'not provided';
  return `${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(date)} IST`;
}
