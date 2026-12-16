import type { Commit } from '../git/types.js';
import { collectFileChurn, rankHotspots, type FileChurn, type Hotspot } from './hotspots.js';
import { summarize, topAuthors, type AuthorStat, type Totals } from './stats.js';

export interface ReviewFile extends FileChurn {
  /** Lines of code, when the file could be read. */
  lines?: number;
  /** Hotspot score, 0-100. */
  score?: number;
  level?: Hotspot['level'];
}

export interface ReviewSummary {
  totals: Totals;
  /** Top changed files, ordered by churn. */
  files: ReviewFile[];
  authors: AuthorStat[];
  /** Deterministic notes that tell a reviewer where to look first. */
  focus: string[];
}

export interface BuildReviewOptions {
  /** Line counts keyed by file path, used for the size part of hotspot scoring. */
  sizes?: ReadonlyMap<string, number>;
  now?: Date;
  topFiles?: number;
  topAuthors?: number;
  truncated?: boolean;
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export interface ReviewFocusInput {
  totals: Totals;
  files: readonly ReviewFile[];
  commits: readonly Commit[];
  truncated?: boolean;
}

export function buildReviewFocus(input: ReviewFocusInput): string[] {
  const { totals, files, commits, truncated } = input;
  if (commits.length === 0) return [];

  const focus: string[] = [];

  if (truncated) {
    focus.push(
      `History scan stopped at ${plural(totals.commits, 'commit')}. Raise --max-commits to review more.`,
    );
  }
  if (totals.commits >= 10) {
    focus.push(
      `${plural(totals.commits, 'commit')} on this branch; review by commit or by area.`,
    );
  }
  if (totals.filesChanged >= 10) {
    focus.push(`Touches ${plural(totals.filesChanged, 'file')}; split the review by area.`);
  }

  const totalChurn = totals.insertions + totals.deletions;
  if (totalChurn >= 500) {
    focus.push(
      `Large diff: +${totals.insertions.toLocaleString('en-US')} / -${totals.deletions.toLocaleString('en-US')} lines. Start with the highest-churn files.`,
    );
  }

  const top = files[0];
  if (top) {
    const scoreNote = typeof top.score === 'number' ? `, score ${top.score}` : '';
    const delta = `+${top.insertions.toLocaleString('en-US')} / -${top.deletions.toLocaleString('en-US')}`;
    if (top.churn >= 300) {
      focus.push(
        `Large file change: ${top.path} (${plural(top.commits, 'commit')}, ${delta}${scoreNote}).`,
      );
    } else if (top.churn >= 100 || (top.score ?? 0) >= 60) {
      focus.push(
        `Review ${top.path} first (${plural(top.commits, 'commit')}, ${delta}${scoreNote}).`,
      );
    }
  }

  const nextHotspot = files
    .slice(1)
    .find((file) => typeof file.score === 'number' && file.score >= 60);
  if (nextHotspot && typeof nextHotspot.score === 'number') {
    focus.push(
      `High hotspot: ${nextHotspot.path} (score ${nextHotspot.score}, ${plural(nextHotspot.commits, 'commit')}).`,
    );
  }

  if (totals.authors >= 4) {
    focus.push(`${plural(totals.authors, 'author')} contributed; ask each author for context.`);
  }

  if (focus.length === 0) {
    focus.push(
      `Small change: ${plural(totals.commits, 'commit')} across ${plural(totals.filesChanged, 'file')}. Quick review.`,
    );
  }

  return focus;
}

/**
 * Build the local, deterministic summary for `git-pulse review`.
 * No AI, no network and no git calls: everything comes from parsed commits.
 */
export function buildReview(
  commits: readonly Commit[],
  options: BuildReviewOptions = {},
): ReviewSummary {
  const now = options.now ?? new Date();
  const topFiles = Math.max(0, Math.floor(options.topFiles ?? 15));
  const topAuthorCount = Math.max(0, Math.floor(options.topAuthors ?? 5));

  const totals = summarize(commits);
  const authors = topAuthors(commits, topAuthorCount);
  const churn = collectFileChurn(commits);
  const candidates = churn.slice(0, topFiles);

  const sizedCandidates = candidates.map((file) => {
    const lines = options.sizes?.get(file.path);
    return typeof lines === 'number' && lines > 0 ? { ...file, lines } : { ...file };
  });
  const scored = rankHotspots(sizedCandidates, { top: sizedCandidates.length, now });
  const scoreByPath = new Map(scored.map((hotspot) => [hotspot.path, hotspot]));

  const files: ReviewFile[] = candidates.map((file) => {
    const entry: ReviewFile = { ...file };
    const lines = options.sizes?.get(file.path);
    if (typeof lines === 'number' && lines > 0) entry.lines = lines;
    const hotspot = scoreByPath.get(file.path);
    if (hotspot) {
      entry.score = hotspot.score;
      entry.level = hotspot.level;
    }
    return entry;
  });

  return {
    totals,
    files,
    authors,
    focus: buildReviewFocus({
      totals,
      files,
      commits,
      truncated: options.truncated,
    }),
  };
}
