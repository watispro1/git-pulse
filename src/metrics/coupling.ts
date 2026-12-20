import type { Commit } from '../git/types.js';

export interface CouplingPair {
  fileA: string;
  fileB: string;
  coChanges: number;
  commitsA: number;
  commitsB: number;
  /** Percentage of the less-frequently-changed file's commits that also touched the other file (0-100). */
  couplingPercent: number;
  /** Jaccard similarity: coChanges / (commitsA + commitsB - coChanges), 0-100. */
  jaccardPercent: number;
  /** True when the two files live in different top-level or parent directories. */
  crossDirectory: boolean;
}

export interface CouplingOptions {
  /** Maximum number of pairs to return (default 10). */
  top?: number;
  /** Minimum co-change count required to include a pair (default 2). */
  minCommits?: number;
  /** Skip bulk commits touching more than this many files to avoid formatting noise (default 40). */
  maxFilesPerCommit?: number;
}

export interface CouplingSummary {
  pairs: CouplingPair[];
  analyzedCommits: number;
  skippedBulkCommits: number;
}

function parentDir(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

/**
 * Detect temporal (change) coupling: pairs of files that repeatedly change
 * together in the same commits. Pure, deterministic, offline-only.
 */
export function computeTemporalCoupling(
  commits: readonly Commit[],
  options: CouplingOptions = {},
): CouplingSummary {
  const top = Math.max(0, options.top ?? 10);
  const minCommits = Math.max(1, options.minCommits ?? 2);
  const maxFilesPerCommit = Math.max(2, options.maxFilesPerCommit ?? 40);

  const fileCommitCounts = new Map<string, number>();
  const pairCounts = new Map<string, { fileA: string; fileB: string; count: number }>();

  let analyzedCommits = 0;
  let skippedBulkCommits = 0;

  for (const commit of commits) {
    const uniquePaths = [...new Set(commit.files.map((file) => file.path))].sort();
    if (uniquePaths.length < 2) {
      if (uniquePaths.length === 1) {
        analyzedCommits += 1;
        fileCommitCounts.set(uniquePaths[0], (fileCommitCounts.get(uniquePaths[0]) ?? 0) + 1);
      }
      continue;
    }

    if (uniquePaths.length > maxFilesPerCommit) {
      skippedBulkCommits += 1;
      continue;
    }

    analyzedCommits += 1;
    for (const path of uniquePaths) {
      fileCommitCounts.set(path, (fileCommitCounts.get(path) ?? 0) + 1);
    }

    for (let i = 0; i < uniquePaths.length; i += 1) {
      for (let j = i + 1; j < uniquePaths.length; j += 1) {
        const fileA = uniquePaths[i];
        const fileB = uniquePaths[j];
        const key = `${fileA}\x00${fileB}`;
        const existing = pairCounts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          pairCounts.set(key, { fileA, fileB, count: 1 });
        }
      }
    }
  }

  const pairs: CouplingPair[] = [];
  for (const entry of pairCounts.values()) {
    if (entry.count < minCommits) continue;
    const commitsA = fileCommitCounts.get(entry.fileA) ?? entry.count;
    const commitsB = fileCommitCounts.get(entry.fileB) ?? entry.count;
    const minCount = Math.min(commitsA, commitsB);
    const unionCount = commitsA + commitsB - entry.count;

    const couplingPercent = minCount > 0 ? Math.round((entry.count / minCount) * 100) : 0;
    const jaccardPercent = unionCount > 0 ? Math.round((entry.count / unionCount) * 100) : 0;

    pairs.push({
      fileA: entry.fileA,
      fileB: entry.fileB,
      coChanges: entry.count,
      commitsA,
      commitsB,
      couplingPercent,
      jaccardPercent,
      crossDirectory: parentDir(entry.fileA) !== parentDir(entry.fileB),
    });
  }

  pairs.sort(
    (a, b) =>
      b.coChanges - a.coChanges ||
      b.couplingPercent - a.couplingPercent ||
      b.jaccardPercent - a.jaccardPercent ||
      a.fileA.localeCompare(b.fileA) ||
      a.fileB.localeCompare(b.fileB),
  );

  return {
    pairs: pairs.slice(0, top),
    analyzedCommits,
    skippedBulkCommits,
  };
}
