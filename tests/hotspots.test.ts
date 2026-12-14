import { describe, expect, it } from 'vitest';
import type { Commit } from '../src/git/types.js';
import {
  codeWeight,
  collectFileChurn,
  rankHotspots,
} from '../src/metrics/hotspots.js';

const now = new Date('2026-06-15T12:00:00Z');

function makeCommit(
  files: Array<{ path: string; insertions: number; deletions: number }>,
  date = now,
): Commit {
  return {
    hash: Math.random().toString(16).slice(2),
    shortHash: 'aaaaaaa',
    author: 'Alteric Turner',
    email: 'alteric@example.com',
    date,
    subject: 'change',
    body: '',
    files: files.map((file) => ({ ...file, binary: false })),
    insertions: files.reduce((total, file) => total + file.insertions, 0),
    deletions: files.reduce((total, file) => total + file.deletions, 0),
  };
}

describe('collectFileChurn', () => {
  it('aggregates counts, lines, authors and latest touch', () => {
    const older = new Date('2026-06-10T12:00:00Z');
    const commits = [
      makeCommit([{ path: 'src/a.ts', insertions: 10, deletions: 2 }]),
      makeCommit([{ path: 'src/a.ts', insertions: 4, deletions: 6 }], older),
      makeCommit([{ path: 'src/a.ts', insertions: 1, deletions: 0 }], older),
    ];
    commits[2].email = 'sam@example.com';

    const [file] = collectFileChurn(commits);
    expect(file).toMatchObject({
      path: 'src/a.ts',
      commits: 3,
      insertions: 15,
      deletions: 8,
      churn: 23,
      authors: 2,
    });
    expect(file.lastTouched.toISOString()).toBe(now.toISOString());
  });

  it('returns an empty list for no files', () => {
    expect(collectFileChurn([])).toEqual([]);
  });
});

describe('codeWeight', () => {
  it('down-weights locks, generated files and docs', () => {
    expect(codeWeight('src/index.ts')).toBe(1);
    expect(codeWeight('README.md')).toBe(0.5);
    expect(codeWeight('tests/parse.test.ts')).toBe(0.75);
    expect(codeWeight('package-lock.json')).toBe(0.15);
    expect(codeWeight('dist/bundle.min.js')).toBe(0.15);
    expect(codeWeight('assets/logo.png')).toBe(0.6);
  });
});

describe('rankHotspots', () => {
  it('ranks high churn above low churn', () => {
    const files = collectFileChurn([
      makeCommit([
        { path: 'src/busy.ts', insertions: 100, deletions: 40 },
        { path: 'src/quiet.ts', insertions: 1, deletions: 0 },
      ]),
      makeCommit([{ path: 'src/busy.ts', insertions: 80, deletions: 20 }]),
    ]);

    const ranked = rankHotspots(files, { now, top: 2 });
    expect(ranked[0]?.path).toBe('src/busy.ts');
    expect(ranked[0]?.score).toBeGreaterThan(ranked[1]?.score ?? 0);
    expect(ranked[0]?.level).toMatch(/low|medium|high/);
  });

  it('keeps scores in the 0-100 range and respects top', () => {
    const files = collectFileChurn(
      Array.from({ length: 12 }, (_value, index) =>
        makeCommit([{ path: `src/file${index}.ts`, insertions: index * 10 + 1, deletions: index }]),
      ),
    );
    const ranked = rankHotspots(files, { now, top: 5 });
    expect(ranked).toHaveLength(5);
    for (const file of ranked) {
      expect(file.score).toBeGreaterThanOrEqual(0);
      expect(file.score).toBeLessThanOrEqual(100);
    }
    expect(rankHotspots(files, { now, top: 0 })).toEqual([]);
    expect(rankHotspots([], { now })).toEqual([]);
  });

  it('down-weights lock files against source files', () => {
    const files = collectFileChurn([
      makeCommit([{ path: 'package-lock.json', insertions: 5000, deletions: 4000 }]),
      makeCommit([{ path: 'src/core.ts', insertions: 200, deletions: 50 }]),
    ]);
    const ranked = rankHotspots(files, { now, top: 2 });
    expect(ranked[0]?.path).toBe('src/core.ts');
  });

  it('uses recency to break ties', () => {
    const old = new Date('2025-06-01T12:00:00Z');
    const files = collectFileChurn([
      makeCommit([{ path: 'src/old.ts', insertions: 10, deletions: 5 }], old),
      makeCommit([{ path: 'src/new.ts', insertions: 10, deletions: 5 }], now),
    ]);
    const ranked = rankHotspots(files, { now, top: 2 });
    expect(ranked[0]?.path).toBe('src/new.ts');
  });

  it('includes the size signal when line counts exist', () => {
    const files = collectFileChurn([
      makeCommit([{ path: 'src/small.ts', insertions: 10, deletions: 0 }]),
      makeCommit([{ path: 'src/large.ts', insertions: 10, deletions: 0 }]),
    ]);
    const ranked = rankHotspots(
      files.map((file) => ({ ...file, lines: file.path.includes('large') ? 1200 : 20 })),
      { now, top: 2 },
    );
    expect(ranked[0]?.path).toBe('src/large.ts');
    expect(ranked[0]?.breakdown.size).toBeGreaterThan(0);
    for (const file of ranked) {
      expect(file.breakdown.churn).toBeGreaterThanOrEqual(0);
      expect(file.breakdown.recency).toBeGreaterThanOrEqual(0);
    }
  });

  it('handles files with zero churn', () => {
    const files = collectFileChurn([
      makeCommit([{ path: 'assets/logo.png', insertions: 0, deletions: 0 }]),
    ]);
    const [file] = rankHotspots(files, { now, top: 1 });
    expect(file.score).toBe(0);
    expect(file.level).toBe('low');
  });
});
