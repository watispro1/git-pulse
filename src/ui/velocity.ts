import { basename } from 'node:path';
import Table from 'cli-table3';
import type { RepoSnapshot } from '../git/types.js';
import type { VelocityReport, VelocityTrend } from '../metrics/velocity.js';
import { formatDelta, formatNumber, sectionHeader } from './format.js';
import { sparkline } from './sparkline.js';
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

function trendBadge(trend: VelocityTrend, deltaPercent: number): string {
  const sign = deltaPercent > 0 ? `+${deltaPercent}%` : `${deltaPercent}%`;
  if (trend === 'accelerating') return pc.green(`▲ accelerating (${sign})`);
  if (trend === 'cooling') return pc.yellow(`▼ cooling (${sign})`);
  return pc.dim(`● steady (${sign})`);
}

export interface RenderVelocityInput {
  repo: RepoSnapshot;
  report: VelocityReport;
  width?: number;
}

export function renderVelocityReport(input: RenderVelocityInput): string {
  const width = Math.max(64, input.width ?? 120);
  const { repo, report } = input;
  const branch = repo.detached
    ? theme.warn(`detached at ${repo.head ?? 'unknown'}`)
    : theme.accent(repo.branch ?? 'unknown branch');
  const name = basename(repo.root) || repo.root;

  const lines: string[] = [''];
  lines.push(`  ${theme.title('VELOCITY')} ${pc.dim('·')} ${pc.bold(name)} ${pc.dim('·')} ${branch}`);
  lines.push('');

  const spark = theme.accent(sparkline(report.weeks.map((w) => w.commits)));
  lines.push(
    `  ${pc.dim('TREND')}  ${trendBadge(report.trend, report.trendDeltaPercent)}    ${pc.dim('AVG')} ${pc.bold(String(report.averageCommitsPerWeek))}/wk    ${spark}`,
  );
  if (report.peakWeek) {
    lines.push(
      `  ${pc.dim('PEAK')}   week of ${pc.bold(report.peakWeek.weekStart)} ${pc.dim('·')} ${formatNumber(report.peakWeek.commits)} commits`,
    );
  }
  lines.push('');

  lines.push(
    sectionHeader(
      `WEEKLY CADENCE · last ${report.weeks.length} weeks`,
      width,
      `${formatNumber(report.totalCommits)} commits`,
    ),
  );

  const maxCommits = Math.max(1, ...report.weeks.map((w) => w.commits));
  const barWidth = Math.max(12, Math.min(22, width - 64));

  const table = new Table({
    head: [
      pc.dim('WEEK OF'),
      pc.dim('ACTIVITY'),
      pc.dim('COMMITS'),
      pc.dim('CHANGED'),
      pc.dim('AUTHORS'),
    ],
    colWidths: [12, barWidth + 2, 9, 18, 9],
    colAligns: ['left', 'left', 'right', 'right', 'right'],
    wordWrap: false,
    chars: BORDERLESS,
    style: { head: [], border: [], 'padding-left': 0, 'padding-right': 1 },
  });

  for (const week of report.weeks) {
    const filled = week.commits === 0 ? 0 : Math.max(1, Math.round((week.commits / maxCommits) * barWidth));
    const activityBar = `${theme.accent('█'.repeat(filled))}${pc.dim('░'.repeat(barWidth - filled))}`;
    table.push([
      pc.dim(week.weekStart),
      activityBar,
      week.commits > 0 ? pc.bold(String(week.commits)) : pc.dim('0'),
      week.insertions + week.deletions > 0
        ? formatDelta(week.insertions, week.deletions)
        : pc.dim('—'),
      week.authors > 0 ? String(week.authors) : pc.dim('0'),
    ]);
  }

  lines.push(...table.toString().split('\n').map((line) => `  ${line.trimEnd()}`), '');
  return lines.join('\n');
}
