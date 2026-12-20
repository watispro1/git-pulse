import { DEFAULT_MAX_COMMITS } from '../git/limits.js';
import { buildVelocityReport } from '../metrics/velocity.js';
import { renderVelocityReport } from '../ui/velocity.js';
import { printJson, repoJson, requireRepo, resolveCwd } from './common.js';

export interface VelocityOptions {
  weeks?: number;
  json?: boolean;
  maxCommits?: number;
  cwd?: string;
}

export async function runVelocity(options: VelocityOptions = {}): Promise<void> {
  const json = Boolean(options.json);
  const cwd = resolveCwd(options.cwd);
  const weeks = options.weeks ?? 8;
  const now = new Date();
  const since = new Date(now.getTime() - (weeks + 1) * 7 * 86_400_000);

  const snapshot = await requireRepo(
    {
      cwd,
      since,
      maxCommits: options.maxCommits ?? DEFAULT_MAX_COMMITS.velocity,
    },
    { json },
  );

  const report = buildVelocityReport(snapshot.commits, { weeks, now });

  if (json) {
    printJson({
      command: 'velocity',
      generatedAt: now.toISOString(),
      repo: repoJson(snapshot),
      weeks: report.weeks,
      totalCommits: report.totalCommits,
      averageCommitsPerWeek: report.averageCommitsPerWeek,
      peakWeek: report.peakWeek,
      trend: report.trend,
      trendDeltaPercent: report.trendDeltaPercent,
    });
    return;
  }

  process.stdout.write(
    renderVelocityReport({
      repo: snapshot,
      report,
      width: process.stdout.columns ?? 120,
    }),
  );
}
