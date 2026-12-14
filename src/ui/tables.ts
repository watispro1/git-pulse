import Table from 'cli-table3';
import type { Hotspot } from '../metrics/hotspots.js';
import type { AuthorStat } from '../metrics/stats.js';
import { formatDelta, formatNumber, relativeTime, truncate, truncatePath } from './format.js';
import { levelColor, pc } from './theme.js';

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

function scoreBar(score: number, level: Hotspot['level']): string {
  const filled = Math.round(Math.min(100, Math.max(0, score)) / 10);
  return `${levelColor(level)('█'.repeat(filled))}${pc.dim('░'.repeat(10 - filled))}`;
}

export function renderHotspotsTable(
  hotspots: readonly Hotspot[],
  options: { width?: number; now?: Date } = {},
): string[] {
  if (hotspots.length === 0) {
    return [`  ${pc.dim('No file changes found yet.')}`];
  }

  const width = options.width ?? 100;
  const now = options.now ?? new Date();
  const pathWidth = Math.max(22, Math.min(46, width - 60));

  const table = new Table({
    head: [
      pc.dim('SCORE'),
      pc.dim('FILE'),
      pc.dim('COMMITS'),
      pc.dim('CHURN'),
      pc.dim('LINES'),
      pc.dim('LAST'),
    ],
    colWidths: [15, pathWidth, 8, 8, 7, 9],
    colAligns: ['left', 'left', 'right', 'right', 'right', 'right'],
    wordWrap: false,
    chars: BORDERLESS,
    style: { head: [], border: [], 'padding-left': 0, 'padding-right': 1 },
  });

  for (const hotspot of hotspots) {
    table.push([
      `${scoreBar(hotspot.score, hotspot.level)} ${pc.bold(String(hotspot.score))}`,
      truncatePath(hotspot.path, pathWidth - 1),
      String(hotspot.commits),
      formatNumber(hotspot.churn),
      hotspot.lines ? formatNumber(hotspot.lines) : pc.dim('—'),
      pc.dim(relativeTime(hotspot.lastTouched, now)),
    ]);
  }

  return table.toString().split('\n').map((line) => `  ${line.trimEnd()}`);
}

export function renderAuthorsTable(
  authors: readonly AuthorStat[],
  options: { width?: number } = {},
): string[] {
  if (authors.length === 0) return [`  ${pc.dim('No authored commits yet.')}`];

  const width = options.width ?? 100;
  const nameWidth = Math.max(18, Math.min(30, width - 40));

  const table = new Table({
    head: [pc.dim('AUTHOR'), pc.dim('COMMITS'), pc.dim('CHANGED')],
    colWidths: [nameWidth, 9, 18],
    colAligns: ['left', 'right', 'right'],
    wordWrap: false,
    chars: BORDERLESS,
    style: { head: [], border: [], 'padding-left': 0, 'padding-right': 1 },
  });

  for (const author of authors) {
    table.push([
      truncate(author.name, nameWidth - 1),
      String(author.commits),
      formatDelta(author.insertions, author.deletions),
    ]);
  }

  return table.toString().split('\n').map((line) => `  ${line.trimEnd()}`);
}
