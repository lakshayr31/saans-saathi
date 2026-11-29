/** Broad India bounding box for rejecting clearly unrelated coordinates. */
export const INDIA_BOUNDS = {
  minLatitude: 6,
  maxLatitude: 38,
  minLongitude: 68,
  maxLongitude: 98,
} as const;

export function isWithinIndiaBounds(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= INDIA_BOUNDS.minLatitude && latitude <= INDIA_BOUNDS.maxLatitude
    && longitude >= INDIA_BOUNDS.minLongitude && longitude <= INDIA_BOUNDS.maxLongitude;
}
