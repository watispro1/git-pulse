import type { Commit } from '../git/types.js';
import { dayKey, dayNumber } from './streaks.js';

export type HeatmapLevel = 0 | 1 | 2 | 3 | 4;

export interface HeatmapDay {
  key: string;
  date: Date;
  count: number;
  level: HeatmapLevel;
}

export interface MonthLabel {
  weekIndex: number;
  label: string;
}

export interface Heatmap {
  /** Columns of 7 cells (Sunday first). Cells outside the range are null. */
  weeks: Array<Array<HeatmapDay | null>>;
  start: Date;
  end: Date;
  total: number;
  max: number;
  monthLabels: MonthLabel[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function levelForCount(count: number, max: number): HeatmapLevel {
  if (count <= 0) return 0;
  if (max <= 4) return Math.min(4, count) as HeatmapLevel;
  const ratio = count / max;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

/**
 * Build a GitHub-style grid for the last `months` calendar months, ending
 * today. Dates are local, like the commit counts.
 */
export function buildHeatmap(
  commits: readonly { date: Date }[],
  options: { now?: Date; months?: number } = {},
): Heatmap {
  const now = options.now ?? new Date();
  const months = Math.max(1, Math.floor(options.months ?? 12));

  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(end.getFullYear(), end.getMonth() - (months - 1), 1);
  // Include the whole final day, not only its first millisecond.
  const endExclusive = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);

  const countsByDay = new Map<string, number>();
  for (const commit of commits) {
    if (
      commit.date.getTime() < start.getTime() ||
      commit.date.getTime() >= endExclusive.getTime()
    ) {
      continue;
    }
    const key = dayKey(commit.date);
    countsByDay.set(key, (countsByDay.get(key) ?? 0) + 1);
  }

  const max = Math.max(0, ...countsByDay.values());
  const startNumber = dayNumber(dayKey(start));
  const endNumber = dayNumber(dayKey(end));

  // Go back to the Sunday on or before the first day of the range.
  const firstSunday = startNumber - new Date(start.getFullYear(), start.getMonth(), 1).getDay();

  const weeks: Array<Array<HeatmapDay | null>> = [];
  const monthLabels: MonthLabel[] = [];
  let lastLabelledMonth = -1;
  let total = 0;

  for (let weekStart = firstSunday; weekStart <= endNumber; weekStart += 7) {
    const week: Array<HeatmapDay | null> = [];

    for (let offset = 0; offset < 7; offset += 1) {
      const day = weekStart + offset;
      if (day < startNumber || day > endNumber) {
        week.push(null);
        continue;
      }

      const date = new Date(day * 86_400_000);
      const localDate = new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
      const key = dayKey(localDate);
      const count = countsByDay.get(key) ?? 0;
      total += count;
      week.push({ key, date: localDate, count, level: levelForCount(count, max) });

      if (week.length === 7 || offset === 0) {
        // Label the first visible day of a new month.
        const month = localDate.getMonth();
        if (month !== lastLabelledMonth && week.length === 1) {
          monthLabels.push({ weekIndex: weeks.length, label: MONTHS[month] });
          lastLabelledMonth = month;
        }
      }
    }

    weeks.push(week);
  }

  return { weeks, start, end, total, max, monthLabels };
}
