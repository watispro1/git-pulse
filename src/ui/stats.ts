import { basename } from 'node:path';
import Table from 'cli-table3';
import type { RepoSnapshot } from '../git/types.js';
import type { AuthorStats } from '../metrics/author-stats.js';
import {
  formatDelta,
  formatNumber,
  relativeTime,
  sectionHeader,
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

export interface StatsReport {
  repo: RepoSnapshot;
  stats: AuthorStats;
  rangeLabel: string;
  now?: Date;
  width?: number;
}

function renderAreasTable(stats: AuthorStats, width: number): string[] {
  if (stats.areas.length === 0) return [`  ${pc.dim('No changed areas.')}`];

  const areaWidth = Math.max(20, Math.min(40, width - 34));
  const table = new Table({
    head: [pc.dim('AREA'), pc.dim('COMMITS'), pc.dim('CHANGED')],
    colWidths: [areaWidth, 9, 18],
    colAligns: ['left', 'right', 'right'],
    wordWrap: false,
    chars: BORDERLESS,
    style: { head: [], border: [], 'padding-left': 0, 'padding-right': 1 },
  });

  for (const area of stats.areas) {
    table.push([
      truncatePath(area.area, areaWidth - 1),
      String(area.commits),
      formatDelta(area.insertions, area.deletions),
    ]);
  }

  return table.toString().split('\n').map((line) => `  ${line.trimEnd()}`);
}

function renderFilesTable(stats: AuthorStats, width: number, now: Date): string[] {
  if (stats.files.length === 0) return [`  ${pc.dim('No file changes.')}`];

  const pathWidth = Math.max(22, Math.min(44, width - 48));
  const table = new Table({
    head: [
      pc.dim('FILE'),
      pc.dim('COMMITS'),
      pc.dim('CHURN'),
      pc.dim('CHANGED'),
      pc.dim('LAST'),
    ],
    colWidths: [pathWidth, 8, 8, 14, 9],
    colAligns: ['left', 'right', 'right', 'right', 'right'],
    wordWrap: false,
    chars: BORDERLESS,
    style: { head: [], border: [], 'padding-left': 0, 'padding-right': 1 },
  });

  for (const file of stats.files) {
    table.push([
      truncatePath(file.path, pathWidth - 1),
      String(file.commits),
      formatNumber(file.churn),
      formatDelta(file.insertions, file.deletions),
      pc.dim(relativeTime(file.lastTouched, now)),
    ]);
  }

  return table.toString().split('\n').map((line) => `  ${line.trimEnd()}`);
}

export function renderStatsReport(report: StatsReport): string {
  const width = Math.max(64, report.width ?? 120);
  const now = report.now ?? new Date();
  const { stats } = report;
  const lines: string[] = [''];

  lines.push(`  ${theme.title('STATS')} ${pc.dim('·')} ${pc.bold(report.rangeLabel)}`);
  lines.push(repoLine(report.repo));
  lines.push(
    `  ${pc.dim('author')} ${
      stats.authorFilter ? pc.bold(`"${stats.authorFilter}"`) : pc.dim('all authors')
    }`,
  );
  lines.push('');

  const totals = stats.totals;
  lines.push(
    `  ${pc.bold(formatNumber(totals.commits))} commits · ${totals.filesChanged} files · ${formatDelta(totals.insertions, totals.deletions)} · ${totals.authors} authors`,
    '',
  );

  if (stats.commits.length === 0) {
    lines.push(
      stats.authorFilter
        ? `  ${pc.bold('No commits matched this author.')} ${pc.dim('Matching uses author name or email, case-insensitive.')}`
        : `  ${pc.dim('No commits in this range.')}`,
      '',
    );
    lines.push(`  ${pc.dim('Local only · no telemetry · git-pulse')}`, '');
    return lines.join('\n');
  }

  lines.push(sectionHeader('AUTHORS', width, `${stats.authors.length} total`));
  lines.push(...renderAuthorsTable(stats.authors, { width }), '');

  lines.push(sectionHeader('AREAS', width, `${stats.areas.length} shown`));
  lines.push(...renderAreasTable(stats, width), '');

  lines.push(
    sectionHeader(
      'TOP FILES',
      width,
      `${stats.files.length} of ${totals.filesChanged}`,
    ),
  );
  lines.push(...renderFilesTable(stats, width, now), '');

  if (report.repo.truncated) {
    lines.push(
      `  ${pc.yellow('!')} ${pc.dim(`Scanned the latest ${formatNumber(report.repo.maxCommits)} commits to stay fast. Use --max-commits to scan more.`)}`,
      '',
    );
  }

  lines.push(`  ${pc.dim('Local only · no telemetry · git-pulse')}`, '');
  return lines.join('\n');
}
