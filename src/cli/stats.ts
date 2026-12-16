import { DEFAULT_MAX_COMMITS } from '../git/limits.js';
import { buildAuthorStats } from '../metrics/author-stats.js';
import { parseSince, type ParsedSince } from '../metrics/ranges.js';
import { renderStatsReport } from '../ui/stats.js';
import { printJson, repoJson, requireRepo } from './common.js';
import { commitJson } from './serialize.js';

export interface StatsOptions {
  author?: string;
  since?: string;
  json?: boolean;
  maxCommits?: number;
}

export async function runStats(options: StatsOptions = {}): Promise<void> {
  const json = Boolean(options.json);
  const now = new Date();

  let window: ParsedSince | null = null;
  if (options.since) {
    window = parseSince(options.since, now);
  }

  const snapshot = await requireRepo(
    {
      ...(window ? { since: window.date } : {}),
      maxCommits: options.maxCommits ?? DEFAULT_MAX_COMMITS.standup,
    },
    { json },
  );

  const stats = buildAuthorStats(snapshot.commits, options.author);
  const rangeLabel =
    window?.label ??
    (snapshot.truncated
      ? `latest ${snapshot.commits.length} commits`
      : 'all scanned history');
  const range = {
    since: window ? window.date.toISOString() : null,
    until: now.toISOString(),
    label: rangeLabel,
  };

  if (json) {
    printJson({
      command: 'stats',
      generatedAt: now.toISOString(),
      repo: repoJson(snapshot),
      range,
      authorFilter: stats.authorFilter,
      totals: stats.totals,
      authors: stats.authors,
      areas: stats.areas,
      files: stats.files.map((file) => ({
        path: file.path,
        commits: file.commits,
        insertions: file.insertions,
        deletions: file.deletions,
        churn: file.churn,
        authors: file.authors,
        lastTouched: file.lastTouched.toISOString(),
      })),
      commits: stats.commits.map(commitJson),
    });
    return;
  }

  process.stdout.write(
    renderStatsReport({
      repo: snapshot,
      stats,
      rangeLabel,
      now,
      width: process.stdout.columns ?? 120,
    }),
  );
}
