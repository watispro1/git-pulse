import type { Commit } from '../git/types.js';
import { dayKey } from './streaks.js';

export interface Totals {
  commits: number;
  insertions: number;
  deletions: number;
  /** Unique paths touched. */
  filesChanged: number;
  authors: number;
  activeDays: number;
}

export function summarize(commits: readonly Commit[]): Totals {
  const files = new Set<string>();
  const authors = new Set<string>();
  const days = new Set<string>();
  let insertions = 0;
  let deletions = 0;

  for (const commit of commits) {
    insertions += commit.insertions;
    deletions += commit.deletions;
    authors.add(commit.email || commit.author);
    days.add(dayKey(commit.date));
    for (const file of commit.files) files.add(file.path);
  }

  return {
    commits: commits.length,
    insertions,
    deletions,
    filesChanged: files.size,
    authors: authors.size,
    activeDays: days.size,
  };
}

export function commitsBetween(
  commits: readonly Commit[],
  from: Date,
  to: Date,
): Commit[] {
  return commits.filter(
    (commit) => commit.date.getTime() >= from.getTime() && commit.date.getTime() <= to.getTime(),
  );
}

export interface AuthorStat {
  name: string;
  email: string;
  commits: number;
  insertions: number;
  deletions: number;
}

export function topAuthors(commits: readonly Commit[], limit = 5): AuthorStat[] {
  const byEmail = new Map<string, AuthorStat>();

  for (const commit of commits) {
    const key = commit.email || commit.author;
    const existing = byEmail.get(key);
    if (existing) {
      existing.commits += 1;
      existing.insertions += commit.insertions;
      existing.deletions += commit.deletions;
    } else {
      byEmail.set(key, {
        name: commit.author,
        email: commit.email,
        commits: 1,
        insertions: commit.insertions,
        deletions: commit.deletions,
      });
    }
  }

  return [...byEmail.values()]
    .sort((a, b) => b.commits - a.commits || b.insertions - a.insertions)
    .slice(0, Math.max(0, limit));
}

export interface HourBucket {
  hour: number;
  commits: number;
}

/** Commit counts per local hour of day, 0-23. */
export function busiestHours(commits: readonly Commit[]): HourBucket[] {
  const buckets: HourBucket[] = Array.from({ length: 24 }, (_value, hour) => ({
    hour,
    commits: 0,
  }));
  for (const commit of commits) buckets[commit.date.getHours()].commits += 1;
  return buckets;
}

export function peakHour(buckets: readonly HourBucket[]): HourBucket | null {
  return buckets.reduce<HourBucket | null>((best, bucket) => {
    if (bucket.commits === 0) return best;
    if (!best || bucket.commits > best.commits) return bucket;
    return best;
  }, null);
}

export interface DayCount {
  key: string;
  date: Date;
  commits: number;
}

/** Daily commit counts for the last `days` days, oldest first, including today. */
export function dailyCounts(
  commits: readonly { date: Date }[],
  days: number,
  end = new Date(),
): DayCount[] {
  const counts = new Map<string, number>();
  for (const commit of commits) {
    const key = dayKey(commit.date);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const result: DayCount[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(end.getFullYear(), end.getMonth(), end.getDate() - offset);
    const key = dayKey(date);
    result.push({ key, date, commits: counts.get(key) ?? 0 });
  }
  return result;
}

/** Share of a total, 0-100, safe for zero. */
export function share(value: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((value / total) * 100);
}

export interface CategoryStat {
  category: string;
  commits: number;
  share: number;
}

/** Count commits by inferred category (feat/fix/docs/etc.), sorted descending. */
export function commitTypeBreakdown(
  commits: readonly Commit[],
  classify: (subject: string) => string,
): CategoryStat[] {
  if (commits.length === 0) return [];
  const counts = new Map<string, number>();
  for (const commit of commits) {
    const category = classify(commit.subject);
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([category, count]) => ({
      category,
      commits: count,
      share: share(count, commits.length),
    }))
    .sort((a, b) => b.commits - a.commits || a.category.localeCompare(b.category));
}
