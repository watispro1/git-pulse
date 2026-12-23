import { basename } from 'node:path';
import Table from 'cli-table3';
import type { RepoSnapshot } from '../git/types.js';
import type { HealthDimension, HealthGrade, HealthReport } from '../metrics/health.js';
import { formatNumber, padVisible, sectionHeader, truncate, truncatePath } from './format.js';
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

function gradeColor(grade: HealthGrade): (text: string) => string {
  if (grade === 'A' || grade === 'B') return pc.green;
  if (grade === 'C') return pc.yellow;
  return pc.red;
}

function statusColor(status: HealthDimension['status']): (text: string) => string {
  if (status === 'good') return pc.green;
  if (status === 'warn') return pc.yellow;
  return pc.red;
}

function bar(score: number, status: HealthDimension['status']): string {
  const filled = Math.round(Math.min(100, Math.max(0, score)) / 10);
  return `${statusColor(status)('█'.repeat(filled))}${pc.dim('░'.repeat(10 - filled))}`;
}

export interface RenderHealthInput {
  repo: RepoSnapshot;
  report: HealthReport;
  width?: number;
  explain?: boolean;
}

export function renderHealthReport(input: RenderHealthInput): string {
  const width = Math.max(64, input.width ?? 120);
  const { repo, report } = input;
  const branch = repo.detached
    ? theme.warn(`detached at ${repo.head ?? 'unknown'}`)
    : theme.accent(repo.branch ?? 'unknown branch');
  const name = basename(repo.root) || repo.root;

  const lines: string[] = [''];
  lines.push(`  ${theme.title('REPO HEALTH')} ${pc.dim('·')} ${pc.bold(name)} ${pc.dim('·')} ${branch}`);
  lines.push('');

  const color = gradeColor(report.grade);
  const boxWidth = Math.max(44, Math.min(width - 4, 72));
  const inner = boxWidth - 2;
  const scoreLine = `${pc.bold('HEALTH SCORE')}  ${color(pc.bold(`${report.score}/100`))}  ${pc.dim('·')}  ${pc.bold('GRADE')} ${color(pc.bold(report.grade))}  ${pc.dim('·')}  ${pc.dim(`bus factor ${report.busFactor}`)}`;
  const metaLine = `${pc.dim(`scanned ${formatNumber(repo.scannedCommits)} commits · ${report.conventionalRatio}% conventional commits`)}`;

  lines.push(`  ${pc.dim(`╭${'─'.repeat(boxWidth)}╮`)}`);
  lines.push(`  ${pc.dim('│')} ${padVisible(` ${scoreLine}`, inner)} ${pc.dim('│')}`);
  lines.push(`  ${pc.dim('│')} ${padVisible(` ${metaLine}`, inner)} ${pc.dim('│')}`);
  lines.push(`  ${pc.dim(`╰${'─'.repeat(boxWidth)}╯`)}`);
  lines.push('');

  lines.push(sectionHeader('DIMENSIONS', width, 'weighted 0–100'));
  const detailWidth = Math.max(18, Math.min(54, width - 47));
  const table = new Table({
    head: [pc.dim('DIMENSION'), pc.dim('SCORE'), pc.dim('PTS'), pc.dim('DETAILS')],
    colWidths: [18, 16, 9, detailWidth],
    colAligns: ['left', 'left', 'right', 'left'],
    wordWrap: false,
    chars: BORDERLESS,
    style: { head: [], border: [], 'padding-left': 0, 'padding-right': 1 },
  });

  for (const dim of report.dimensions) {
    table.push([
      pc.bold(dim.label),
      `${bar(dim.score, dim.status)} ${pc.bold(String(dim.score))}`,
      pc.dim(`${dim.weightedPoints}/${dim.weight}`),
      truncate(dim.detail, detailWidth - 1),
    ]);
  }
  lines.push(...table.toString().split('\n').map((line) => `  ${line.trimEnd()}`), '');

  if (report.silos.length > 0) {
    lines.push(sectionHeader('KNOWLEDGE SILOS', width, `${report.silos.length} flagged`));
    const pathWidth = Math.max(22, Math.min(44, width - 50));
    const siloTable = new Table({
      head: [pc.dim('FILE'), pc.dim('OWNER'), pc.dim('SHARE'), pc.dim('COMMITS'), pc.dim('SCORE')],
      colWidths: [pathWidth, 20, 7, 9, 7],
      colAligns: ['left', 'left', 'right', 'right', 'right'],
      wordWrap: false,
      chars: BORDERLESS,
      style: { head: [], border: [], 'padding-left': 0, 'padding-right': 1 },
    });

    for (const silo of report.silos) {
      siloTable.push([
        truncatePath(silo.path, pathWidth - 1),
        truncate(silo.owner, 19),
        pc.yellow(`${silo.ownershipShare}%`),
        String(silo.commits),
        String(silo.score),
      ]);
    }
    lines.push(...siloTable.toString().split('\n').map((line) => `  ${line.trimEnd()}`), '');
  }

  lines.push(sectionHeader('RECOMMENDATIONS', width));
  for (const rec of report.recommendations) {
    lines.push(`  ${theme.bullet('•')} ${rec}`);
  }
  lines.push('');

  if (input.explain) {
    lines.push(sectionHeader('SCORE BREAKDOWN', width, 'per-dimension math'));
    for (const dim of report.dimensions) {
      lines.push(
        `  ${pc.bold(dim.label)}  ${pc.dim(`${dim.score} × ${dim.weight}% = ${dim.weightedPoints}/${dim.weight} pts`)}`,
      );
      for (const factor of dim.factors) {
        lines.push(`    ${pc.dim(`- ${factor}`)}`);
      }
    }
    lines.push('');

    lines.push(sectionHeader('HOW IT WORKS & LIMITS', width));
    lines.push(
      `  ${theme.bullet('•')} Grades: A >= 85, B >= 70, C >= 55, D >= 40, F < 40 (sum of weighted dimension points).`,
    );
    lines.push(
      `  ${theme.bullet('•')} Bus factor: minimum authors responsible for >= 50% of scanned commits (solo repos start at a neutral 62 baseline).`,
    );
    lines.push(
      `  ${theme.bullet('•')} Knowledge silos: hotspot files (score >= 25, >= 3 commits) where one author holds >= 80% of commits.`,
    );
    lines.push(
      `  ${theme.bullet('•')} Limits: authors are grouped by git email (multiple emails inflate bus factor), merge commits are excluded from commit hygiene, and non-conventional repos score lower on commit hygiene.`,
    );
    lines.push(`  ${pc.dim('Full formula and worked examples: docs/health-score.md.')}`, '');
  } else {
    lines.push(
      `  ${pc.dim('Run with --explain for formula & limits, or see docs/health-score.md.')}`,
      '',
    );
  }

  if (repo.truncated) {
    lines.push(
      `  ${pc.yellow('!')} ${pc.dim(`Scanned the latest ${formatNumber(repo.maxCommits)} commits. Use --max-commits to scan more.`)}`,
      '',
    );
  }

  return lines.join('\n');
}
