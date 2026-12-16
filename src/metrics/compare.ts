import type { Commit } from '../git/types.js';
import { collectFileChurn, type FileChurn } from './hotspots.js';
import { summarize, topAuthors, type AuthorStat, type Totals } from './stats.js';

export interface CompareSummary {
  from: string;
  to: string;
  rangeLabel: string;
  totals: Totals;
  files: FileChurn[];
  authors: AuthorStat[];
}

/**
 * Summarize the commits reachable from `to` but not from `from`. This is a
 * commit-level comparison, not a full tree diff: file status (added, modified,
 * removed) is intentionally not inferred from numstat data.
 */
export function buildCompareSummary(
  commits: readonly Commit[],
  from: string,
  to: string,
): CompareSummary {
  return {
    from,
    to,
    rangeLabel: `${from}..${to}`,
    totals: summarize(commits),
    files: collectFileChurn(commits),
    authors: topAuthors(commits, commits.length || 1),
  };
}
