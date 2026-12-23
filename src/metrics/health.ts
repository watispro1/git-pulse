import type { Commit, LocalBranch, WorkingTreeStatus } from '../git/types.js';
import type { Hotspot } from './hotspots.js';
import { isMergeCommit } from '../git/parse.js';
import { summarize, topAuthors } from './stats.js';

export type HealthGrade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface HealthDimension {
  key: 'busFactor' | 'commitHygiene' | 'hotspotBalance' | 'cadence' | 'repoHygiene';
  label: string;
  score: number;
  weight: number;
  weightedPoints: number;
  status: 'good' | 'warn' | 'risk';
  detail: string;
  factors: string[];
}

export interface KnowledgeSilo {
  path: string;
  owner: string;
  ownershipShare: number;
  commits: number;
  churn: number;
  score: number;
}

export interface HealthReport {
  score: number;
  grade: HealthGrade;
  busFactor: number;
  conventionalRatio: number;
  dimensions: HealthDimension[];
  silos: KnowledgeSilo[];
  recommendations: string[];
}

export interface BuildHealthInput {
  commits: readonly Commit[];
  hotspots: readonly Hotspot[];
  workingTree?: WorkingTreeStatus;
  branches?: readonly LocalBranch[];
  staleBranchDays?: number;
  now?: Date;
}

const CONVENTIONAL_RE =
  /^(feat|fix|perf|docs|refactor|test|build|ci|chore|style|revert|security)(\([^)]*\))?!?:\s+\S/i;
const WIP_RE = /^(wip\b|temp\b|fixup!|squash!|asdf|test$|misc$|\.+)/i;

export function scoreToGrade(score: number): HealthGrade {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function dimensionStatus(score: number): HealthDimension['status'] {
  if (score >= 75) return 'good';
  if (score >= 50) return 'warn';
  return 'risk';
}

/**
 * Compute bus factor: the minimum number of contributors responsible for at
 * least 50% of scanned commits. Returns 0 for empty history.
 */
export function computeBusFactor(commits: readonly Commit[]): number {
  if (commits.length === 0) return 0;
  const authors = topAuthors(commits, 500);
  const threshold = commits.length * 0.5;
  let cumulative = 0;
  let count = 0;
  for (const author of authors) {
    cumulative += author.commits;
    count += 1;
    if (cumulative >= threshold) break;
  }
  return count;
}

/**
 * Identify knowledge silos: high-churn hotspot files where a single author
 * accounts for >= 80% of commits (with at least 3 commits).
 */
export function findKnowledgeSilos(
  commits: readonly Commit[],
  hotspots: readonly Hotspot[],
  limit = 5,
): KnowledgeSilo[] {
  if (commits.length === 0 || hotspots.length === 0 || limit <= 0) return [];

  const fileAuthors = new Map<string, Map<string, { name: string; count: number }>>();
  for (const commit of commits) {
    const key = commit.email || commit.author;
    for (const file of commit.files) {
      let counts = fileAuthors.get(file.path);
      if (!counts) {
        counts = new Map();
        fileAuthors.set(file.path, counts);
      }
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, { name: commit.author, count: 1 });
      }
    }
  }

  const silos: KnowledgeSilo[] = [];
  for (const hotspot of hotspots) {
    if (hotspot.commits < 3 || hotspot.score < 25) continue;
    const counts = fileAuthors.get(hotspot.path);
    if (!counts || counts.size === 0) continue;

    let topOwner = { name: 'Unknown', count: 0 };
    let total = 0;
    for (const entry of counts.values()) {
      total += entry.count;
      if (entry.count > topOwner.count) topOwner = entry;
    }

    if (total === 0) continue;
    const share = Math.round((topOwner.count / total) * 100);
    if (share >= 80) {
      silos.push({
        path: hotspot.path,
        owner: topOwner.name,
        ownershipShare: share,
        commits: hotspot.commits,
        churn: hotspot.churn,
        score: hotspot.score,
      });
    }
  }

  return silos
    .sort((a, b) => b.score - a.score || b.churn - a.churn || a.path.localeCompare(b.path))
    .slice(0, limit);
}

function weighted(score: number, weight: number): number {
  return Math.round(score * weight) / 100;
}

/**
 * Compute an explainable 0-100 Repository Health Score across 5 dimensions.
 * Pure, deterministic, offline-only.
 */
