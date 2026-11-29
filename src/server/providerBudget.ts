export interface ProviderWindowLimit {
  maxCalls: number;
  durationMs: number;
}

/** Create a small fixed-window outbound-call budget for one Worker isolate. */
export function createProviderBudget(limits: readonly ProviderWindowLimit[]): (now?: number) => boolean {
  let windows = limits.map(() => ({ count: 0, resetAt: 0 }));
  return (now = Date.now()): boolean => {
    const current = windows.map((window, index) => window.resetAt <= now
      ? { count: 0, resetAt: now + limits[index]!.durationMs }
      : window);
    if (current.some((window, index) => window.count >= limits[index]!.maxCalls)) return false;
    windows = current.map((window) => ({ ...window, count: window.count + 1 }));
    return true;
  };
}
