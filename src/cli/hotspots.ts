import { readFileSizes } from '../git/file-signals.js';
import { DEFAULT_MAX_COMMITS } from '../git/limits.js';
import { collectFileChurn, rankHotspots } from '../metrics/hotspots.js';
import { summarize } from '../metrics/stats.js';
import { renderHotspotsReport } from '../ui/reports.js';
import { hotspotJson } from './serialize.js';
import { printJson, repoJson, requireRepo } from './common.js';

export interface HotspotsOptions {
  top?: number;
  json?: boolean;
  maxCommits?: number;
}

export async function runHotspots(options: HotspotsOptions): Promise<void> {
  const json = Boolean(options.json);
  const top = options.top ?? 10;
  const now = new Date();

  const snapshot = await requireRepo(
    { maxCommits: options.maxCommits ?? DEFAULT_MAX_COMMITS.hotspots },
    { json },
  );

  const churn = collectFileChurn(snapshot.commits);
  const candidates = churn.slice(0, 100);
  const sizes = await readFileSizes(
    snapshot.root,
    candidates.map((file) => file.path),
  );

  const hotspots = rankHotspots(
    candidates.map((file) => ({ ...file, lines: sizes.get(file.path) })),
    { top, now },
  );

  if (json) {
    printJson({
      command: 'hotspots',
      generatedAt: now.toISOString(),
      repo: repoJson(snapshot),
      totals: summarize(snapshot.commits),
      scannedFiles: churn.length,
      hotspots: hotspots.map(hotspotJson),
    });
    return;
  }

  if (snapshot.commits.length === 0) {
    process.stdout.write(
      `\n  No commits yet. Hotspots need a little history.\n\n`,
    );
    return;
  }

  process.stdout.write(
    renderHotspotsReport({
      repo: snapshot,
      hotspots,
      totals: summarize(snapshot.commits),
      fileCount: churn.length,
      width: process.stdout.columns ?? 120,
    }),
  );
}
