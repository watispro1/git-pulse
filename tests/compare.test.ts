import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CliError } from '../src/cli/common.js';
import { runCompare } from '../src/cli/compare.js';
import { readRepository } from '../src/git/repository.js';
import type { Commit } from '../src/git/types.js';
import { buildCompareSummary } from '../src/metrics/compare.js';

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
  const dir = tempDir('git-pulse-compare-');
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
    files: [{ path: 'src/a.ts', insertions: 10, deletions: 2, binary: false }],
    insertions: 10,
    deletions: 2,
    ...overrides,
  };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('buildCompareSummary', () => {
  it('summarizes commits, files and authors for a ref range', () => {
    const later = new Date(2026, 5, 15, 11, 0, 0);
    const summary = buildCompareSummary(
      [
        commit(),
        commit({
          hash: 'b'.repeat(40),
          shortHash: 'bbbbbbb',
          author: 'Sam Doe',
          email: 'sam@example.com',
          date: later,
          files: [
            { path: 'src/a.ts', insertions: 5, deletions: 1, binary: false },
            { path: 'README.md', insertions: 3, deletions: 0, binary: false },
          ],
          insertions: 8,
          deletions: 1,
        }),
      ],
      'v0.1.0',
      'HEAD',
    );

    expect(summary.from).toBe('v0.1.0');
    expect(summary.to).toBe('HEAD');
    expect(summary.rangeLabel).toBe('v0.1.0..HEAD');
    expect(summary.totals).toEqual({
      commits: 2,
      insertions: 18,
      deletions: 3,
      filesChanged: 2,
      authors: 2,
      activeDays: 2,
    });
    expect(summary.files).toHaveLength(2);
    expect(summary.files[0]).toMatchObject({
      path: 'src/a.ts',
      commits: 2,
      insertions: 15,
      deletions: 3,
      churn: 18,
      authors: 2,
      lastTouched: later,
    });
    expect(summary.files[1]).toMatchObject({ path: 'README.md', churn: 3, authors: 1 });
    expect(summary.authors.map((author) => author.name)).toEqual([
      'Alteric Turner',
      'Sam Doe',
    ]);
    expect(summary.files[0]).not.toHaveProperty('status');
  });

  it('handles an empty range without inventing files or authors', () => {
    const summary = buildCompareSummary([], 'main', 'HEAD');
    expect(summary.totals.commits).toBe(0);
    expect(summary.totals.filesChanged).toBe(0);
    expect(summary.files).toEqual([]);
    expect(summary.authors).toEqual([]);
  });
});

describe('compare real git range', () => {
  it('reads only commits in from..to and their changed files', async () => {
    const repo = initRepo();
    writeFileSync(join(repo, 'a.txt'), 'one\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'feat: first'], '2026-06-14T10:00:00Z');
    git(repo, ['tag', 'v0.1.0']);

    writeFileSync(join(repo, 'b.txt'), 'two\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'feat: second'], '2026-06-15T10:00:00Z');

    writeFileSync(join(repo, 'c.txt'), 'three\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'fix: third'], '2026-06-16T10:00:00Z');

    const snapshot = await readRepository({ cwd: repo, range: 'v0.1.0..HEAD' });
    expect(snapshot.commits).toHaveLength(2);
    expect(snapshot.truncated).toBe(false);

    const summary = buildCompareSummary(snapshot.commits, 'v0.1.0', 'HEAD');
    expect(summary.totals.commits).toBe(2);
    expect(summary.totals.filesChanged).toBe(2);
    expect(summary.totals.insertions).toBe(2);
    expect(summary.files.map((file) => file.path).sort()).toEqual(['b.txt', 'c.txt']);
    expect(summary.authors).toHaveLength(1);
    expect(summary.authors[0].commits).toBe(2);
  });

  it('returns an empty clean summary when both refs have the same history', async () => {
    const repo = initRepo();
    writeFileSync(join(repo, 'a.txt'), 'one\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'feat: first'], '2026-06-14T10:00:00Z');

    const snapshot = await readRepository({ cwd: repo, range: 'HEAD..HEAD' });
    const summary = buildCompareSummary(snapshot.commits, 'HEAD', 'HEAD');
    expect(snapshot.commits).toEqual([]);
    expect(summary.totals.commits).toBe(0);
    expect(summary.files).toEqual([]);
  });
});

describe('runCompare validation', () => {
  it('rejects missing refs with a useful hint', async () => {
    await expect(runCompare(undefined, 'HEAD', { json: true })).rejects.toMatchObject({
      name: 'CliError',
      message: 'Missing comparison refs.',
      hint: expect.stringContaining('git-pulse compare <from> <to>'),
    });
    await expect(runCompare('HEAD', undefined, { json: true })).rejects.toBeInstanceOf(CliError);
  });

  it('rejects a ref that does not resolve', async () => {
    await expect(
      runCompare('git-pulse-no-such-ref-xyz', 'HEAD', { json: true }),
    ).rejects.toMatchObject({
      name: 'CliError',
      message: expect.stringContaining('Cannot resolve from ref'),
      hint: expect.stringContaining('branch, tag, or commit hash'),
    });
  });
});
