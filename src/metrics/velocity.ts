import type { Commit } from '../git/types.js';
import { dayKey } from './streaks.js';

export interface WeekBucket {
  /** Start date (Monday) of the week, YYYY-MM-DD. */
  weekStart: string;
  commits: number;
  insertions: number;
  deletions: number;
  netLines: number;
  authors: number;
  filesChanged: number;
}

export type VelocityTrend = 'accelerating' | 'steady' | 'cooling';

export interface VelocityReport {
  weeks: WeekBucket[];
  totalCommits: number;
  averageCommitsPerWeek: number;
  peakWeek: WeekBucket | null;
  trend: VelocityTrend;
  /** Percentage change comparing the recent half of weeks against the prior half. */
  trendDeltaPercent: number;
}

/** Return the Monday (local time, 00:00) for a given date. */
function startOfIsoWeek(date: Date): Date {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = local.getDay(); // 0 = Sun, 1 = Mon, ...
  const diff = day === 0 ? -6 : 1 - day;
  local.setDate(local.getDate() + diff);
  return local;
}

/**
 * Group commits into weekly velocity buckets over the last `weekCount` weeks.
 * Pure, deterministic, oldest week first.
 */
export function buildVelocityReport(
  commits: readonly Commit[],
  options: { weeks?: number; now?: Date } = {},
): VelocityReport {
  const now = options.now ?? new Date();
  const weekCount = Math.max(2, Math.min(26, Math.floor(options.weeks ?? 8)));
  const currentMonday = startOfIsoWeek(now);

  const buckets = new Map<
    string,
    {
      weekStart: string;
      commits: number;
      insertions: number;
      deletions: number;
      authors: Set<string>;
      files: Set<string>;
    }
  >();

  const orderedKeys: string[] = [];
  for (let offset = weekCount - 1; offset >= 0; offset -= 1) {
    const monday = new Date(
      currentMonday.getFullYear(),
      currentMonday.getMonth(),
      currentMonday.getDate() - offset * 7,
    );
    const key = dayKey(monday);
    orderedKeys.push(key);
    buckets.set(key, {
      weekStart: key,
      commits: 0,
      insertions: 0,
      deletions: 0,
      authors: new Set(),
      files: new Set(),
    });
  }

  for (const commit of commits) {
    const key = dayKey(startOfIsoWeek(commit.date));
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.commits += 1;
    bucket.insertions += commit.insertions;
    bucket.deletions += commit.deletions;
    bucket.authors.add(commit.email || commit.author);
    for (const file of commit.files) bucket.files.add(file.path);
  }

  const weeks: WeekBucket[] = orderedKeys.map((key) => {
    const bucket = buckets.get(key)!;
    return {
      weekStart: bucket.weekStart,
      commits: bucket.commits,
      insertions: bucket.insertions,
      deletions: bucket.deletions,
      netLines: bucket.insertions - bucket.deletions,
      authors: bucket.authors.size,
      filesChanged: bucket.files.size,
    };
  });

  const totalCommits = weeks.reduce((sum, w) => sum + w.commits, 0);
  const averageCommitsPerWeek = Math.round((totalCommits / weeks.length) * 10) / 10;

  const peakWeek = weeks.reduce<WeekBucket | null>((best, week) => {
    if (week.commits === 0) return best;
    if (!best || week.commits > best.commits) return week;
    return best;
  }, null);

  // Compare recent half vs prior half of the window.
  const mid = Math.floor(weeks.length / 2);
  const priorSum = weeks.slice(0, mid).reduce((sum, w) => sum + w.commits, 0);
  const recentSum = weeks.slice(mid).reduce((sum, w) => sum + w.commits, 0);

  let trendDeltaPercent = 0;
  if (priorSum === 0 && recentSum > 0) {
    trendDeltaPercent = 100;
  } else if (priorSum > 0) {
    trendDeltaPercent = Math.round(((recentSum - priorSum) / priorSum) * 100);
  }

  let trend: VelocityTrend = 'steady';
  if (trendDeltaPercent >= 15) trend = 'accelerating';
  else if (trendDeltaPercent <= -15) trend = 'cooling';

  return {
    weeks,
    totalCommits,
    averageCommitsPerWeek,
    peakWeek,
    trend,
    trendDeltaPercent,
  };
}
