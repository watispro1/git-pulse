import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  lastTag,
  listTags,
  readCommitDates,
  readRepository,
  resolveShortHash,
} from '../src/git/repository.js';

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
  const dir = tempDir('git-pulse-repo-');
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.name', 'Alteric Turner']);
  git(dir, ['config', 'user.email', 'alteric@example.com']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('readRepository', () => {
  it('reads commits, totals, branch and line counts from real git', async () => {
    const repo = initRepo();
    writeFileSync(join(repo, 'a.txt'), 'one\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'feat: first commit'], '2026-06-14T10:00:00Z');
    git(repo, ['tag', 'v0.1.0']);

    writeFileSync(join(repo, 'a.txt'), 'one\ntwo\nthree\n');
    writeFileSync(join(repo, 'b.txt'), 'new file\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'fix: second commit\n\nWith a body.'], '2026-06-15T11:00:00Z');

    const snapshot = await readRepository({ cwd: repo });
    expect(snapshot.scannedCommits).toBe(2);
    expect(snapshot.commits).toHaveLength(2);
    expect(snapshot.truncated).toBe(false);
    expect(snapshot.branch).toBe('main');
    expect(snapshot.detached).toBe(false);
    expect(snapshot.head).toMatch(/^[0-9a-f]{7,}$/);
    expect(snapshot.commits[0].subject).toBe('fix: second commit');
    expect(snapshot.commits[0].body).toContain('With a body.');
    expect(snapshot.commits[0].files.map((file) => file.path).sort()).toEqual(['a.txt', 'b.txt']);
    expect(snapshot.commits[0].insertions).toBe(3);
    expect(snapshot.commits[0].deletions).toBe(0);

    expect(await lastTag(repo)).toBe('v0.1.0');
    expect(await listTags(repo)).toContain('v0.1.0');
    expect(await resolveShortHash('v0.1.0', repo)).toMatch(/^[0-9a-f]{7,}$/);
  });

  it('applies --since and revision ranges', async () => {
    const repo = initRepo();
    writeFileSync(join(repo, 'a.txt'), 'one\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'feat: first'], '2026-06-14T10:00:00Z');
    git(repo, ['tag', 'v0.1.0']);
    writeFileSync(join(repo, 'a.txt'), 'one\ntwo\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'feat: second'], '2026-06-15T11:00:00Z');

    const since = await readRepository({
      cwd: repo,
      since: new Date('2026-06-15T00:00:00Z'),
    });
    expect(since.commits).toHaveLength(1);
    expect(since.commits[0].subject).toBe('feat: second');

    const range = await readRepository({ cwd: repo, range: 'v0.1.0..HEAD' });
    expect(range.commits).toHaveLength(1);
    expect(range.commits[0].subject).toBe('feat: second');

    const limited = await readRepository({ cwd: repo, maxCommits: 1 });
    expect(limited.commits).toHaveLength(1);
    expect(limited.scannedCommits).toBe(1);
    expect(limited.truncated).toBe(true);
    expect(limited.maxCommits).toBe(1);
  });

  it('reads capped date-only history for the heatmap', async () => {
    const repo = initRepo();
    writeFileSync(join(repo, 'a.txt'), 'one\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'feat: first'], '2026-06-14T10:00:00Z');
    writeFileSync(join(repo, 'a.txt'), 'one\ntwo\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'feat: second'], '2026-06-15T11:00:00Z');

    const allDates = await readCommitDates({ cwd: repo });
    expect(allDates).toHaveLength(2);
    expect(allDates[0]).toBeInstanceOf(Date);

    const capped = await readCommitDates({ cwd: repo, maxCommits: 1 });
    expect(capped).toHaveLength(1);

    const since = await readCommitDates({
      cwd: repo,
      since: new Date('2026-06-15T00:00:00Z'),
    });
    expect(since).toHaveLength(1);
  });

  it('handles an empty repository', async () => {
    const repo = initRepo();
    const snapshot = await readRepository({ cwd: repo });
    expect(snapshot.head).toBeNull();
    expect(snapshot.scannedCommits).toBe(0);
    expect(snapshot.commits).toEqual([]);
    expect(snapshot.branch).toBe('main');
  });

  it('detects a detached HEAD', async () => {
    const repo = initRepo();
    writeFileSync(join(repo, 'a.txt'), 'one\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-m', 'feat: only commit'], '2026-06-14T10:00:00Z');
    git(repo, ['checkout', '--detach', 'HEAD']);

    const snapshot = await readRepository({ cwd: repo });
    expect(snapshot.detached).toBe(true);
    expect(snapshot.branch).toBeNull();
    expect(snapshot.commits).toHaveLength(1);
  });

  it('rejects a directory that is not a git repository', async () => {
    const dir = tempDir('git-pulse-not-repo-');
    await expect(readRepository({ cwd: dir })).rejects.toThrow(/Not a git repository/);
  });
});