export function buildHealthReport(input: BuildHealthInput): HealthReport {
  const now = input.now ?? new Date();
  const staleDays = input.staleBranchDays ?? 30;
  const commits = input.commits;
  const totals = summarize(commits);

  if (commits.length === 0) {
    const emptyDimensions: HealthDimension[] = [
      {
        key: 'busFactor',
        label: 'Bus Factor',
        score: 0,
        weight: 25,
        weightedPoints: weighted(0, 25),
        status: 'warn',
        detail: 'No commits yet',
        factors: ['No commits scanned yet'],
      },
      {
        key: 'commitHygiene',
        label: 'Commit Hygiene',
        score: 0,
        weight: 20,
        weightedPoints: weighted(0, 20),
        status: 'warn',
        detail: 'No commits yet',
        factors: ['No commits scanned yet'],
      },
      {
        key: 'hotspotBalance',
        label: 'Hotspot Balance',
        score: 100,
        weight: 20,
        weightedPoints: weighted(100, 20),
        status: 'good',
        detail: 'No churn yet',
        factors: ['No file churn recorded yet'],
      },
      {
        key: 'cadence',
        label: 'Activity Cadence',
        score: 0,
        weight: 20,
        weightedPoints: weighted(0, 20),
        status: 'warn',
        detail: 'No recent activity',
        factors: ['No commits recorded yet'],
      },
      {
        key: 'repoHygiene',
        label: 'Repo Hygiene',
        score: 100,
        weight: 15,
        weightedPoints: weighted(100, 15),
        status: 'good',
        detail: 'Clean starting state',
        factors: ['Clean starting state'],
      },
    ];
    return {
      score: 0,
      grade: 'F',
      busFactor: 0,
      conventionalRatio: 0,
      dimensions: emptyDimensions,
      silos: [],
      recommendations: ['Make your first commit to start tracking repository health.'],
    };
  }

  // 1. Bus Factor & Knowledge Distribution (25%)
  const busFactor = computeBusFactor(commits);
  const silos = findKnowledgeSilos(commits, input.hotspots, 5);
  let busScore: number;
  const busFactors: string[] = [];
  if (totals.authors <= 1) {
    // Solo repo: neutral-good baseline so solo developers are not unfairly crushed,
    // while still honestly reporting bus factor = 1.
    busScore = 62;
    busFactors.push('Solo repository neutral baseline: 62 (bus factor 1)');
  } else if (busFactor >= 4) {
    busScore = 98;
    busFactors.push(`Base 98 (bus factor ${busFactor} across ${totals.authors} authors)`);
  } else if (busFactor === 3) {
    busScore = 88;
    busFactors.push(`Base 88 (bus factor 3 across ${totals.authors} authors)`);
  } else if (busFactor === 2) {
    busScore = 76;
    busFactors.push(`Base 76 (bus factor 2 across ${totals.authors} authors)`);
  } else {
    busScore = 48;
    busFactors.push(`Base 48 (bus factor 1 across ${totals.authors} authors)`);
  }
  if (totals.authors > 1 && silos.length > 0) {
    const siloPenalty = Math.min(20, silos.length * 5);
    busScore = Math.max(25, busScore - siloPenalty);
    busFactors.push(
      `-${siloPenalty} pts (${silos.length} knowledge silo${silos.length === 1 ? '' : 's'}, cap -20, floor 25)`,
    );
  }
  const busDetail =
    totals.authors <= 1
      ? `Solo repository (bus factor 1)`
      : `Bus factor ${busFactor} across ${totals.authors} authors${silos.length > 0 ? ` · ${silos.length} silo${silos.length === 1 ? '' : 's'}` : ''}`;

  // 2. Commit Hygiene (20%)
  const nonMerge = commits.filter((c) => !isMergeCommit(c));
  const hygieneBase = nonMerge.length > 0 ? nonMerge : commits;
  const conventionalCount = hygieneBase.filter((c) => CONVENTIONAL_RE.test(c.subject.trim())).length;
  const descriptiveCount = hygieneBase.filter((c) => c.subject.trim().length >= 12).length;
  const wipCount = hygieneBase.filter((c) => WIP_RE.test(c.subject.trim())).length;

  const conventionalRatio = Math.round((conventionalCount / hygieneBase.length) * 100);
  const descriptiveRatio = descriptiveCount / hygieneBase.length;
  const wipRatio = wipCount / hygieneBase.length;

  const hygieneScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(conventionalRatio * 0.45 + descriptiveRatio * 100 * 0.45 + (1 - wipRatio) * 10),
    ),
  );
  const hygieneDetail = `${conventionalRatio}% conventional · ${Math.round(descriptiveRatio * 100)}% descriptive${wipCount > 0 ? ` · ${wipCount} WIP/noise` : ''}`;
  const hygieneFactors = [
    `Conventional subjects: ${conventionalRatio}% × 0.45`,
    `Descriptive subjects (>= 12 chars): ${Math.round(descriptiveRatio * 100)}% × 0.45`,
    `Low WIP/noise (${wipCount}/${hygieneBase.length} commits): ${Math.round((1 - wipRatio) * 100)}% × 0.10`,
  ];

  // 3. Hotspot Balance (20%)
  const highHotspots = input.hotspots.filter((h) => h.level === 'high');
  const maxHotspotScore = input.hotspots[0]?.score ?? 0;
  let hotspotScore = 95;
  const hotspotFactors: string[] = [];
  if (highHotspots.length > 0) {
    const countPenalty = highHotspots.length * 12;
    const peakPenalty = Math.max(0, maxHotspotScore - 75);
    hotspotScore = Math.max(30, 92 - countPenalty - peakPenalty);
    hotspotFactors.push(
      `Base 92 - ${countPenalty} (${highHotspots.length} high hotspot${highHotspots.length === 1 ? '' : 's'} × 12)${peakPenalty > 0 ? ` - ${peakPenalty} (peak ${maxHotspotScore} above 75)` : ''} (floor 30)`,
    );
  } else if (maxHotspotScore >= 40) {
    hotspotScore = 82;
    hotspotFactors.push(`No high hotspots; moderate peak score ${maxHotspotScore} (>= 40) → 82`);
  } else {
    hotspotFactors.push(`No high hotspots; low peak score ${maxHotspotScore} (< 40) → 95`);
  }
  const hotspotDetail =
    highHotspots.length === 0
      ? `No critical hotspots (peak score ${maxHotspotScore})`
      : `${highHotspots.length} high-risk hotspot${highHotspots.length === 1 ? '' : 's'} (peak ${maxHotspotScore})`;

  // 4. Activity Cadence (20%)
  const ms14d = 14 * 86_400_000;
  const recent14 = commits.filter((c) => now.getTime() - c.date.getTime() <= ms14d).length;
  const prior14 = commits.filter((c) => {
    const age = now.getTime() - c.date.getTime();
    return age > ms14d && age <= ms14d * 2;
  }).length;
  const newestAgeDays = Math.max(0, (now.getTime() - commits[0].date.getTime()) / 86_400_000);

  let cadenceScore = 80;
  let cadenceBand: string;
  if (newestAgeDays <= 3 && recent14 >= 3) {
    cadenceScore = 95;
    cadenceBand = 'Active (<= 3d since last commit and >= 3 commits in 14d) → 95';
  } else if (newestAgeDays <= 7 && recent14 >= 1) {
    cadenceScore = 84;
    cadenceBand = 'Steady (<= 7d since last commit and >= 1 commit in 14d) → 84';
  } else if (newestAgeDays <= 30) {
    cadenceScore = 68;
    cadenceBand = 'Occasional (last commit <= 30d ago) → 68';
  } else if (newestAgeDays <= 90) {
    cadenceScore = 45;
    cadenceBand = 'Quiet (last commit 31–90d ago) → 45';
  } else {
    cadenceScore = 25;
    cadenceBand = 'Dormant (last commit > 90d ago) → 25';
  }
  const cadenceDetail =
    recent14 > 0
      ? `${recent14} commit${recent14 === 1 ? '' : 's'} in last 14d (prior 14d: ${prior14})`
      : `Last commit ${Math.round(newestAgeDays)}d ago`;
  const cadenceFactors = [
    cadenceBand,
    `Last commit ${Math.round(newestAgeDays)}d ago · ${recent14} in last 14d (prior 14d: ${prior14})`,
  ];

  // 5. Repo Hygiene (Working Tree + Branches) (15%)
  let repoScore = 100;
  const repoNotes: string[] = [];
  const repoFactors: string[] = ['Base 100 (floor 20)'];

  if (input.workingTree && !input.workingTree.clean) {
    const dirtyCount =
      input.workingTree.staged + input.workingTree.unstaged + input.workingTree.untracked;
    const dirtyPenalty = Math.min(25, Math.ceil(dirtyCount * 2.5));
    repoScore -= dirtyPenalty;
    repoNotes.push(`${dirtyCount} uncommitted change${dirtyCount === 1 ? '' : 's'}`);
    repoFactors.push(
      `-${dirtyPenalty} pts (${dirtyCount} uncommitted change${dirtyCount === 1 ? '' : 's'}, cap -25)`,
    );
  }

  let staleCount = 0;
  let mergedCount = 0;
  if (input.branches && input.branches.length > 0) {
    for (const branch of input.branches) {
      if (branch.current) continue;
      const ageDays = (now.getTime() - branch.lastCommitDate.getTime()) / 86_400_000;
      if (branch.mergedIntoBase) mergedCount += 1;
      if (ageDays >= staleDays) staleCount += 1;
    }
    if (staleCount > 0) {
      const stalePenalty = Math.min(30, staleCount * 6);
      repoScore -= stalePenalty;
      repoNotes.push(`${staleCount} stale branch${staleCount === 1 ? '' : 'es'}`);
      repoFactors.push(
        `-${stalePenalty} pts (${staleCount} stale branch${staleCount === 1 ? '' : 'es'} >= ${staleDays}d, cap -30)`,
      );
    }
    if (mergedCount > 0) {
      const mergedPenalty = Math.min(15, mergedCount * 4);
      repoScore -= mergedPenalty;
      repoNotes.push(`${mergedCount} merged branch${mergedCount === 1 ? '' : 'es'}`);
      repoFactors.push(
        `-${mergedPenalty} pts (${mergedCount} merged branch${mergedCount === 1 ? '' : 'es'}, cap -15)`,
      );
    }
  }

  if (repoFactors.length === 1) {
    repoFactors.push('Clean working tree and no stale or merged branches');
  }

  repoScore = Math.max(20, repoScore);
  const repoDetail = repoNotes.length > 0 ? repoNotes.join(' · ') : 'Clean tree & tidy branches';

  const dimensions: HealthDimension[] = [
    {
      key: 'busFactor',
      label: 'Bus Factor',
      score: busScore,
      weight: 25,
      weightedPoints: weighted(busScore, 25),
      status: dimensionStatus(busScore),
      detail: busDetail,
      factors: busFactors,
    },
    {
      key: 'commitHygiene',
      label: 'Commit Hygiene',
      score: hygieneScore,
      weight: 20,
      weightedPoints: weighted(hygieneScore, 20),
      status: dimensionStatus(hygieneScore),
      detail: hygieneDetail,
      factors: hygieneFactors,
    },
    {
      key: 'hotspotBalance',
      label: 'Hotspot Balance',
      score: hotspotScore,
      weight: 20,
      weightedPoints: weighted(hotspotScore, 20),
      status: dimensionStatus(hotspotScore),
      detail: hotspotDetail,
      factors: hotspotFactors,
    },
    {
      key: 'cadence',
      label: 'Activity Cadence',
      score: cadenceScore,
      weight: 20,
      weightedPoints: weighted(cadenceScore, 20),
      status: dimensionStatus(cadenceScore),
      detail: cadenceDetail,
      factors: cadenceFactors,
    },
    {
      key: 'repoHygiene',
      label: 'Repo Hygiene',
      score: repoScore,
      weight: 15,
      weightedPoints: weighted(repoScore, 15),
      status: dimensionStatus(repoScore),
      detail: repoDetail,
      factors: repoFactors,
    },
  ];

  const totalScore = Math.round(
    dimensions.reduce((sum, dim) => sum + (dim.score * dim.weight) / 100, 0),
  );

  const recommendations: string[] = [];
  if (totals.authors > 1 && busFactor === 1) {
    recommendations.push(
      'Bus factor is 1: pair-review or rotate ownership on core files to reduce single-person risk.',
    );
  }
  if (silos.length > 0 && totals.authors > 1) {
    recommendations.push(
      `Top knowledge silo: ${silos[0].path} (${silos[0].ownershipShare}% by ${silos[0].owner}). Share review ownership.`,
    );
  }
  if (conventionalRatio < 50) {
    recommendations.push(
      'Adopt Conventional Commits (feat:, fix:, refactor:) to sharpen automated changelogs and standups.',
    );
  }
  if (highHotspots.length > 0) {
    recommendations.push(
      `Refactor high-churn hotspot ${highHotspots[0].path} (score ${highHotspots[0].score}) or split its responsibilities.`,
    );
  }
  if (mergedCount > 0 || staleCount > 0) {
    recommendations.push(
      `Run \`git-pulse branches\` to inspect ${staleCount} stale and ${mergedCount} merged local branches.`,
    );
  }
  if (recommendations.length === 0) {
    recommendations.push('Repository health looks strong across all dimensions. Keep it up.');
  }

  return {
    score: totalScore,
    grade: scoreToGrade(totalScore),
    busFactor,
    conventionalRatio,
    dimensions,
    silos,
    recommendations,
  };
}
