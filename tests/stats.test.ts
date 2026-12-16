import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readRepository } from '../src/git/repository.js';
import type { Commit } from '../src/git/types.js';
import {
  buildAuthorStats,
  filterCommitsByAuthor,
  normalizeAuthorFilter,
} from '../src/metrics/author-stats.js';

const tempDirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function git(cwd: string, args: string[], date?: string): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: '1',
      ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}),
    },
  }).trim();
}

function initRepo(): string {
  const dir = tempDir('git-pulse-stats-');
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.name', 'Alteric Turner']);
  git(dir, ['config', 'user.email', 'alteric@example.com']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  return dir;
}

function commit(overrides: Partial<Commit> = {}): Commit {
  return {
    hash: 'a'.repeat(40),
    shortHash: 'aaaaaaa',
    author: 'Alteric Turner',
    email: 'alteric@example.com',
    date: new Date(2026, 5, 14, 10, 0, 0),
    subject: 'feat: add something',
    body: '',
    files: [{ path: 'src/cli/index.ts', insertions: 10, deletions: 2, binary: false }],
    insertions: 10,
    deletions: 2,
    ...overrides,
  };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('author filtering', () => {
  const commits = [
    commit(),
    commit({
      hash: 'b'.repeat(40),
      shortHash: 'bbbbbbb',
      author: 'Sam Doe',
      email: 'sam@example.com',
      files: [{ path: 'src/api/feature.ts', insertions: 4, deletions: 0, binary: false }],
      insertions: 4,
      deletions: 0,
    }),
    commit({
      hash: 'c'.repeat(40),
      shortHash: 'ccccccc',
      author: 'Mia Chen',
      email: 'mia@example.com',
    }),
  ];

  it('matches author names and emails case-insensitively', () => {
    expect(filterCommitsByAuthor(commits, 'sam').map((item) => item.author)).toEqual(['Sam Doe']);
    expect(filterCommitsByAuthor(commits, 'SAM@EXAMPLE.COM')[0]?.author).toBe('Sam Doe');
    expect(filterCommitsByAuthor(commits, 'chen')).toHaveLength(1);
  });

  it('treats blank or missing queries as all authors', () => {
    expect(normalizeAuthorFilter(undefined)).toBeNull();
    expect(normalizeAuthorFilter('   ')).toBeNull();
    expect(normalizeAuthorFilter('  sam ')).toBe('sam');
    expect(filterCommitsByAuthor(commits)).toHaveLength(3);
    expect(filterCommitsByAuthor(commits, '')).toHaveLength(3);
  });

  it('returns no matches for an unknown author', () => {
    expect(filterCommitsByAuthor(commits, 'nobody')).toEqual([]);
  });
});

describe('buildAuthorStats', () => {
  it('builds totals, authors, areas and top files for one author', () => {
    const commits = [
      commit({
        date: new Date(2026, 5, 14, 10, 0, 0),
        files: [
          { path: 'src/api/a.ts', insertions: 10, deletions: 2, binary: false },
          { path: 'README.md', insertions: 1, deletions: 0, binary: false },
        ],
        insertions: 11,
        deletions: 2,
      }),
      commit({
        hash: 'b'.repeat(40),
        shortHash: 'bbbbbbb',
        date: new Date(2026, 5, 15, 10, 0, 0),
        files: [{ path: 'src/api/a.ts', insertions: 3, deletions: 1, binary: false }],
        insertions: 3,
        deletions: 1,
      }),
      commit({
        hash: 'c'.repeat(40),
        shortHash: 'ccccccc',
        author: 'Sam Doe',
        email: 'sam@example.com',
      }),
    ];

    const stats = buildAuthorStats(commits, 'alteric', { topFiles: 1 });
    expect(stats.authorFilter).toBe('alteric');
    expect(stats.commits).toHaveLength(2);
    expect(stats.totals).toMatchObject({
      commits: 2,
      insertions: 14,
      deletions: 3,
      filesChanged: 2,
      authors: 1,
    });
    expect(stats.authors).toEqual([
      {
        name: 'Alteric Turner',
        email: 'alteric@example.com',
        commits: 2,
        insertions: 14,
        deletions: 3,
      },
    ]);
    expect(stats.areas[0]).toMatchObject({ area: 'src/api', commits: 2 });
    expect(stats.files).toHaveLength(1);
    expect(stats.files[0]).toMatchObject({
      path: 'src/api/a.ts',
      commits: 2,
      insertions: 13,
      deletions: 3,
      churn: 16,
    });
  });

  it('returns zero totals and empty lists when no author matches', () => {
    const stats = buildAuthorStats([commit()], 'nobody');
    expect(stats.authorFilter).toBe('nobody');
    expect(stats.commits).toEqual([]);
    expect(stats.totals).toEqual({
      commits: 0,
      insertions: 0,
      deletions: 0,
      filesChanged: 0,
      authors: 0,
      activeDays: 0,
    });
    expect(stats.authors).toEqual([]);
    expect(stats.areas).toEqual([]);
    expect(stats.files).toEqual([]);
  });

  it('keeps all authors when no filter is set', () => {
    const stats = buildAuthorStats(
      [
        commit(),
        commit({
          hash: 'b'.repeat(40),
          shortHash: 'bbbbbbb',
          author: 'Sam Doe',
          email: 'sam@example.com',
          insertions: 4,
        }),
      ],
      undefined,
    );
    expect(stats.authorFilter).toBeNull();
    expect(stats.commits).toHaveLength(2);
    expect(stats.totals.authors).toBe(2);
    expect(stats.authors).toHaveLength(2);
  });
});

describe('stats real git author filtering', () => {
  it('filters real commits from git by author name', async () => {
    const repo = initRepo();
    writeFileSync(join(repo, 'a.txt'), 'one\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'feat: first'], '2026-06-14T10:00:00Z');

    git(repo, ['config', 'user.name', 'Sam Doe']);
    git(repo, ['config', 'user.email', 'sam@example.com']);
    mkdirSync(join(repo, 'src', 'api'), { recursive: true });
    writeFileSync(join(repo, 'src', 'api', 'feature.ts'), 'two\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'fix: second'], '2026-06-15T10:00:00Z');

    const snapshot = await readRepository({ cwd: repo });
    expect(snapshot.commits).toHaveLength(2);

    const stats = buildAuthorStats(snapshot.commits, 'sam');
    expect(stats.commits).toHaveLength(1);
    expect(stats.totals.commits).toBe(1);
    expect(stats.authors[0]).toMatchObject({
      name: 'Sam Doe',
      email: 'sam@example.com',
      commits: 1,
    });
    expect(stats.files.map((file) => file.path)).toEqual(['src/api/feature.ts']);
    expect(stats.areas[0]).toMatchObject({ area: 'src/api', commits: 1 });

    const none = buildAuthorStats(snapshot.commits, 'nobody');
    expect(none.commits).toEqual([]);
    expect(none.totals.commits).toBe(0);
  });
});
