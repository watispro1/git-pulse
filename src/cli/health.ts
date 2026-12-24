import { loadEffectiveConfig } from '../config/config.js';
import { readFileSizes } from '../git/file-signals.js';
import { DEFAULT_MAX_COMMITS } from '../git/limits.js';
import { readLocalBranches, readWorkingTreeStatus } from '../git/repository.js';
import { canonicalizeCommits } from '../metrics/author-identity.js';
import { buildHealthReport } from '../metrics/health.js';
import { collectFileChurn, rankHotspots } from '../metrics/hotspots.js';
import { shouldIgnorePath } from '../metrics/ignore.js';
import { renderHealthReport } from '../ui/health.js';
import { printJson, repoJson, requireRepo, resolveCwd } from './common.js';

export interface HealthOptions {
  staleDays?: number;
  explain?: boolean;
  json?: boolean;
  maxCommits?: number;
  cwd?: string;
}

export async function runHealth(options: HealthOptions = {}): Promise<void> {
  const json = Boolean(options.json);
  const cwd = resolveCwd(options.cwd);
  const now = new Date();
  const staleDays = options.staleDays ?? 30;

  const snapshot = await requireRepo(
    { cwd, maxCommits: options.maxCommits ?? DEFAULT_MAX_COMMITS.health },
    { json },
  );

  const { config } = loadEffectiveConfig(snapshot.root);
  const commits = canonicalizeCommits(snapshot.commits, config.authorAliases);
  const churnCandidates = collectFileChurn(commits)
    .filter((file) => !shouldIgnorePath(file.path, config.ignorePaths))
    .slice(0, 60);
  const [sizes, workingTree, branchData] = await Promise.all([
    readFileSizes(
      snapshot.root,
      churnCandidates.map((file) => file.path),
    ),
    readWorkingTreeStatus(snapshot.root),
    readLocalBranches(snapshot.root, { base: config.defaultBranch }),
  ]);

  const hotspots = rankHotspots(
    churnCandidates.map((file) => ({ ...file, lines: sizes.get(file.path) })),
    { top: 20, now },
  );

  const report = buildHealthReport({
    commits,
    hotspots,
    workingTree,
    branches: branchData.branches,
    staleBranchDays: staleDays,
    now,
  });

  if (json) {
    printJson({
      command: 'health',
      generatedAt: now.toISOString(),
      repo: repoJson(snapshot),
      workingTree,
      score: report.score,
      grade: report.grade,
      busFactor: report.busFactor,
      conventionalRatio: report.conventionalRatio,
      dimensions: report.dimensions,
      silos: report.silos,
      recommendations: report.recommendations,
    });
    return;
  }

  process.stdout.write(
    renderHealthReport({
      repo: snapshot,
      report,
      width: process.stdout.columns ?? 120,
      explain: Boolean(options.explain),
    }),
  );
}
