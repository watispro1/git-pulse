import { describe, expect, it } from 'vitest';
import type { Commit } from '../src/git/types.js';
import { buildHeatmap, levelForCount } from '../src/metrics/heatmap.js';

function commit(date: Date): Commit {
  return {
    hash: Math.random().toString(16).slice(2),
    shortHash: 'aaaaaaa',
    author: 'Alteric Turner',
    email: 'alteric@example.com',
    date,
    subject: 'change',
    body: '',
    files: [],
    insertions: 0,
    deletions: 0,
  };
}

describe('levelForCount', () => {
  it('maps small maxima directly', () => {
    expect(levelForCount(0, 4)).toBe(0);
    expect(levelForCount(1, 4)).toBe(1);
    expect(levelForCount(4, 4)).toBe(4);
    expect(levelForCount(0, 0)).toBe(0);
  });

  it('maps counts to four shades for larger maxima', () => {
    expect(levelForCount(1, 10)).toBe(1);
    expect(levelForCount(3, 10)).toBe(2);
    expect(levelForCount(6, 10)).toBe(3);
    expect(levelForCount(9, 10)).toBe(4);
  });
});

describe('buildHeatmap', () => {
  const now = new Date(2026, 5, 15, 12);

  it('builds a 12-month, 7-row grid ending today', () => {
    const commits = [
      commit(new Date(2026, 5, 15, 9)),
      commit(new Date(2026, 5, 15, 10)),
      commit(new Date(2026, 5, 14, 9)),
      commit(new Date(2025, 6, 10, 9)),
      commit(new Date(2020, 0, 1, 9)), // outside the range
    ];
    const heatmap = buildHeatmap(commits, { now, months: 12 });

    expect(heatmap.total).toBe(4);
    expect(heatmap.max).toBe(2);
    expect(heatmap.weeks.length).toBeGreaterThanOrEqual(50);
    expect(heatmap.weeks.length).toBeLessThanOrEqual(54);
    for (const week of heatmap.weeks) expect(week).toHaveLength(7);

    const days = heatmap.weeks.flat().filter((day) => day !== null);
    expect(days[0]?.key).toBe('2025-07-01');
    expect(days[days.length - 1]?.key).toBe('2026-06-15');

    const today = days.find((day) => day?.key === '2026-06-15');
    expect(today?.count).toBe(2);
    expect(today?.level).toBe(2);

    expect(days.some((day) => day?.key === '2020-01-01')).toBe(false);
    expect(heatmap.monthLabels).toHaveLength(12);
    expect(heatmap.monthLabels[0]?.label).toBe('Jul');
  });

  it('handles an empty history', () => {
    const heatmap = buildHeatmap([], { now });
    expect(heatmap.total).toBe(0);
    expect(heatmap.max).toBe(0);
    const span = (heatmap.end.getTime() - heatmap.start.getTime()) / 86_400_000;
    expect(heatmap.weeks.flat().filter(Boolean)).toHaveLength(Math.round(span) + 1);
  });
});
