import { loadEffectiveConfig } from '../config/config.js';
import { readFileSizes } from '../git/file-signals.js';
import { DEFAULT_MAX_COMMITS } from '../git/limits.js';
import { canonicalizeCommits } from '../metrics/author-identity.js';
import { collectFileChurn, rankHotspots } from '../metrics/hotspots.js';
import { shouldIgnorePath } from '../metrics/ignore.js';
import { parseSince } from '../metrics/ranges.js';
import { summarize } from '../metrics/stats.js';
import { renderHotspotsReport } from '../ui/reports.js';
import { hotspotJson } from './serialize.js';
import { printJson, repoJson, requireRepo, resolveCwd } from './common.js';

export interface HotspotsOptions {
  top?: number;
  since?: string;
  path?: string;
  explain?: boolean;
  json?: boolean;
  maxCommits?: number;
  cwd?: string;
}

export async function runHotspots(options: HotspotsOptions): Promise<void> {
  const json = Boolean(options.json);
  const cwd = resolveCwd(options.cwd);
  const top = options.top ?? 10;
  const now = new Date();
  const window = options.since ? parseSince(options.since, now) : null;
  const pathPrefix = options.path?.trim().replace(/\\/g, '/').replace(/^\.\//, '');

  const snapshot = await requireRepo(
    {
      cwd,
      since: window?.date,
      maxCommits: options.maxCommits ?? DEFAULT_MAX_COMMITS.hotspots,
    },
    { json },
  );

  const { config } = loadEffectiveConfig(snapshot.root);
  const commits = canonicalizeCommits(snapshot.commits, config.authorAliases);
  const allChurn = collectFileChurn(commits).filter(
    (file) => !shouldIgnorePath(file.path, config.ignorePaths),
  );
  const churn = pathPrefix
    ? allChurn.filter((file) => file.path.startsWith(pathPrefix))
    : allChurn;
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
      ...(window ? { since: window.date.toISOString(), rangeLabel: window.label } : {}),
      ...(pathPrefix ? { pathFilter: pathPrefix } : {}),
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
      explain: Boolean(options.explain),
    }),
  );
}
