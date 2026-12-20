import { describe, expect, it } from 'vitest';
import type { Commit } from '../src/git/types.js';
import { buildVelocityReport } from '../src/metrics/velocity.js';

function makeCommit(hash: string, isoDate: string, insertions = 10, deletions = 2): Commit {
  return {
    hash,
    shortHash: hash.slice(0, 7),
    author: 'Ada',
    email: 'ada@example.com',
    date: new Date(isoDate),
    subject: `feat: commit ${hash}`,
    body: '',
    files: [{ path: 'src/index.ts', insertions, deletions, binary: false }],
    insertions,
    deletions,
  };
}

describe('weekly velocity', () => {
  it('groups commits into weekly buckets and detects accelerating trend', () => {
    const now = new Date('2026-12-19T12:00:00Z');
    const commits = [
      // Prior half: 1 commit
      makeCommit('1', '2026-11-25T10:00:00Z', 10, 0),
      // Recent half: 4 commits
      makeCommit('2', '2026-12-10T10:00:00Z', 20, 5),
      makeCommit('3', '2026-12-16T10:00:00Z', 30, 5),
      makeCommit('4', '2026-12-17T10:00:00Z', 15, 2),
      makeCommit('5', '2026-12-18T10:00:00Z', 25, 3),
    ];

    const report = buildVelocityReport(commits, { weeks: 4, now });
    expect(report.weeks).toHaveLength(4);
    expect(report.totalCommits).toBe(5);
    expect(report.averageCommitsPerWeek).toBe(1.3);
    expect(report.trend).toBe('accelerating');
    expect(report.trendDeltaPercent).toBeGreaterThan(100);
    expect(report.peakWeek?.commits).toBe(3);
  });

  it('handles empty commit history cleanly', () => {
    const report = buildVelocityReport([], { weeks: 6, now: new Date('2026-12-19T12:00:00Z') });
    expect(report.weeks).toHaveLength(6);
    expect(report.totalCommits).toBe(0);
    expect(report.averageCommitsPerWeek).toBe(0);
    expect(report.peakWeek).toBeNull();
    expect(report.trend).toBe('steady');
    expect(report.trendDeltaPercent).toBe(0);
  });
});
