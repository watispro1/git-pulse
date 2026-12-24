import { loadEffectiveConfig } from '../config/config.js';
import { readLocalBranches } from '../git/repository.js';
import { analyzeBranches } from '../metrics/branches.js';
import { renderBranchesReport } from '../ui/branches.js';
import { printJson, repoJson, requireRepo, resolveCwd } from './common.js';

export interface BranchesOptions {
  base?: string;
  staleDays?: number;
  json?: boolean;
  cwd?: string;
}

export async function runBranches(options: BranchesOptions = {}): Promise<void> {
  const json = Boolean(options.json);
  const cwd = resolveCwd(options.cwd);
  const staleDays = options.staleDays ?? 30;
  const now = new Date();

  const snapshot = await requireRepo({ cwd, maxCommits: 1 }, { json });
  const { config } = loadEffectiveConfig(snapshot.root);
  const { base, branches } = await readLocalBranches(snapshot.root, {
    base: options.base ?? config.defaultBranch,
  });
  const report = analyzeBranches(branches, { base, staleDays, now });

  if (json) {
    printJson({
      command: 'branches',
      generatedAt: now.toISOString(),
      repo: repoJson(snapshot),
      base: report.base,
      staleDays: report.staleDays,
      totals: report.totals,
      branches: report.branches.map((branch) => ({
        name: branch.name,
        current: branch.current,
        status: branch.status,
        shortHash: branch.shortHash,
        lastCommitDate: branch.lastCommitDate.toISOString(),
        ageDays: branch.ageDays,
        lastAuthor: branch.lastAuthor,
        lastSubject: branch.lastSubject,
        upstream: branch.upstream,
        ahead: branch.ahead,
        behind: branch.behind,
        mergedIntoBase: branch.mergedIntoBase,
      })),
    });
    return;
  }

  process.stdout.write(
    renderBranchesReport({
      repo: snapshot,
      report,
      now,
      width: process.stdout.columns ?? 120,
    }),
  );
}
