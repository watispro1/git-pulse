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
 * Keep commits whose author name or email contains any query. Matching is
 * case-insensitive and deliberately simple so partial names, emails, and
 * expanded author aliases all work.
 */
export function filterCommitsByAuthor(
  commits: readonly Commit[],
  query?: string | readonly string[] | null,
): Commit[] {
  const needles = Array.isArray(query)
    ? query.map((item) => item.trim().toLowerCase()).filter(Boolean)
    : (() => {
        const single = normalizeAuthorFilter(query as string | null | undefined)?.toLowerCase();
        return single ? [single] : [];
      })();
  if (needles.length === 0) return [...commits];
  return commits.filter((commit) => {
    const authorLower = commit.author.toLowerCase();
    const emailLower = commit.email.toLowerCase();
    return needles.some(
      (needle) => authorLower.includes(needle) || emailLower.includes(needle),
    );
  });
}

export function buildAuthorStats(
  commits: readonly Commit[],
  query?: string | null,
  options: { topFiles?: number; queries?: readonly string[] } = {},
): AuthorStats {
  const authorFilter = normalizeAuthorFilter(query);
  const effectiveQuery =
    options.queries && options.queries.length > 0 ? options.queries : authorFilter;
  const filtered = filterCommitsByAuthor(commits, effectiveQuery);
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
