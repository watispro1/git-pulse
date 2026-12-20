import { basename } from 'node:path';
import type { RepoSnapshot, WorkingTreeStatus } from '../git/types.js';
import type { Heatmap } from '../metrics/heatmap.js';
import type { HealthGrade } from '../metrics/health.js';
import type { Hotspot } from '../metrics/hotspots.js';
import type { AuthorStat, CategoryStat, DayCount, HourBucket, Totals } from '../metrics/stats.js';
import type { StreakSummary } from '../metrics/streaks.js';
import {
  formatDelta,
  formatHour,
  formatNumber,
  padVisible,
  plural,
  relativeTime,
  sectionHeader,
  truncate,
} from './format.js';
import { renderHeatmapLines } from './heatmap.js';
import { sparkline } from './sparkline.js';
import { renderAuthorsTable, renderHotspotsTable } from './tables.js';
import { pc, theme } from './theme.js';

export interface DashboardView {
  repo: RepoSnapshot;
  now: Date;
  totals: Totals;
  today: Totals;
  week: Totals;
  streak: StreakSummary;
  heatmap: Heatmap;
  daily: DayCount[];
  authors: AuthorStat[];
  hours: HourBucket[];
  hotspots: Hotspot[];
  workingTree?: WorkingTreeStatus;
  commitTypes?: CategoryStat[];
  healthSummary?: { score: number; grade: HealthGrade; busFactor: number };
}

function repoName(repo: RepoSnapshot): string {
  return basename(repo.root) || repo.root;
}

function branchLabel(repo: RepoSnapshot): string {
  if (repo.detached) {
    return theme.warn(`detached at ${repo.head ?? 'unknown'}`);
  }
  return theme.accent(repo.branch ?? 'unknown branch');
}

function workingTreeLabel(status?: WorkingTreeStatus): string | null {
  if (!status) return null;
  if (status.clean) return pc.green('clean');
  const parts: string[] = [];
  if (status.staged > 0) parts.push(pc.green(`${status.staged} staged`));
  if (status.unstaged > 0) parts.push(pc.yellow(`${status.unstaged} modified`));
  if (status.untracked > 0) parts.push(pc.dim(`${status.untracked} untracked`));
  return parts.join(pc.dim(' · '));
}

function headerLines(view: DashboardView, width: number): string[] {
  const boxWidth = Math.max(40, Math.min(width - 4, 78));
  const inner = boxWidth - 2;
  const name = `${theme.title('git-pulse')} ${pc.dim('·')} ${pc.bold(repoName(view.repo))}`;

  const stats: string[] = [];
  stats.push(branchLabel(view.repo));
  stats.push(
    view.repo.truncated
      ? `latest ${formatNumber(view.repo.maxCommits)} commits`
      : plural(view.repo.scannedCommits, 'commit'),
  );
  stats.push(`${view.totals.activeDays} active days`);
  const tree = workingTreeLabel(view.workingTree);
  if (tree) stats.push(tree);

  return [
    `  ${pc.dim(`╭${'─'.repeat(boxWidth)}╮`)}`,
    `  ${pc.dim('│')} ${padVisible(` ${name}`, inner)} ${pc.dim('│')}`,
    `  ${pc.dim('│')} ${padVisible(` ${stats.join(pc.dim(' · '))}`, inner)} ${pc.dim('│')}`,
    `  ${pc.dim(`╰${'─'.repeat(boxWidth)}╯`)}`,
  ];
}

function periodCard(label: string, totals: Totals, emptyLabel: string): string[] {
  if (totals.commits === 0) {
    return [
      pc.bold(label),
      `${pc.dim('0')} commits`,
      pc.dim(emptyLabel),
      pc.dim('—'),
    ];
  }
  return [
    pc.bold(label),
    `${pc.bold(formatNumber(totals.commits))} commits`,
    formatDelta(totals.insertions, totals.deletions),
    pc.dim(`${plural(totals.filesChanged, 'file')} · ${plural(totals.authors, 'author')}`),
  ];
}

function sideBySide(left: string[], right: string[], columnWidth: number): string[] {
  const rows = Math.max(left.length, right.length);
  return Array.from({ length: rows }, (_value, index) => {
    const leftText = padVisible(left[index] ?? '', columnWidth);
    const rightText = right[index] ?? '';
    return `  ${leftText}  ${rightText}`.trimEnd();
  });
}

function streakLine(view: DashboardView): string {
  const streak = view.streak;
  const todayActive = view.today.commits > 0;

  let text: string;
  if (streak.current > 0) {
    text = `${pc.bold(formatNumber(streak.current))} ${streak.current === 1 ? 'day' : 'days'} ${theme.accent('●')}`;
    if (streak.longest > streak.current) text += pc.dim(` · longest ${streak.longest}`);
  } else if (streak.lastActive) {
    text = `${pc.dim('0 days')} ${pc.dim(`· last active ${streak.lastActive}`)}`;
  } else {
    text = pc.dim('no active days yet');
  }

  if (todayActive) text += pc.dim(' · active today');

  const lastCommit = view.repo.commits[0];
  const last = lastCommit
    ? `${pc.dim('LAST COMMIT')}  ${relativeTime(lastCommit.date, view.now)}`
    : `${pc.dim('LAST COMMIT')}  ${pc.dim('—')}`;

  return `  ${pc.dim('STREAK')}  ${text}    ${last}`;
}

