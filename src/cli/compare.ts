import { resolveShortHash } from '../git/repository.js';
import { DEFAULT_MAX_COMMITS } from '../git/limits.js';
import { buildCompareSummary } from '../metrics/compare.js';
import { renderCompareReport } from '../ui/compare.js';
import { CliError, printJson, repoJson, requireRepo, resolveCwd } from './common.js';
import { commitJson } from './serialize.js';

export interface CompareOptions {
  json?: boolean;
  maxCommits?: number;
  cwd?: string;
}

export async function runCompare(
  from: string | undefined,
  to: string | undefined,
  options: CompareOptions = {},
): Promise<void> {
  const json = Boolean(options.json);
  const cwd = resolveCwd(options.cwd);

  if (!from || !to) {
    throw new CliError(
      'Missing comparison refs.',
      'Usage: git-pulse compare <from> <to> (for example: git-pulse compare v0.1.0 v0.1.1).',
    );
  }

  for (const [label, ref] of [
    ['from', from],
    ['to', to],
  ] as const) {
    const resolved = await resolveShortHash(ref, cwd);
    if (!resolved) {
      throw new CliError(
        `Cannot resolve ${label} ref "${ref}".`,
        'Use a branch, tag, or commit hash that exists in this repository.',
      );
    }
  }

  const snapshot = await requireRepo(
    {
      cwd,
      range: `${from}..${to}`,
      maxCommits: options.maxCommits ?? DEFAULT_MAX_COMMITS.changelog,
    },
    { json },
  );

  const summary = buildCompareSummary(snapshot.commits, from, to);
  const now = new Date();

  if (json) {
    printJson({
      command: 'compare',
      generatedAt: now.toISOString(),
      repo: repoJson(snapshot),
      from,
      to,
      range: { from, to, label: summary.rangeLabel },
      totals: summary.totals,
      files: summary.files.map((file) => ({
        path: file.path,
        commits: file.commits,
        insertions: file.insertions,
        deletions: file.deletions,
        churn: file.churn,
        authors: file.authors,
        lastTouched: file.lastTouched.toISOString(),
      })),
      authors: summary.authors,
      commits: snapshot.commits.map(commitJson),
    });
    return;
  }

  process.stdout.write(
    renderCompareReport({
      repo: snapshot,
      from,
      to,
      summary,
      commits: snapshot.commits,
      now,
      width: process.stdout.columns ?? 120,
    }),
  );
}
