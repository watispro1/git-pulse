import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Commit } from '../src/git/types.js';
import { buildReview, buildReviewFocus } from '../src/metrics/review.js';
import { summarize } from '../src/metrics/stats.js';
import { runReview } from '../src/cli/review.js';

const originalCwd = process.cwd();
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

function initRepo(branch = 'main'): string {
  const dir = tempDir('git-pulse-review-');
  git(dir, ['init', '-b', branch]);
  git(dir, ['config', 'user.name', 'Alteric Turner']);
  git(dir, ['config', 'user.email', 'alteric@example.com']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  git(dir, ['config', 'core.autocrlf', 'false']);
  return dir;
}

function commitFile(
  repo: string,
  file: string,
  content: string,
  message: string,
  date: string,
): void {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), content);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-m', message], date);
}

function makeCommit(overrides: Partial<Commit> = {}): Commit {
  return {
    hash: 'a'.repeat(40),
    shortHash: 'aaaaaaa',
    author: 'Alteric Turner',
    email: 'alteric@example.com',
    date: new Date('2026-06-15T10:00:00Z'),
    subject: 'feat: add review command',
    body: '',
    files: [{ path: 'src/review.ts', insertions: 10, deletions: 2, binary: false }],
    insertions: 10,
    deletions: 2,
    ...overrides,
  };
}

async function withStdout<T>(fn: () => Promise<T>): Promise<{ result: T; output: string }> {
  let output = '';
  const write = ((chunk: string | Uint8Array) => {
    output += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    return true;
  }) as unknown as typeof process.stdout.write;
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation(write);
  try {
    const result = await fn();
    return { result, output };
  } finally {
    spy.mockRestore();
  }
}

