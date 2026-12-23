import { DEFAULT_MAX_COMMITS } from '../git/limits.js';
import { computeTemporalCoupling } from '../metrics/coupling.js';
import { renderCouplingReport } from '../ui/coupling.js';
import { printJson, repoJson, requireRepo, resolveCwd } from './common.js';

export interface CouplingOptions {
  top?: number;
  minCommits?: number;
  explain?: boolean;
  json?: boolean;
  maxCommits?: number;
  cwd?: string;
}

export async function runCoupling(options: CouplingOptions = {}): Promise<void> {
  const json = Boolean(options.json);
  const cwd = resolveCwd(options.cwd);
  const top = options.top ?? 10;
  const minCommits = options.minCommits ?? 2;
  const now = new Date();

  const snapshot = await requireRepo(
    { cwd, maxCommits: options.maxCommits ?? DEFAULT_MAX_COMMITS.coupling },
    { json },
  );

  const summary = computeTemporalCoupling(snapshot.commits, {
    top,
    minCommits,
  });

  if (json) {
    printJson({
      command: 'coupling',
      generatedAt: now.toISOString(),
      repo: repoJson(snapshot),
      minCommits,
      analyzedCommits: summary.analyzedCommits,
      skippedBulkCommits: summary.skippedBulkCommits,
      pairs: summary.pairs,
    });
    return;
  }

  process.stdout.write(
    renderCouplingReport({
      repo: snapshot,
      summary,
      minCommits,
      width: process.stdout.columns ?? 120,
      explain: Boolean(options.explain),
    }),
  );
}
