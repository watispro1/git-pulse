/** Local calendar day key: YYYY-MM-DD. */
export function dayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Day number since epoch for a YYYY-MM-DD key (UTC math avoids DST bugs). */
export function dayNumber(key: string): number {
  const [year, month, day] = key.split('-').map(Number);
  return Math.floor(Date.UTC(year, (month ?? 1) - 1, day ?? 1) / 86_400_000);
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function isSameDay(a: Date, b: Date): boolean {
  return dayKey(a) === dayKey(b);
}

export interface StreakSummary {
  /** Consecutive active days ending today (or yesterday, as a grace day). */
  current: number;
  longest: number;
  lastActive: string | null;
  activeDays: number;
}

/**
 * Streaks use local dates. A streak survives a day with no commits only if the
 * last active day was yesterday; two quiet days break it.
 */
export function computeStreak(
  activeDayKeys: Iterable<string>,
  today = new Date(),
): StreakSummary {
  const days = [...new Set(activeDayKeys)].map(dayNumber).sort((a, b) => a - b);
  if (days.length === 0) {
    return { current: 0, longest: 0, lastActive: null, activeDays: 0 };
  }

  const active = new Set(days);
  const todayNumber = dayNumber(dayKey(today));

  let current = 0;
  let cursor = active.has(todayNumber)
    ? todayNumber
    : active.has(todayNumber - 1)
      ? todayNumber - 1
      : null;

  if (cursor !== null) {
    while (active.has(cursor)) {
      current += 1;
      cursor -= 1;
    }
  }

  let longest = 1;
  let run = 1;
  for (let index = 1; index < days.length; index += 1) {
    if (days[index] === days[index - 1] + 1) {
      run += 1;
      longest = Math.max(longest, run);
    } else {
      run = 1;
    }
  }

  return {
    current,
    longest,
    lastActive: days.length ? keyFromDayNumber(days[days.length - 1]) : null,
    activeDays: days.length,
  };
}

function keyFromDayNumber(day: number): string {
  const date = new Date(day * 86_400_000);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dayOfMonth = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${dayOfMonth}`;
}

export function activeDayKeys(commits: readonly { date: Date }[]): string[] {
  return commits.map((commit) => dayKey(commit.date));
}
