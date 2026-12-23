import { describe, expect, it } from 'vitest';
import type { Commit } from '../src/git/types.js';
import { computeTemporalCoupling } from '../src/metrics/coupling.js';
import { renderCouplingReport } from '../src/ui/coupling.js';

function makeCommit(hash: string, paths: string[]): Commit {
  return {
    hash,
    shortHash: hash.slice(0, 7),
    author: 'Dev',
    email: 'dev@example.com',
    date: new Date('2026-12-18T10:00:00Z'),
    subject: `feat: commit ${hash}`,
    body: '',
    files: paths.map((path) => ({ path, insertions: 5, deletions: 2, binary: false })),
    insertions: paths.length * 5,
    deletions: paths.length * 2,
  };
}

describe('temporal coupling', () => {
  it('finds pairs that repeatedly change together and flags cross-directory coupling', () => {
    const commits = [
      makeCommit('1111111', ['src/auth/login.ts', 'tests/auth.test.ts']),
      makeCommit('2222222', ['src/auth/login.ts', 'tests/auth.test.ts']),
      makeCommit('3333333', ['src/auth/login.ts', 'tests/auth.test.ts', 'src/auth/token.ts']),
      makeCommit('4444444', ['src/auth/login.ts', 'src/auth/token.ts']),
    ];

    const summary = computeTemporalCoupling(commits, { minCommits: 2, top: 5 });
    expect(summary.analyzedCommits).toBe(4);
    expect(summary.skippedBulkCommits).toBe(0);
    expect(summary.pairs).toHaveLength(2);

    const top = summary.pairs[0];
    expect(top.fileA).toBe('src/auth/login.ts');
    expect(top.fileB).toBe('tests/auth.test.ts');
    expect(top.coChanges).toBe(3);
    expect(top.couplingPercent).toBe(100);
    expect(top.crossDirectory).toBe(true);

    const second = summary.pairs[1];
    expect(second.fileA).toBe('src/auth/login.ts');
    expect(second.fileB).toBe('src/auth/token.ts');
    expect(second.coChanges).toBe(2);
    expect(second.crossDirectory).toBe(false);
  });

  it('skips bulk formatting commits above maxFilesPerCommit', () => {
    const bulkPaths = Array.from({ length: 50 }, (_, i) => `src/file-${i}.ts`);
    const commits = [
      makeCommit('bulk1', bulkPaths),
      makeCommit('bulk2', bulkPaths),
    ];

    const summary = computeTemporalCoupling(commits, { maxFilesPerCommit: 40 });
    expect(summary.skippedBulkCommits).toBe(2);
    expect(summary.pairs).toHaveLength(0);
  });

  it('returns empty pairs when no pair meets minCommits', () => {
    const commits = [
      makeCommit('1111111', ['a.ts', 'b.ts']),
      makeCommit('2222222', ['c.ts', 'd.ts']),
    ];
    const summary = computeTemporalCoupling(commits, { minCommits: 2 });
    expect(summary.pairs).toHaveLength(0);
  });
});

describe('renderCouplingReport --explain', () => {
  const repo = {
    root: '/tmp/demo',
    branch: 'main',
    head: 'abc1234',
    detached: false,
    commits: [],
    scannedCommits: 4,
    maxCommits: 200,
    truncated: false,
  };

  it('hints at --explain in default footer without breakdown section', () => {
    const summary = computeTemporalCoupling(
      [
        makeCommit('1111111', ['src/a.ts', 'src/b.ts']),
        makeCommit('2222222', ['src/a.ts', 'src/b.ts']),
      ],
      { minCommits: 2, top: 5 },
    );
    const out = renderCouplingReport({ repo, summary, minCommits: 2 });
    expect(out).toContain('--explain');
    expect(out).not.toContain('PAIR BREAKDOWN');
  });

  it('renders pair breakdown with commit counts, Jaccard, and limits when explain is true', () => {
    const summary = computeTemporalCoupling(
      [
        makeCommit('1111111', ['src/auth/login.ts', 'tests/auth.test.ts']),
        makeCommit('2222222', ['src/auth/login.ts', 'tests/auth.test.ts']),
        makeCommit('3333333', ['src/auth/login.ts', 'src/other.ts']),
      ],
      { minCommits: 2, top: 5 },
    );
    const out = renderCouplingReport({ repo, summary, minCommits: 2, explain: true });
    expect(out).toContain('PAIR BREAKDOWN');
    expect(out).toContain('HOW IT WORKS & LIMITS');
    expect(out).toContain('Jaccard 67%');
    expect(out).toContain('3 commits');
    expect(out).toContain('2 commits');
    expect(out).toContain('40 files');
  });

  it('still renders HOW IT WORKS & LIMITS when explain is true and no pairs match', () => {
    const summary = computeTemporalCoupling([makeCommit('1111111', ['a.ts', 'b.ts'])], {
      minCommits: 2,
    });
    const out = renderCouplingReport({ repo, summary, minCommits: 2, explain: true });
    expect(out).toContain('No file pairs changed together');
    expect(out).toContain('HOW IT WORKS & LIMITS');
    expect(out).not.toContain('PAIR BREAKDOWN');
  });
});
