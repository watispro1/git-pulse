import { basename } from 'node:path';
import Table from 'cli-table3';
import type { Commit, RepoSnapshot } from '../git/types.js';
import type { CompareSummary } from '../metrics/compare.js';
import {
  formatDelta,
  formatNumber,
  relativeTime,
  sectionHeader,
  truncate,
  truncatePath,
} from './format.js';
import { renderAuthorsTable } from './tables.js';
import { pc, theme } from './theme.js';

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

function repoLine(repo: RepoSnapshot): string {
  const branch = repo.detached
    ? theme.warn(`detached at ${repo.head ?? 'unknown'}`)
    : theme.accent(repo.branch ?? 'unknown branch');
  return `  ${pc.dim('repo')} ${pc.bold(basename(repo.root) || repo.root)} ${pc.dim('·')} ${branch}`;
}

export interface CompareReport {
  repo: RepoSnapshot;
  from: string;
  to: string;
  summary: CompareSummary;
  commits: readonly Commit[];
  now?: Date;
  width?: number;
}

function renderFilesTable(
  summary: CompareSummary,
  width: number,
  now: Date,
): string[] {
  if (summary.files.length === 0) {
    return [`  ${pc.dim('No file changes in this range.')}`];
  }

  const pathWidth = Math.max(20, Math.min(46, width - 54));
  const table = new Table({
    head: [
      pc.dim('FILE'),
      pc.dim('COMMITS'),
      pc.dim('CHURN'),
      pc.dim('CHANGED'),
      pc.dim('AUTHORS'),
      pc.dim('LAST'),
    ],
    colWidths: [pathWidth, 8, 8, 14, 8, 9],
    colAligns: ['left', 'right', 'right', 'right', 'right', 'right'],
    wordWrap: false,
    chars: BORDERLESS,
    style: { head: [], border: [], 'padding-left': 0, 'padding-right': 1 },
  });

  for (const file of summary.files) {
    table.push([
      truncatePath(file.path, pathWidth - 1),
      String(file.commits),
      formatNumber(file.churn),
      formatDelta(file.insertions, file.deletions),
      String(file.authors),
      pc.dim(relativeTime(file.lastTouched, now)),
    ]);
  }

  return table.toString().split('\n').map((line) => `  ${line.trimEnd()}`);
}

export function renderCompareReport(report: CompareReport): string {
  const width = Math.max(64, report.width ?? 120);
  const now = report.now ?? new Date();
  const lines: string[] = [''];

  lines.push(
    `  ${theme.title('COMPARE')} ${pc.dim('·')} ${pc.bold(`${report.from} → ${report.to}`)}`,
  );
  lines.push(repoLine(report.repo));
  lines.push(
    `  ${pc.dim(`Commits in ${report.summary.rangeLabel} only. This is a review aid, not a full file diff.`)}`,
  );
  lines.push('');

  const totals = report.summary.totals;
  lines.push(
    `  ${pc.bold(formatNumber(totals.commits))} commits · ${totals.filesChanged} files · ${formatDelta(totals.insertions, totals.deletions)} · ${totals.authors} authors`,
    '',
  );

  if (report.commits.length === 0) {
    lines.push(
      `  ${pc.bold('No commits in this range.')} ${pc.dim('The two refs may point at the same history.')}`,
      '',
    );
    lines.push(`  ${pc.dim('Local only · no telemetry · git-pulse')}`, '');
    return lines.join('\n');
  }

  lines.push(
    sectionHeader(
      'CHANGED FILES',
      width,
      `${report.summary.files.length} file${report.summary.files.length === 1 ? '' : 's'}`,
    ),
  );
  lines.push(...renderFilesTable(report.summary, width, now), '');

  lines.push(
    sectionHeader(
      'AUTHORS',
      width,
      `${report.summary.authors.length} total`,
    ),
  );
  lines.push(...renderAuthorsTable(report.summary.authors, { width }), '');

  const commitLimit = 40;
  const shown = report.commits.slice(0, commitLimit);
  lines.push(sectionHeader('COMMITS', width, `${report.commits.length} total`));
  for (const commit of shown) {
    const subject = truncate(commit.subject, Math.max(24, width - 18));
    lines.push(
      `  ${pc.dim(commit.shortHash)} ${subject} ${pc.dim('·')} ${pc.dim(truncate(commit.author, 24))}`,
    );
  }
  if (report.commits.length > shown.length) {
    lines.push(
      `  ${pc.dim(`… and ${report.commits.length - shown.length} more. Use --json for the full list.`)}`,
    );
  }
  lines.push('');

  if (report.repo.truncated) {
    lines.push(
      `  ${pc.yellow('!')} ${pc.dim(`Scanned the latest ${formatNumber(report.repo.maxCommits)} commits to stay fast. Use --max-commits to scan more.`)}`,
      '',
    );
  }

  lines.push(`  ${pc.dim('Local only · no telemetry · git-pulse')}`, '');
  return lines.join('\n');
}
