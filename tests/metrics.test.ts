import { describe, expect, it } from 'vitest';
import type { Commit } from '../src/git/types.js';
import {
  busiestHours,
  commitsBetween,
  dailyCounts,
  peakHour,
  summarize,
  topAuthors,
} from '../src/metrics/stats.js';
import {
  activeDayKeys,
  computeStreak,
  dayKey,
  dayNumber,
} from '../src/metrics/streaks.js';
import { parseSince, windowDays } from '../src/metrics/ranges.js';
import {
  buildStandupBullets,
  groupCommitSubjects,
  repositoryAreas,
} from '../src/metrics/standup.js';

export function commit(overrides: Partial<Commit> = {}): Commit {
  return {
    hash: 'a'.repeat(40),
    shortHash: 'aaaaaaa',
    author: 'Alteric Turner',
    email: 'alteric@example.com',
    date: new Date(2026, 5, 15, 10, 0, 0),
    subject: 'feat: add something',
    body: '',
    files: [{ path: 'src/cli/index.ts', insertions: 10, deletions: 2, binary: false }],
    insertions: 10,
    deletions: 2,
    ...overrides,
  };
}

function localDate(year: number, month: number, day: number, hour = 10): Date {
  return new Date(year, month - 1, day, hour, 0, 0);
}

describe('summarize', () => {
  it('counts commits, lines, unique files, authors and active days', () => {
    const commits = [
      commit(),
      commit({
        hash: 'b'.repeat(40),
        email: 'sam@example.com',
        author: 'Sam Doe',
        insertions: 5,
        deletions: 1,
        date: localDate(2026, 6, 14),
        files: [
          { path: 'src/cli/index.ts', insertions: 5, deletions: 1, binary: false },
          { path: 'README.md', insertions: 0, deletions: 0, binary: true },
        ],
      }),
    ];

    expect(summarize(commits)).toEqual({
      commits: 2,
      insertions: 15,
      deletions: 3,
      filesChanged: 2,
      authors: 2,
      activeDays: 2,
    });
  });

  it('returns zero values for an empty history', () => {
    expect(summarize([])).toEqual({
      commits: 0,
      insertions: 0,
      deletions: 0,
      filesChanged: 0,
      authors: 0,
      activeDays: 0,
    });
  });
});

describe('authors, hours and daily counts', () => {
  it('merges authors by email and sorts by commits', () => {
    const commits = [
      commit(),
      commit({ email: 'sam@example.com', author: 'Sam Doe' }),
      commit({ subject: 'second' }),
    ];
    const authors = topAuthors(commits, 5);
    expect(authors[0]).toMatchObject({ name: 'Alteric Turner', commits: 2 });
    expect(authors[1]).toMatchObject({ name: 'Sam Doe', commits: 1 });
  });

  it('buckets commits by local hour and finds the peak', () => {
    const commits = [
      commit({ date: localDate(2026, 6, 15, 9) }),
      commit({ date: localDate(2026, 6, 15, 9) }),
      commit({ date: localDate(2026, 6, 15, 17) }),
    ];
    const buckets = busiestHours(commits);
    expect(buckets).toHaveLength(24);
    expect(buckets[9].commits).toBe(2);
    expect(peakHour(buckets)).toEqual({ hour: 9, commits: 2 });
    expect(peakHour(busiestHours([]))).toBeNull();
  });

  it('builds an ordered 30-day series ending today', () => {
    const end = localDate(2026, 6, 15);
    const series = dailyCounts(
      [commit({ date: localDate(2026, 6, 15, 1) }), commit({ date: localDate(2026, 6, 10) })],
      30,
      end,
    );
    expect(series).toHaveLength(30);
    expect(series[29]?.key).toBe('2026-06-15');
    expect(series[29]?.commits).toBe(1);
    expect(series[24]?.key).toBe('2026-06-10');
    expect(series[24]?.commits).toBe(1);
  });

  it('filters commits by date window', () => {
    const commits = [
      commit({ date: localDate(2026, 6, 15) }),
      commit({ date: localDate(2026, 6, 10) }),
    ];
    const window = commitsBetween(commits, localDate(2026, 6, 14), localDate(2026, 6, 15, 23));
    expect(window).toHaveLength(1);
  });
});

