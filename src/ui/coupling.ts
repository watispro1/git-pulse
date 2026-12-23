import { basename } from 'node:path';
import Table from 'cli-table3';
import type { RepoSnapshot } from '../git/types.js';
import type { CouplingSummary } from '../metrics/coupling.js';
import { formatNumber, sectionHeader, truncatePath } from './format.js';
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

export interface RenderCouplingInput {
  repo: RepoSnapshot;
  summary: CouplingSummary;
  minCommits: number;
  width?: number;
  explain?: boolean;
}

function renderCouplingLimits(
  minCommits: number,
  skippedBulkCommits: number,
  maxCommits: number,
  width: number,
): string[] {
  const lines: string[] = [];
  lines.push(sectionHeader('HOW IT WORKS & LIMITS', width));
  lines.push(
    `  ${theme.bullet('•')} Coupling % = co-changes / min(commits A, commits B) — how often the rarer file changes with the other.`,
  );
  lines.push(
    `  ${theme.bullet('•')} Jaccard % = co-changes / (commits A + commits B - co-changes) — symmetric overlap across both files.`,
  );
  lines.push(
    `  ${theme.bullet('•')} Filters: requires >= ${minCommits} shared commits (--min-commits); skips bulk commits touching > 40 files${skippedBulkCommits > 0 ? ` (${skippedBulkCommits} skipped)` : ''}.`,
  );
  lines.push(
    `  ${theme.bullet('•')} Limits: scans up to ${formatNumber(maxCommits)} commits (--max-commits); renames split history across paths, squash merges can bundle unrelated files, and small formatting commits (<= 40 files) still count.`,
  );
  lines.push(`  ${pc.dim('Full formula and worked examples: docs/coupling.md.')}`, '');
  return lines;
}

export function renderCouplingReport(input: RenderCouplingInput): string {
  const width = Math.max(64, input.width ?? 120);
  const { repo, summary, minCommits } = input;
  const branch = repo.detached
    ? theme.warn(`detached at ${repo.head ?? 'unknown'}`)
    : theme.accent(repo.branch ?? 'unknown branch');
  const name = basename(repo.root) || repo.root;

  const lines: string[] = [''];
  lines.push(`  ${theme.title('TEMPORAL COUPLING')}`);
  lines.push(`  ${pc.dim('repo')} ${pc.bold(name)} ${pc.dim('·')} ${branch}`);
  lines.push('');

  lines.push(
    sectionHeader(
      'FILES THAT CHANGE TOGETHER',
      width,
      `${formatNumber(summary.analyzedCommits)} commits analyzed`,
    ),
  );

  if (summary.pairs.length === 0) {
    lines.push(
      `  ${pc.dim(`No file pairs changed together at least ${minCommits} times in the scanned history.`)}`,
      '',
    );
    if (input.explain) {
      lines.push(
        ...renderCouplingLimits(minCommits, summary.skippedBulkCommits, repo.maxCommits, width),
      );
    }
    return lines.join('\n');
  }

  const colWidth = Math.max(18, Math.min(36, Math.floor((width - 38) / 2)));
  const table = new Table({
    head: [
      pc.dim('FILE A'),
      pc.dim('FILE B'),
      pc.dim('CO-CHG'),
      pc.dim('COUPLE'),
      pc.dim('SCOPE'),
    ],
    colWidths: [colWidth, colWidth, 8, 8, 12],
    colAligns: ['left', 'left', 'right', 'right', 'left'],
    wordWrap: false,
    chars: BORDERLESS,
    style: { head: [], border: [], 'padding-left': 0, 'padding-right': 1 },
  });

  for (const pair of summary.pairs) {
    const pctColor =
      pair.couplingPercent >= 75 ? pc.red : pair.couplingPercent >= 50 ? pc.yellow : pc.green;
    table.push([
      truncatePath(pair.fileA, colWidth - 1),
      truncatePath(pair.fileB, colWidth - 1),
      pc.bold(String(pair.coChanges)),
      pctColor(`${pair.couplingPercent}%`),
      pair.crossDirectory ? theme.warn('cross-dir') : pc.dim('same-dir'),
    ]);
  }

  lines.push(...table.toString().split('\n').map((line) => `  ${line.trimEnd()}`), '');

  if (input.explain) {
    lines.push(sectionHeader('PAIR BREAKDOWN', width, 'commits & Jaccard overlap'));
    for (const pair of summary.pairs) {
      lines.push(`  ${pc.bold(pair.fileA)} ${pc.dim('↔')} ${pc.bold(pair.fileB)}`);
      lines.push(
        `    ${pc.dim(`${pair.coChanges} co-changes · ${pair.commitsA} commits / ${pair.commitsB} commits · Coupling ${pair.couplingPercent}% · Jaccard ${pair.jaccardPercent}%`)}`,
      );
    }
    lines.push('');
    lines.push(
      ...renderCouplingLimits(minCommits, summary.skippedBulkCommits, repo.maxCommits, width),
    );
    return lines.join('\n');
  }

  const crossCount = summary.pairs.filter((p) => p.crossDirectory).length;
  const noteParts = [
    `Coupling = co-changes / min(commits A, commits B).`,
    crossCount > 0 ? `${crossCount} cross-directory pair${crossCount === 1 ? '' : 's'} flagged.` : '',
    summary.skippedBulkCommits > 0
      ? `Skipped ${summary.skippedBulkCommits} bulk commit${summary.skippedBulkCommits === 1 ? '' : 's'}.`
      : '',
    `Run with --explain or see docs/coupling.md.`,
  ].filter(Boolean);

  lines.push(`  ${pc.dim(noteParts.join(' '))}`, '');
  return lines.join('\n');
}
