import { describe, expect, it } from 'vitest';
import type { Commit } from '../src/git/types.js';
import {
  filterIgnoredFiles,
  matchesIgnorePattern,
  shouldIgnorePath,
} from '../src/metrics/ignore.js';

function makeCommit(paths: string[]): Commit {
  return {
    hash: 'abc1234',
    shortHash: 'abc1234',
    author: 'Ada',
    email: 'ada@example.com',
    date: new Date('2026-12-20T12:00:00Z'),
    subject: 'feat: test',
    body: '',
    files: paths.map((path) => ({ path, insertions: 10, deletions: 2, binary: false })),
    insertions: paths.length * 10,
    deletions: paths.length * 2,
  };
}

describe('matchesIgnorePattern & shouldIgnorePath', () => {
  it('matches directory prefixes, exact paths, and single/double-star globs', () => {
    expect(matchesIgnorePattern('dist/index.js', 'dist/')).toBe(true);
    expect(matchesIgnorePattern('src/dist/index.js', 'dist/')).toBe(false);
    expect(matchesIgnorePattern('package-lock.json', 'package-lock.json')).toBe(true);
    expect(matchesIgnorePattern('src/a.snap', '*.snap')).toBe(true);
    expect(matchesIgnorePattern('a.snap', '*.snap')).toBe(true);
    expect(matchesIgnorePattern('src/api/client.gen.ts', 'src/**/*.gen.ts')).toBe(true);
    expect(matchesIgnorePattern('src/client.gen.ts', 'src/**/*.gen.ts')).toBe(true);
    expect(matchesIgnorePattern('src/client.ts', 'src/**/*.gen.ts')).toBe(false);
    expect(matchesIgnorePattern('prisma\\migrations\\001.sql', 'prisma/migrations/')).toBe(true);
  });

  it('returns false when patterns list is empty', () => {
    expect(shouldIgnorePath('src/core.ts', [])).toBe(false);
  });
});

describe('filterIgnoredFiles', () => {
  it('strips matching files from commits while preserving other files', () => {
    const commits = [
      makeCommit(['src/core.ts', 'generated/types.ts', 'package-lock.json']),
    ];
    const filtered = filterIgnoredFiles(commits, ['generated/', 'package-lock.json']);
    expect(filtered[0].files.map((f) => f.path)).toEqual(['src/core.ts']);
  });

  it('returns commits untouched when patterns are empty', () => {
    const commits = [makeCommit(['src/core.ts'])];
    expect(filterIgnoredFiles(commits, [])).toEqual(commits);
  });
});
