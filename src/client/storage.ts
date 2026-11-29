import { DEFAULT_PREFERENCES, type Advice, type PlanOption, type Preferences } from '../shared/contracts';

const KEY = 'saanssaathi-preferences';
const MODES = new Set(['car', 'transit', 'walk', 'cycle', 'mixed']);
const OUTDOOR = new Set(['little', 'some', 'a_lot']);
const DAILY_KEY = 'saanssaathi-daily';
const GOAL_KEY = 'saanssaathi-goal';

/** A chosen path is remembered only for the current India calendar day. */
export function readSelectedGoal(date: string): PlanOption['goal'] | null {
  try {
    const saved = JSON.parse(localStorage.getItem(GOAL_KEY) ?? 'null') as { date?: unknown; goal?: unknown } | null;
    return saved?.date === date && (saved.goal === 'lowerExposure' || saved.goal === 'lowerEmissions' || saved.goal === 'balanced')
      ? saved.goal : null;
  } catch {
    return null;
  }
}

export function saveSelectedGoal(date: string, goal: PlanOption['goal']): void {
  try {
    localStorage.setItem(GOAL_KEY, JSON.stringify({ date, goal }));
  } catch {
    // A blocked browser store does not stop this visit's plan.
  }
}

/** Use the India calendar day so completion does not roll over at another timezone's midnight. */
export function currentIndiaDay(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

/** A changed recommendation is a new task, while coordinates never enter storage. */
export function dailyKey(advice: Advice, date: string): string {
  return `${date}:${advice.id}:${advice.action}`;
}

/** Read only this day's checked tasks; older days are not retained as history. */
export function readDailyCompletion(date: string): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(DAILY_KEY) ?? 'null') as { date?: unknown; keys?: unknown } | null;
    if (saved?.date !== date || !Array.isArray(saved.keys)) return new Set();
    return new Set(saved.keys.filter((key): key is string => typeof key === 'string' && key.startsWith(`${date}:`)));
  } catch {
    return new Set();
  }
}

/** Keep just the current day's task state in this browser. */
export function saveDailyCompletion(date: string, keys: Set<string>): void {
  try {
    localStorage.setItem(DAILY_KEY, JSON.stringify({ date, keys: [...keys] }));
  } catch {
    // Progress still works for this visit when storage is blocked.
  }
}

/** Read only recognized, non-identifying preference fields. */
export function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Preferences> | null;
    if (!value || typeof value !== 'object') return { ...DEFAULT_PREFERENCES };
    return {
      travelMode: typeof value.travelMode === 'string' && MODES.has(value.travelMode) ? value.travelMode as Preferences['travelMode'] : null,
      outdoorTime: typeof value.outdoorTime === 'string' && OUTDOOR.has(value.outdoorTime) ? value.outdoorTime as Preferences['outdoorTime'] : null,
      sensitiveHousehold: value.sensitiveHousehold === true,
      indoorConcern: value.indoorConcern === true,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

/** Keep optional choices in this browser; readings and precise places are not stored. */
export function savePreferences(preferences: Preferences): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({
      travelMode: preferences.travelMode,
      outdoorTime: preferences.outdoorTime,
      sensitiveHousehold: preferences.sensitiveHousehold,
      indoorConcern: preferences.indoorConcern,
    }));
  } catch {
    // Persistence is optional.
  }
}
