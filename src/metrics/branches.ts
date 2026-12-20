import type { LocalBranch } from '../git/types.js';

export type BranchStatus = 'current' | 'merged' | 'stale' | 'active';

export interface AnalyzedBranch extends LocalBranch {
  ageDays: number;
  status: BranchStatus;
}

export interface BranchReport {
  base: string | null;
  staleDays: number;
  totals: {
    total: number;
    active: number;
    stale: number;
    merged: number;
  };
  branches: AnalyzedBranch[];
}

export function analyzeBranches(
  branches: readonly LocalBranch[],
  options: { base?: string | null; staleDays?: number; now?: Date } = {},
): BranchReport {
  const now = options.now ?? new Date();
  const staleDays = Math.max(1, Math.floor(options.staleDays ?? 30));
  const base = options.base ?? null;

  let active = 0;
  let stale = 0;
  let merged = 0;

  const analyzed: AnalyzedBranch[] = branches.map((branch) => {
    const ageDays = Math.max(
      0,
      Math.floor((now.getTime() - branch.lastCommitDate.getTime()) / 86_400_000),
    );

    let status: BranchStatus;
    if (branch.current) {
      status = 'current';
      active += 1;
    } else if (branch.mergedIntoBase) {
      status = 'merged';
      merged += 1;
    } else if (ageDays >= staleDays) {
      status = 'stale';
      stale += 1;
    } else {
      status = 'active';
      active += 1;
    }

    return {
      ...branch,
      ageDays,
      status,
    };
  });

  // Order: current first, then active, then merged, then stale; newest first within group.
  const order: Record<BranchStatus, number> = {
    current: 0,
    active: 1,
    merged: 2,
    stale: 3,
  };

  analyzed.sort(
    (a, b) =>
      order[a.status] - order[b.status] ||
      b.lastCommitDate.getTime() - a.lastCommitDate.getTime() ||
      a.name.localeCompare(b.name),
  );

  return {
    base,
    staleDays,
    totals: {
      total: analyzed.length,
      active,
      stale,
      merged,
    },
    branches: analyzed,
  };
}
