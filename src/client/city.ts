import type { City } from '../shared/contracts';

/** Search the live India geocoder; no city list ships with the app. */
export async function findCity(query: string, signal: AbortSignal): Promise<City[]> {
  const cleaned = query.trim();
  if (cleaned.length < 2) return [];
  const response = await fetch(`/api/cities?q=${encodeURIComponent(cleaned)}`, { signal });
  if (response.status === 429) throw new Error('rate-limited');
  if (!response.ok) throw new Error(`City search failed: ${response.status}`);
  const body = await response.json() as { cities?: City[] };
  return Array.isArray(body.cities) ? body.cities.filter(isCity) : [];
}

/** Keep only deliberately chosen cities, never precise coordinates, in storage. */
export async function chooseCity(city: City, onSelected: (city: City) => Promise<void>): Promise<void> {
  if (city.provenance !== 'precise') {
    try {
      localStorage.setItem('saanssaathi-city', JSON.stringify({ ...city, provenance: 'chosen' }));
    } catch {
      // The current visit still works when storage is blocked.
    }
  }
  await onSelected(city);
}

function isCity(value: unknown): value is City {
  if (!value || typeof value !== 'object') return false;
  const city = value as Partial<City>;
  return typeof city.id === 'string' && typeof city.name === 'string' && typeof city.region === 'string'
    && typeof city.latitude === 'number' && Number.isFinite(city.latitude)
    && typeof city.longitude === 'number' && Number.isFinite(city.longitude);
}