function hoursLine(view: DashboardView): string[] {
  const values = view.hours.map((bucket) => bucket.commits);
  const peak = view.hours.reduce<HourBucket | null>(
    (best, bucket) => (!best || bucket.commits > best.commits ? bucket : best),
    null,
  );

  if (!peak || peak.commits === 0) {
    return [`  ${pc.dim('No commits in the scanned history.')}`];
  }

  const label = `${pc.dim('peak')} ${pc.bold(formatHour(peak.hour))} ${pc.dim('·')} ${plural(peak.commits, 'commit')}`;
  return [
    `  ${pc.dim('00')} ${theme.accent(sparkline(values, { width: 24 }))} ${pc.dim('23')}    ${label}`,
  ];
}

/** Full dashboard, ready for stdout. */
export function renderDashboard(view: DashboardView, options: { width?: number } = {}): string {
  const width = Math.max(64, options.width ?? 120);
  const columnWidth = Math.max(24, Math.floor((width - 8) / 2));
  const lines: string[] = [''];

  lines.push(...headerLines(view, width));
  lines.push('');
  lines.push(
    ...sideBySide(
      periodCard('TODAY', view.today, 'no commits today'),
      periodCard('THIS WEEK', view.week, 'no commits in 7 days'),
      columnWidth,
    ),
  );
  lines.push('');
  lines.push(streakLine(view));
  lines.push('');

  const weekDays = view.daily.slice(-7);
  const weekTotal = weekDays.reduce((total, day) => total + day.commits, 0);
  const healthBadge = view.healthSummary
    ? `    ${pc.dim('HEALTH')} ${
        view.healthSummary.grade === 'A' || view.healthSummary.grade === 'B'
          ? pc.green(pc.bold(`${view.healthSummary.score} (${view.healthSummary.grade})`))
          : view.healthSummary.grade === 'C'
            ? pc.yellow(pc.bold(`${view.healthSummary.score} (${view.healthSummary.grade})`))
            : pc.red(pc.bold(`${view.healthSummary.score} (${view.healthSummary.grade})`))
      } ${pc.dim(`· bus ${view.healthSummary.busFactor}`)}`
    : '';
  lines.push(
    `  ${pc.dim('LAST 7 DAYS')}  ${theme.accent(sparkline(weekDays.map((day) => day.commits)))}  ${pc.dim(`${weekTotal} commits`)}${healthBadge}`,
    '',
  );

  if (view.commitTypes && view.commitTypes.length > 0) {
    const mix = view.commitTypes
      .slice(0, 5)
      .map((item) => `${pc.bold(item.category)} ${pc.dim(`${item.share}%`)}`)
      .join(pc.dim(' · '));
    lines.push(`  ${pc.dim('COMMIT MIX')}   ${mix}`, '');
  }

  lines.push(
    sectionHeader(
      'ACTIVITY · last 12 months',
      width,
      `${formatNumber(view.heatmap.total)} commits`,
    ),
  );
  lines.push('', ...renderHeatmapLines(view.heatmap, width), '');

  const dailyTotal = view.daily.reduce((total, day) => total + day.commits, 0);
  lines.push(
    sectionHeader('COMMIT RHYTHM · last 30 days', width, `${dailyTotal} commits`),
  );
  lines.push(
    `  ${theme.accent(sparkline(view.daily.map((day) => day.commits)))}`,
    `  ${pc.dim(`${view.daily[0]?.key ?? ''} → ${view.daily[view.daily.length - 1]?.key ?? ''}`)}`,
    '',
  );

  lines.push(sectionHeader('BUSIEST HOURS', width, 'local time'));
  lines.push(...hoursLine(view), '');

  lines.push(
    sectionHeader(
      'HOTSPOTS · churn × size × recency',
      width,
      view.hotspots.length > 0 ? `top ${view.hotspots.length}` : 'no changes',
    ),
  );
  lines.push(...renderHotspotsTable(view.hotspots, { width, now: view.now }), '');

  lines.push(sectionHeader('TOP AUTHORS', width, `${view.totals.authors} total`));
  lines.push(...renderAuthorsTable(view.authors, { width }), '');

  if (view.repo.truncated) {
    lines.push(
      `  ${pc.yellow('!')} ${pc.dim(`Scanned the latest ${formatNumber(view.repo.maxCommits)} commits to stay fast. Use --max-commits to scan more.`)}`,
      '',
    );
  }

  lines.push(
    `  ${pc.dim('Local only · no telemetry · git-pulse')}`,
    '',
  );

  return lines.join('\n');
}

export function renderEmptyDashboard(repo: RepoSnapshot, now = new Date()): string {
  const name = truncate(repoName(repo), 50);
  return [
    '',
    `  ${theme.title('git-pulse')} ${pc.dim('·')} ${pc.bold(name)}`,
    '',
    `  ${pc.bold('No commits yet.')}`,
    `  ${pc.dim('Make your first commit, then run')} ${theme.accent('git-pulse')} ${pc.dim('again.')}`,
    '',
    `  ${pc.dim(`current branch: ${repo.branch ?? 'none'}`)}`,
    `  ${pc.dim(`scanned at ${now.toISOString()}`)}`,
    '',
  ].join('\n');
}
