import { basename } from 'node:path';
import Table from 'cli-table3';
import type { Commit, RepoSnapshot } from '../git/types.js';
import type { ReviewFile, ReviewSummary } from '../metrics/review.js';
import {
  formatDelta,
  formatNumber,
  plural,
  relativeTime,
  sectionHeader,
  truncate,
  truncatePath,
} from './format.js';
import { renderAuthorsTable } from './tables.js';
import { levelColor, pc, theme } from './theme.js';

const BORDERLESS = {
  top: '',
  'top-mid': '',
  'top-left': '',
  'top-right': '',
  bottom: '',
  'bottom-mid': '',
  'bottom-left': '',
  'bottom-right': '',
  left: '',
  'left-mid': '',
  mid: '',
  'mid-mid': '',
  right: '',
  'right-mid': '',
  middle: ' ',
};

export interface ReviewReportView {
  repo: RepoSnapshot;
  now: Date;
  base: string;
  review: ReviewSummary;
  commits: readonly Commit[];
  width?: number;
}

function repoLine(repo: RepoSnapshot): string {
  const branch = repo.detached
    ? theme.warn(`detached at ${repo.head ?? 'unknown'}`)
    : theme.accent(repo.branch ?? 'unknown branch');
  return `  ${pc.dim('repo')} ${pc.bold(basename(repo.root) || repo.root)} ${pc.dim('·')} ${branch}`;
}

function renderReviewFilesTable(
  files: readonly ReviewFile[],
  options: { width: number; now: Date },
): string[] {
  const { width, now } = options;
  const pathWidth = Math.max(11, Math.min(46, width - 59));

  const table = new Table({
    head: [
      pc.dim('FILE'),
      pc.dim('COMMITS'),
      pc.dim('CHANGED'),
      pc.dim('CHURN'),
      pc.dim('SCORE'),
      pc.dim('LAST'),
    ],
    colWidths: [pathWidth, 8, 16, 8, 6, 9],
    colAligns: ['left', 'right', 'right', 'right', 'right', 'right'],
    wordWrap: false,
    chars: BORDERLESS,
    style: { head: [], border: [], 'padding-left': 0, 'padding-right': 1 },
  });

  for (const file of files) {
    const score =
      typeof file.score === 'number'
        ? levelColor(file.level ?? 'low')(pc.bold(String(file.score)))
        : pc.dim('—');
    table.push([
      truncatePath(file.path, pathWidth - 1),
      String(file.commits),
      formatDelta(file.insertions, file.deletions),
      formatNumber(file.churn),
      score,
      pc.dim(relativeTime(file.lastTouched, now)),
    ]);
  }

  return table.toString().split('\n').map((line) => `  ${line.trimEnd()}`);
}

/** Full `git-pulse review` report, ready for stdout. */
export function renderReviewReport(view: ReviewReportView): string {
  const width = Math.max(64, view.width ?? 120);
  const lines: string[] = ['', `  ${theme.title('REVIEW')} ${pc.dim('·')} ${pc.bold(`${view.base}..HEAD`)}`];
  lines.push(repoLine(view.repo));

  if (view.review.totals.commits === 0) {
    lines.push(
      '',
      `  ${pc.dim(`No commits to review since ${view.base}.`)}`,
      '',
      `  ${pc.dim('Local only · no AI · git-pulse')}`,
      '',
    );
    return lines.join('\n');
  }

  const { totals, files, authors, focus } = view.review;
  lines.push('', sectionHeader('SUMMARY', width));
  lines.push(
    `  ${pc.bold(`${plural(totals.commits, 'commit')}`)} ${pc.dim('·')} ${plural(totals.filesChanged, 'file')} ${pc.dim('·')} ${plural(totals.authors, 'author')}`,
    `  ${formatDelta(totals.insertions, totals.deletions)} ${pc.dim('lines changed')}`,
  );

  if (focus.length > 0) {
    lines.push('', sectionHeader('REVIEW FOCUS', width));
    for (const note of focus) lines.push(`  ${theme.bullet('•')} ${note}`);
  }

  const shownFiles = files.length;
  const fileRight =
    totals.filesChanged > shownFiles
      ? `top ${shownFiles} of ${plural(totals.filesChanged, 'file')}`
      : plural(shownFiles, 'file');
  lines.push('', sectionHeader('CHANGED FILES', width, fileRight));
  if (files.length === 0) {
    lines.push(`  ${pc.dim('No file changes in these commits.')}`);
  } else {
    lines.push(...renderReviewFilesTable(files, { width, now: view.now }));
  }

  if (authors.length > 0) {
    lines.push(
      '',
      sectionHeader('AUTHORS', width, `${totals.authors} total`),
      ...renderAuthorsTable(authors, { width }),
    );
  }

  const latest = view.commits.slice(0, 10);
  const commitRight =
    view.commits.length > latest.length
      ? `latest ${latest.length} of ${plural(view.commits.length, 'commit')}`
      : plural(view.commits.length, 'commit');
  lines.push('', sectionHeader('COMMITS', width, commitRight));
  const subjectWidth = Math.max(24, width - 34);
  for (const commit of latest) {
    lines.push(
      `  ${pc.dim(commit.shortHash)}  ${truncate(commit.subject, subjectWidth)} ${pc.dim(`· ${commit.author}`)}`,
    );
  }

  if (view.repo.truncated) {
    lines.push(
      '',
      `  ${pc.yellow('!')} ${pc.dim(`Scanned the latest ${formatNumber(view.repo.maxCommits)} commits to stay fast. Use --max-commits to scan more.`)}`,
    );
  }

  lines.push('', `  ${pc.dim('Local only · no AI · git-pulse')}`, '');
  return lines.join('\n');
}