afterEach(() => {
  process.chdir(originalCwd);
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('review metrics', () => {
  it('summarizes commits, files, authors and scores', () => {
    const commits = [
      makeCommit({
        files: [
          { path: 'src/big.ts', insertions: 200, deletions: 50, binary: false },
          { path: 'src/small.ts', insertions: 5, deletions: 1, binary: false },
        ],
        insertions: 205,
        deletions: 51,
      }),
      makeCommit({
        hash: 'b'.repeat(40),
        shortHash: 'bbbbbbb',
        author: 'Sam Doe',
        email: 'sam@example.com',
        subject: 'fix: tune review',
        files: [
          { path: 'src/big.ts', insertions: 100, deletions: 20, binary: false },
          { path: 'README.md', insertions: 2, deletions: 0, binary: false },
        ],
        insertions: 102,
        deletions: 20,
      }),
    ];
    const sizes = new Map([
      ['src/big.ts', 500],
      ['src/small.ts', 20],
      ['README.md', 100],
    ]);

    const review = buildReview(commits, {
      sizes,
      topFiles: 2,
      now: new Date('2026-06-15T12:00:00Z'),
    });

    expect(review.totals).toEqual(summarize(commits));
    expect(review.totals).toMatchObject({ commits: 2, filesChanged: 3, authors: 2 });
    expect(review.files).toHaveLength(2);
    expect(review.files[0]).toMatchObject({
      path: 'src/big.ts',
      commits: 2,
      insertions: 300,
      deletions: 70,
      churn: 370,
      authors: 2,
      lines: 500,
    });
    expect(typeof review.files[0].score).toBe('number');
    expect(['low', 'medium', 'high']).toContain(review.files[0].level);
    expect(review.files[1].path).toBe('src/small.ts');
    expect(review.authors[0]).toMatchObject({ name: 'Alteric Turner', commits: 1 });
    expect(review.focus.join('\n')).toContain('Large file change: src/big.ts');
  });

  it('adds deterministic review focus notes for large and mixed changes', () => {
    const files = [
      {
        path: 'src/core.ts',
        commits: 8,
        insertions: 150,
        deletions: 20,
        churn: 170,
        authors: 3,
        lastTouched: new Date('2026-06-15T10:00:00Z'),
        score: 55,
        level: 'medium' as const,
      },
      {
        path: 'src/risk.ts',
        commits: 4,
        insertions: 60,
        deletions: 10,
        churn: 70,
        authors: 2,
        lastTouched: new Date('2026-06-14T10:00:00Z'),
        score: 75,
        level: 'high' as const,
      },
    ];
    const totals = {
      commits: 12,
      insertions: 600,
      deletions: 120,
      filesChanged: 12,
      authors: 5,
      activeDays: 4,
    };
    const focus = buildReviewFocus({
      totals,
      files,
      commits: Array.from({ length: 12 }, () => makeCommit()),
      truncated: true,
    }).join('\n');

    expect(focus).toContain('History scan stopped at 12 commits');
    expect(focus).toContain('12 commits on this branch');
    expect(focus).toContain('Touches 12 files');
    expect(focus).toContain('Large diff: +600 / -120 lines');
    expect(focus).toContain('Review src/core.ts first');
    expect(focus).toContain('High hotspot: src/risk.ts');
    expect(focus).toContain('5 authors contributed');
  });

  it('handles empty and small changes', () => {
    const empty = buildReview([]);
    expect(empty.totals.commits).toBe(0);
    expect(empty.files).toEqual([]);
    expect(empty.authors).toEqual([]);
    expect(empty.focus).toEqual([]);

    const small = buildReview([
      makeCommit({
        files: [{ path: 'README.md', insertions: 2, deletions: 0, binary: false }],
        insertions: 2,
        deletions: 0,
      }),
    ]);
    expect(small.focus).toEqual(['Small change: 1 commit across 1 file. Quick review.']);
  });
});

describe('runReview', () => {
  it('prints JSON for changes since main by default', async () => {
    const repo = initRepo();
    commitFile(repo, 'base.txt', 'base\n', 'chore: base', '2026-06-14T10:00:00Z');
    git(repo, ['checkout', '-b', 'feature']);
    commitFile(
      repo,
      'src/a.ts',
      'export const a = 1;\nexport const b = 2;\n',
      'feat: add review command',
      '2026-06-15T10:00:00Z',
    );
    commitFile(
      repo,
      'src/a.ts',
      'export const a = 1;\nexport const b = 2;\nexport const c = 3;\n',
      'fix: tune review output',
      '2026-06-15T11:00:00Z',
    );
    process.chdir(repo);

    const { output } = await withStdout(() => runReview({ json: true }));
    const data = JSON.parse(output) as {
      command: string;
      base: string;
      range: { from: string; to: string };
      repo: { branch: string; scannedCommits: number; truncated: boolean };
      totals: { commits: number; filesChanged: number; authors: number };
      files: Array<{ path: string; churn: number; score?: number; lastTouched: string }>;
      authors: Array<{ name: string; commits: number }>;
      commits: Array<{ subject: string }>;
      focus: string[];
    };

    expect(data.command).toBe('review');
    expect(data.base).toBe('main');
    expect(data.range).toEqual({ from: 'main', to: 'HEAD' });
    expect(data.repo.branch).toBe('feature');
    expect(data.repo.scannedCommits).toBe(2);
    expect(data.repo.truncated).toBe(false);
    expect(data.totals).toMatchObject({ commits: 2, filesChanged: 1, authors: 1 });
    expect(data.files[0]).toMatchObject({ path: 'src/a.ts', churn: 3 });
    expect(typeof data.files[0].score).toBe('number');
    expect(typeof data.files[0].lastTouched).toBe('string');
    expect(data.authors[0]).toMatchObject({ name: 'Alteric Turner', commits: 2 });
    expect(data.commits.map((commit) => commit.subject)).toEqual([
      'fix: tune review output',
      'feat: add review command',
    ]);
    expect(data.focus.length).toBeGreaterThan(0);
  });

  it('falls back to master when main does not exist', async () => {
    const repo = initRepo('master');
    commitFile(repo, 'a.txt', 'one\n', 'feat: base', '2026-06-14T10:00:00Z');
    git(repo, ['checkout', '-b', 'feature']);
    commitFile(repo, 'a.txt', 'one\ntwo\n', 'feat: second', '2026-06-15T10:00:00Z');
    process.chdir(repo);

    const { output } = await withStdout(() => runReview({ json: true }));
    const data = JSON.parse(output) as { base: string; totals: { commits: number } };
    expect(data.base).toBe('master');
    expect(data.totals.commits).toBe(1);
  });

  it('handles a branch with zero commits ahead', async () => {
    const repo = initRepo();
    commitFile(repo, 'a.txt', 'one\n', 'feat: base', '2026-06-14T10:00:00Z');
    git(repo, ['checkout', '-b', 'feature']);
    process.chdir(repo);

    const jsonResult = await withStdout(() => runReview({ base: 'main', json: true }));
    const data = JSON.parse(jsonResult.output) as {
      totals: { commits: number };
      files: unknown[];
      commits: unknown[];
      focus: unknown[];
    };
    expect(data.totals.commits).toBe(0);
    expect(data.files).toEqual([]);
    expect(data.commits).toEqual([]);
    expect(data.focus).toEqual([]);

    const textResult = await withStdout(() => runReview({ base: 'main' }));
    expect(textResult.output).toContain('REVIEW');
    expect(textResult.output).toContain('No commits to review since main.');
  });

  it('handles an empty repository cleanly by default', async () => {
    const repo = initRepo();
    process.chdir(repo);

    const { output } = await withStdout(() => runReview({ json: true }));
    const data = JSON.parse(output) as {
      base: string;
      totals: { commits: number };
      files: unknown[];
      commits: unknown[];
      focus: unknown[];
    };
    expect(data.base).toBe('main');
    expect(data.totals.commits).toBe(0);
    expect(data.files).toEqual([]);
    expect(data.commits).toEqual([]);
    expect(data.focus).toEqual([]);
  });

  it('rejects a missing explicit base ref', async () => {
    const repo = initRepo();
    commitFile(repo, 'a.txt', 'one\n', 'feat: base', '2026-06-14T10:00:00Z');
    process.chdir(repo);

    await expect(runReview({ base: 'does-not-exist', json: true })).rejects.toThrow(
      /Base ref "does-not-exist" was not found/,
    );
  });

  it('honors the commit cap and reports truncation', async () => {
    const repo = initRepo();
    commitFile(repo, 'a.txt', 'base\n', 'chore: base', '2026-06-14T10:00:00Z');
    git(repo, ['checkout', '-b', 'feature']);
    commitFile(repo, 'a.txt', 'one\n', 'feat: one', '2026-06-15T10:00:00Z');
    commitFile(repo, 'a.txt', 'two\n', 'feat: two', '2026-06-15T11:00:00Z');
    commitFile(repo, 'a.txt', 'three\n', 'feat: three', '2026-06-15T12:00:00Z');
    process.chdir(repo);

    const { output } = await withStdout(() =>
      runReview({ base: 'main', json: true, maxCommits: 1 }),
    );
    const data = JSON.parse(output) as {
      repo: { scannedCommits: number; truncated: boolean; maxCommits: number };
      commits: unknown[];
      focus: string[];
    };
    expect(data.repo.scannedCommits).toBe(1);
    expect(data.repo.truncated).toBe(true);
    expect(data.repo.maxCommits).toBe(1);
    expect(data.commits).toHaveLength(1);
    expect(data.focus.join('\n')).toContain('History scan stopped at 1 commit');
  });

  it('renders a readable text report', async () => {
    const repo = initRepo();
    commitFile(repo, 'base.txt', 'base\n', 'chore: base', '2026-06-14T10:00:00Z');
    git(repo, ['checkout', '-b', 'feature']);
    commitFile(repo, 'src/a.ts', 'export const a = 1;\n', 'feat: add a', '2026-06-15T10:00:00Z');
    process.chdir(repo);

    const { output } = await withStdout(() => runReview({ base: 'main' }));
    const plain = output.replace(/\u001b\[[0-9;]*m/g, '');
    expect(plain).toContain('REVIEW · main..HEAD');
    expect(plain).toContain('SUMMARY');
    expect(plain).toContain('REVIEW FOCUS');
    expect(plain).toContain('CHANGED FILES');
    expect(plain).toContain('src/a.ts');
    expect(plain).toContain('AUTHORS');
    expect(plain).toContain('COMMITS');
    expect(plain).toContain('Local only · no AI · git-pulse');
  });
});
