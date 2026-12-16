import type { Commit } from '../git/types.js';
import { collectFileChurn, type FileChurn } from './hotspots.js';
import { summarize, topAuthors, type AuthorStat, type Totals } from './stats.js';
import { repositoryAreas, type AreaStat } from './standup.js';

export interface AuthorStats {
  authorFilter: string | null;
  commits: Commit[];
  totals: Totals;
  authors: AuthorStat[];
  areas: AreaStat[];
  files: FileChurn[];
}

/** Trim a user query. Blank input means "all authors". */
export function normalizeAuthorFilter(query?: string | null): string | null {
  const trimmed = query?.trim() ?? '';
  return trimmed ? trimmed : null;
}

/**
 * Keep commits whose author name or email contains the query. Matching is
 * case-insensitive and deliberately simple so partial names and emails work.
 */
export function filterCommitsByAuthor(
  commits: readonly Commit[],
  query?: string | null,
): Commit[] {
  const needle = normalizeAuthorFilter(query)?.toLowerCase();
  if (!needle) return [...commits];
  return commits.filter(
    (commit) =>
      commit.author.toLowerCase().includes(needle) ||
      commit.email.toLowerCase().includes(needle),
  );
}

export function buildAuthorStats(
  commits: readonly Commit[],
  query?: string | null,
  options: { topFiles?: number } = {},
): AuthorStats {
  const authorFilter = normalizeAuthorFilter(query);
  const filtered = filterCommitsByAuthor(commits, authorFilter);
  const topFiles = Math.max(0, options.topFiles ?? 10);

  return {
    authorFilter,
    commits: filtered,
    totals: summarize(filtered),
    authors: topAuthors(filtered, filtered.length || 1),
    areas: repositoryAreas(filtered, 6),
    files: collectFileChurn(filtered).slice(0, topFiles),
  };
}