describe('streaks', () => {
  it('counts a streak that includes today', () => {
    const streak = computeStreak(
      ['2026-06-10', '2026-06-11', '2026-06-12', '2026-06-13', '2026-06-14', '2026-06-15'],
      localDate(2026, 6, 15),
    );
    expect(streak.current).toBe(6);
    expect(streak.longest).toBe(6);
    expect(streak.activeDays).toBe(6);
    expect(streak.lastActive).toBe('2026-06-15');
  });

  it('keeps a streak alive when the last active day was yesterday', () => {
    const streak = computeStreak(
      ['2026-06-12', '2026-06-13', '2026-06-14'],
      localDate(2026, 6, 15),
    );
    expect(streak.current).toBe(3);
  });

  it('breaks a streak after two quiet days', () => {
    const streak = computeStreak(['2026-06-10', '2026-06-11'], localDate(2026, 6, 15));
    expect(streak.current).toBe(0);
    expect(streak.longest).toBe(2);
    expect(streak.lastActive).toBe('2026-06-11');
  });

  it('tracks the longest run across gaps', () => {
    const streak = computeStreak(
      ['2026-01-01', '2026-01-02', '2026-01-03', '2026-02-01', '2026-02-02'],
      localDate(2026, 6, 15),
    );
    expect(streak.longest).toBe(3);
    expect(streak.current).toBe(0);
  });

  it('handles empty history and duplicate days', () => {
    expect(computeStreak([], localDate(2026, 6, 15))).toEqual({
      current: 0,
      longest: 0,
      lastActive: null,
      activeDays: 0,
    });
    const streak = computeStreak(['2026-06-15', '2026-06-15'], localDate(2026, 6, 15));
    expect(streak.current).toBe(1);
    expect(streak.activeDays).toBe(1);
  });

  it('uses local day keys and DST-safe day numbers', () => {
    expect(dayKey(localDate(2026, 1, 5))).toBe('2026-01-05');
    expect(dayNumber('2026-03-09') - dayNumber('2026-03-08')).toBe(1);
    expect(dayNumber('2026-12-31') - dayNumber('2026-01-01')).toBe(364);
    const commits = [commit(), commit({ date: localDate(2026, 6, 14) })];
    expect(activeDayKeys(commits).sort()).toEqual(['2026-06-14', '2026-06-15']);
  });
});

describe('parseSince', () => {
  const now = new Date('2026-06-15T12:00:00.000Z');

  it('parses relative hours, days and weeks', () => {
    expect(parseSince('24h', now).date.toISOString()).toBe('2026-06-14T12:00:00.000Z');
    expect(parseSince('7d', now).date.toISOString()).toBe('2026-06-08T12:00:00.000Z');
    expect(parseSince('2w', now).date.toISOString()).toBe('2026-06-01T12:00:00.000Z');
    expect(parseSince('7d', now).label).toBe('last 7 days');
  });

  it('parses dates and today', () => {
    expect(parseSince('2026-01-01', now).label).toBe('since 2026-01-01');
    const today = parseSince('today', now);
    expect(today.label).toBe('today');
    expect(today.date.getHours()).toBe(0);
  });

  it('rejects invalid and future values', () => {
    expect(() => parseSince('nonsense', now)).toThrow(/Cannot read --since/);
    expect(() => parseSince('2027-01-01', now)).toThrow(/future/);
    expect(() => parseSince('0d', now)).toThrow(/positive/);
  });

  it('counts window days', () => {
    expect(windowDays(new Date('2026-06-14T12:00:00Z'), now)).toBe(1);
    expect(windowDays(new Date('2026-06-08T12:00:00Z'), now)).toBe(7);
  });
});

describe('standup bullets', () => {
  it('builds deterministic local bullets', () => {
    const commits = [
      commit({ subject: 'feat: add JSON output' }),
      commit({ hash: 'b'.repeat(40), subject: 'fix: empty repo crash' }),
    ];
    const bullets = buildStandupBullets({
      commits,
      totals: summarize(commits),
      authors: topAuthors(commits),
      areas: repositoryAreas(commits),
      rangeLabel: 'last 24 hours',
      branch: 'main',
      windowDayCount: 1,
    });

    expect(bullets[0]).toContain('2 commits');
    expect(bullets.join('\n')).toContain('fixed 1 bug');
    expect(bullets.join('\n')).toContain('Most activity in src/cli');
    expect(bullets.join('\n')).toContain('On main');
    // No-AI fallback includes formatted, grouped commit subjects.
    expect(bullets).toContain('Added: Add JSON output.');
    expect(bullets).toContain('Fixed: Empty repo crash.');
  });

  it('handles a quiet window', () => {
    const bullets = buildStandupBullets({
      commits: [],
      totals: summarize([]),
      authors: [],
      areas: [],
      rangeLabel: 'last 24 hours',
      branch: 'main',
      windowDayCount: 1,
    });
    expect(bullets).toEqual(['No commits last 24 hours. The repository is quiet.']);
  });

  it('groups and deduplicates commit subjects for the fallback', () => {
    const groups = groupCommitSubjects([
      commit({ subject: 'feat: add grouped subjects' }),
      commit({ subject: 'feat: add grouped subjects' }),
      commit({ subject: 'Merge branch feature' }),
      commit({ subject: 'chore: release v1.2.3' }),
    ]);

    expect(groups).toEqual([
      { title: 'Added', subjects: ['Add grouped subjects'] },
    ]);
  });

  it('groups files by their first two path segments', () => {
    const areas = repositoryAreas([
      commit({
        files: [
          { path: 'src/ui/dashboard.ts', insertions: 1, deletions: 0, binary: false },
          { path: 'src/ui/tables.ts', insertions: 1, deletions: 0, binary: false },
          { path: 'README.md', insertions: 1, deletions: 0, binary: false },
        ],
      }),
    ]);
    expect(areas[0]).toMatchObject({ area: 'src/ui', commits: 1 });
    expect(areas[1]).toMatchObject({ area: 'README.md', commits: 1 });
  });
});
