import { loadEffectiveConfig } from '../config/config.js';
import { DEFAULT_MAX_COMMITS } from '../git/limits.js';
import { readGitUserIdentity } from '../git/repository.js';
import { canonicalizeCommits, expandAuthorQueries } from '../metrics/author-identity.js';
import { buildAuthorStats } from '../metrics/author-stats.js';
import { parseSince, type ParsedSince } from '../metrics/ranges.js';
import { renderStatsReport } from '../ui/stats.js';
import { CliError, printJson, repoJson, requireRepo, resolveCwd } from './common.js';
import { commitJson } from './serialize.js';

export interface StatsOptions {
  author?: string;
  since?: string;
  json?: boolean;
  maxCommits?: number;
  cwd?: string;
}

export async function runStats(options: StatsOptions = {}): Promise<void> {
  const json = Boolean(options.json);
  const cwd = resolveCwd(options.cwd);
  const now = new Date();

  let window: ParsedSince | null = null;
  if (options.since) {
    window = parseSince(options.since, now);
  }

  const snapshot = await requireRepo(
    {
      cwd,
      ...(window ? { since: window.date } : {}),
      maxCommits: options.maxCommits ?? DEFAULT_MAX_COMMITS.standup,
    },
    { json },
  );
  const { config } = loadEffectiveConfig(snapshot.root);
  const canonicalCommits = canonicalizeCommits(snapshot.commits, config.authorAliases);

  const rawAuthorQuery = options.author?.trim();
  let authorQuery = rawAuthorQuery;
  let authorQueries: string[] = [];
  if (rawAuthorQuery) {
    const identity =
      rawAuthorQuery.toLowerCase() === 'me'
        ? await readGitUserIdentity(snapshot.root)
        : null;
    authorQueries = expandAuthorQueries(rawAuthorQuery, identity, config.authorAliases);
    if (rawAuthorQuery.toLowerCase() === 'me') {
      authorQuery = identity?.email ?? identity?.name ?? undefined;
      if (!authorQuery) {
        throw new CliError(
          'Could not resolve `--author me` because git user.name and user.email are not set.',
          'Set them with `git config user.name` / `git config user.email`, or pass an explicit name/email.',
        );
      }
    }
  }

  const stats = buildAuthorStats(canonicalCommits, authorQuery, { queries: authorQueries });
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
