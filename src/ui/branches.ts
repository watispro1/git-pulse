import { basename } from 'node:path';
import Table from 'cli-table3';
import type { RepoSnapshot } from '../git/types.js';
import type { AnalyzedBranch, BranchReport } from '../metrics/branches.js';
import { relativeTime, sectionHeader, truncate } from './format.js';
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

function statusBadge(status: AnalyzedBranch['status']): string {
  switch (status) {
    case 'current':
      return theme.accent('● current');
    case 'active':
      return pc.green('active');
    case 'merged':
      return pc.cyan('merged');
    case 'stale':
      return pc.yellow('stale');
  }
}

export interface RenderBranchesInput {
  repo: RepoSnapshot;
  report: BranchReport;
  now?: Date;
  width?: number;
}

export function renderBranchesReport(input: RenderBranchesInput): string {
  const width = Math.max(64, input.width ?? 120);
  const now = input.now ?? new Date();
  const { repo, report } = input;
  const name = basename(repo.root) || repo.root;

  const lines: string[] = [''];
  lines.push(`  ${theme.title('BRANCHES')} ${pc.dim('·')} ${pc.bold(name)}`);
  lines.push(
    `  ${pc.dim('total')} ${pc.bold(String(report.totals.total))} ${pc.dim('·')} ${pc.green(`${report.totals.active} active`)} ${pc.dim('·')} ${pc.cyan(`${report.totals.merged} merged`)} ${pc.dim('·')} ${pc.yellow(`${report.totals.stale} stale`)} ${pc.dim(`(>= ${report.staleDays}d)`)}`,
  );
  lines.push('');

  if (report.branches.length === 0) {
    lines.push(`  ${pc.dim('No local branches found yet.')}`, '');
    return lines.join('\n');
  }

  lines.push(
    sectionHeader(
      'LOCAL BRANCHES',
      width,
      report.base ? `vs ${report.base}` : 'local',
    ),
  );

  const nameWidth = Math.max(20, Math.min(34, width - 66));
  const authorWidth = Math.max(14, Math.min(20, width - nameWidth - 46));
  const table = new Table({
    head: [
      pc.dim('BRANCH'),
      pc.dim('STATUS'),
      pc.dim('AHEAD/BEHIND'),
      pc.dim('UPDATED'),
      pc.dim('AUTHOR'),
    ],
    colWidths: [nameWidth, 12, 14, 10, authorWidth],
    colAligns: ['left', 'left', 'right', 'right', 'left'],
    wordWrap: false,
    chars: BORDERLESS,
    style: { head: [], border: [], 'padding-left': 0, 'padding-right': 1 },
  });

  for (const branch of report.branches) {
    const sync =
      report.base && branch.name === report.base
        ? pc.dim('base')
        : `${pc.green(`+${branch.ahead}`)} ${pc.dim('/')} ${pc.red(`-${branch.behind}`)}`;
    table.push([
      branch.current ? pc.bold(truncate(branch.name, nameWidth - 1)) : truncate(branch.name, nameWidth - 1),
      statusBadge(branch.status),
      sync,
      pc.dim(relativeTime(branch.lastCommitDate, now)),
      truncate(branch.lastAuthor, authorWidth - 1),
    ]);
  }

  lines.push(...table.toString().split('\n').map((line) => `  ${line.trimEnd()}`), '');

  if (report.totals.merged > 0) {
    lines.push(
      `  ${pc.dim(`Tip: ${report.totals.merged} local branch${report.totals.merged === 1 ? ' is' : 'es are'} already merged into ${report.base ?? 'base'} and safe to prune with \`git branch -d <name>\`.`)}`,
      '',
    );
  }

  return lines.join('\n');
}
