import { basename } from 'node:path';
import type { RepoSnapshot } from '../git/types.js';
import type { Hotspot } from '../metrics/hotspots.js';
import type { Totals } from '../metrics/stats.js';
import { formatDelta, formatNumber, sectionHeader } from './format.js';
import { renderHotspotsTable } from './tables.js';
import { pc, theme } from './theme.js';

function repoLine(repo: RepoSnapshot): string {
  const branch = repo.detached
    ? theme.warn(`detached at ${repo.head ?? 'unknown'}`)
    : theme.accent(repo.branch ?? 'unknown branch');
  return `  ${pc.dim('repo')} ${pc.bold(basename(repo.root) || repo.root)} ${pc.dim('·')} ${branch}`;
}

export interface StandupReport {
  repo: RepoSnapshot;
  rangeLabel: string;
  bullets: readonly string[];
  totals: Totals;
  aiLabel: string | null;
}

export function renderStandupReport(report: StandupReport): string {
  const lines: string[] = [''];
  lines.push(
    `  ${theme.title('STANDUP')} ${pc.dim('·')} ${pc.bold(report.rangeLabel)}`,
  );
  lines.push(repoLine(report.repo));
  lines.push('');

  if (report.bullets.length === 0) {
    lines.push(`  ${pc.dim('No bullets for this window.')}`);
  } else {
    for (const bullet of report.bullets) {
      lines.push(`  ${theme.bullet('•')} ${bullet}`);
    }
  }

  lines.push('');
  lines.push(
    `  ${pc.dim(`${formatNumber(report.totals.commits)} commits · ${report.totals.filesChanged} files · ${formatDelta(report.totals.insertions, report.totals.deletions)}`)}`,
  );
  lines.push(
    `  ${report.aiLabel ? theme.accent(`AI · ${report.aiLabel}`) : pc.dim('Local report · deterministic, no AI')}`,
  );
  lines.push('');
  return lines.join('\n');
}

export interface ChangelogReport {
  repo: RepoSnapshot;
  rangeLabel: string;
  markdown: string;
  aiLabel: string | null;
  writtenPath?: string;
}

export function renderChangelogReport(report: ChangelogReport): string {
  const lines: string[] = [''];
  lines.push(
    `  ${theme.title('CHANGELOG DRAFT')} ${pc.dim('·')} ${pc.bold(report.rangeLabel)}`,
  );
  lines.push(repoLine(report.repo));
  lines.push('');
  lines.push(report.markdown.trimEnd());
  lines.push('');
  if (report.aiLabel) {
    lines.push(`  ${theme.accent(`AI · ${report.aiLabel}`)}`);
  } else {
    lines.push(`  ${pc.dim('Local draft · deterministic, no AI')}`);
  }
  if (report.writtenPath) {
    lines.push(`  ${theme.ok('✓')} ${pc.dim('Wrote')} ${report.writtenPath}`);
  }
  lines.push('');
  return lines.join('\n');
}

export interface HotspotsReport {
  repo: RepoSnapshot;
  hotspots: readonly Hotspot[];
  totals: Totals;
  fileCount: number;
  width?: number;
}

export function renderHotspotsReport(report: HotspotsReport): string {
  const width = Math.max(64, report.width ?? 120);
  const lines: string[] = [''];
  lines.push(`  ${theme.title('HOTSPOTS')}`);
  lines.push(repoLine(report.repo));
  lines.push('');

  lines.push(
    sectionHeader(
      'RANKED BY CHURN × SIZE × RECENCY',
      width,
      `${report.fileCount} files · ${formatNumber(report.totals.commits)} commits`,
    ),
  );
  lines.push(...renderHotspotsTable(report.hotspots, { width }), '');
  lines.push(
    `  ${pc.dim('Score: 40% churn, 25% commits, 20% recency, 15% size, weighted by file type. See docs/hotspot-score.md.')}`,
    '',
  );
  return lines.join('\n');
}

export function aiUnavailableNotice(message: string, hint?: string): string {
  return [
    `  ${theme.warn('!')} ${message}`,
    hint ? `    ${pc.dim(hint)}` : '',
    `    ${pc.dim('Falling back to the local report.')}`,
  ]
    .filter(Boolean)
    .join('\n');
}
