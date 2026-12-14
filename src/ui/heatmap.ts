import type { Heatmap } from '../metrics/heatmap.js';
import { heat, pc } from './theme.js';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LEVEL_CHARS = ['·', '░', '▒', '▓', '█'];

/**
 * Render the 12-month grid. Two-character cells look best; the renderer falls
 * back to one character per day on narrow terminals so the grid never wraps.
 */
export function renderHeatmapLines(heatmap: Heatmap, width = 120): string[] {
  const cellWidth = heatmap.weeks.length * 2 + 8 <= width ? 2 : 1;
  const labelWidth = 4;
  const lines: string[] = [];

  // Month labels.
  const monthRow: string[] = Array.from(
    { length: heatmap.weeks.length * cellWidth + 4 },
    () => ' ',
  );
  let cursor = 0;
  for (const month of heatmap.monthLabels) {
    const at = labelWidth + month.weekIndex * cellWidth;
    if (at < cursor) continue;
    for (let index = 0; index < month.label.length; index += 1) {
      monthRow[at + index] = month.label[index];
    }
    cursor = at + month.label.length + 1;
  }
  lines.push(monthRow.join('').trimEnd());

  // Seven rows, Sunday first. Label Monday, Wednesday and Friday like GitHub.
  for (let row = 0; row < 7; row += 1) {
    const label = row === 1 || row === 3 || row === 5 ? DAY_LABELS[row] : '';
    let line = pc.dim(label.padEnd(3)) + ' ';
    for (const week of heatmap.weeks) {
      const day = week[row];
      if (!day) {
        line += ' '.repeat(cellWidth);
        continue;
      }
      const glyph = heat(LEVEL_CHARS[day.level], day.level);
      line += cellWidth === 2 ? `${glyph} ` : glyph;
    }
    lines.push(line.trimEnd());
  }

  const legend = `${pc.dim('Less')} ${heat('·', 0)} ${heat('░', 1)} ${heat('▒', 2)} ${heat('▓', 3)} ${heat('█', 4)} ${pc.dim('More')}  ${pc.dim('·')} ${heatmap.total} commits`;
  lines.push(`    ${legend}`);
  return lines;
}
