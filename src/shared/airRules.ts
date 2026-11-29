/** Reject invalid, future, and old provider timestamps rather than relabeling them as current. */
export function isFresh(sampledAt: string, now: Date, maxAgeHours: number): boolean {
  const sampledMs = Date.parse(sampledAt);
  const nowMs = now.getTime();
  if (!Number.isFinite(sampledMs) || !Number.isFinite(nowMs) || maxAgeHours <= 0) return false;
  const ageMs = nowMs - sampledMs;
  return ageMs >= -15 * 60_000 && ageMs <= maxAgeHours * 3_600_000;
}
