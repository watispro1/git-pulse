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
  explain?: boolean;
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

  if (report.explain) {
    const hasSizes = report.hotspots.some((file) => typeof file.lines === 'number' && file.lines > 0);
    if (report.hotspots.length > 0) {
      lines.push(sectionHeader('SCORE BREAKDOWN', width, 'normalized 0–100 signals'));
      for (const file of report.hotspots) {
        const sizeLabel =
          typeof file.lines === 'number' && file.lines > 0
            ? `size ${file.breakdown.size}%`
            : 'size n/a';
        const factorLine = [
          `churn ${file.breakdown.churn}%`,
          `commits ${file.breakdown.commits}%`,
          `recency ${file.breakdown.recency}%`,
          sizeLabel,
          `${file.breakdown.fileType} ×${file.breakdown.codeWeight.toFixed(2)}`,
        ].join(' · ');
        lines.push(`  ${pc.bold(file.path)} ${pc.dim('→')} ${pc.bold(String(file.score))}`);
        lines.push(`    ${pc.dim(factorLine)}`);
      }
      lines.push('');
    }

    lines.push(sectionHeader('HOW IT WORKS & LIMITS', width));
    if (hasSizes) {
      lines.push(
        `  ${theme.bullet('•')} Formula: 40% churn + 25% commits + 20% recency + 15% size (log-scaled), multiplied by file-type weight.`,
      );
    } else {
      lines.push(
        `  ${theme.bullet('•')} Formula (no size data): rescaled to 45% churn + 30% commits + 25% recency, multiplied by file-type weight.`,
      );
    }
    lines.push(
      `  ${theme.bullet('•')} File-type weights: source ×1.00, test ×0.75, other ×0.60, docs ×0.50, generated/lock ×0.15.`,
    );
    lines.push(
      `  ${theme.bullet('•')} Limits: scans up to ${formatNumber(report.repo.maxCommits)} commits (--max-commits) and reads sizes for top 100 churn files.`,
    );
    lines.push(
      `  ${theme.bullet('•')} Merge commits are excluded, renames do not carry older path history, and scores are a heuristic—not a code-quality verdict.`,
    );
    lines.push(`  ${pc.dim('Full formula and worked examples: docs/hotspot-score.md.')}`, '');
    return lines.join('\n');
  }

  lines.push(
    `  ${pc.dim('Score: 40% churn, 25% commits, 20% recency, 15% size, weighted by file type. Run with --explain or see docs/hotspot-score.md.')}`,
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
