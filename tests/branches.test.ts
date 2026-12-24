import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LocalBranch } from '../src/git/types.js';
import { readLocalBranches } from '../src/git/repository.js';
import { analyzeBranches } from '../src/metrics/branches.js';
import { runBranches } from '../src/cli/branches.js';
import { runReview } from '../src/cli/review.js';

function makeBranch(overrides: Partial<LocalBranch>): LocalBranch {
  return {
    name: 'main',
    current: false,
    shortHash: 'abc1234',
    lastCommitDate: new Date('2026-12-18T00:00:00Z'),
    lastAuthor: 'Ada',
    lastSubject: 'feat: work',
    upstream: null,
    ahead: 0,
    behind: 0,
    mergedIntoBase: false,
    ...overrides,
  };
}

describe('branch analysis', () => {
  it('categorizes current, active, merged, and stale branches accurately', () => {
    const now = new Date('2026-12-19T00:00:00Z');
    const report = analyzeBranches(
      [
        makeBranch({ name: 'main', current: true, lastCommitDate: new Date('2026-12-18T00:00:00Z') }),
        makeBranch({ name: 'feat/live', lastCommitDate: new Date('2026-12-10T00:00:00Z'), ahead: 2 }),
        makeBranch({ name: 'feat/done', lastCommitDate: new Date('2026-11-01T00:00:00Z'), mergedIntoBase: true }),
        makeBranch({ name: 'feat/old', lastCommitDate: new Date('2026-10-01T00:00:00Z'), ahead: 3 }),
      ],
      { base: 'main', staleDays: 30, now },
    );

    expect(report.totals).toEqual({ total: 4, active: 2, stale: 1, merged: 1 });
    expect(report.branches.map((b) => [b.name, b.status])).toEqual([
      ['main', 'current'],
      ['feat/live', 'active'],
      ['feat/done', 'merged'],
      ['feat/old', 'stale'],
    ]);
  });

  it('reads real local branches, merged status, and ahead/behind counts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'git-pulse-branches-'));
    try {
      execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
      execFileSync('git', ['config', 'user.name', 'Ada'], { cwd: dir });
      execFileSync('git', ['config', 'user.email', 'ada@example.com'], { cwd: dir });
      writeFileSync(join(dir, 'a.txt'), 'one\n', 'utf8');
      execFileSync('git', ['add', '.'], { cwd: dir });
      execFileSync('git', ['commit', '-m', 'feat: base'], { cwd: dir });

      // Create an already-merged branch
      execFileSync('git', ['branch', 'merged-branch'], { cwd: dir });

      // Create a feature branch with 2 commits ahead
      execFileSync('git', ['checkout', '-b', 'feature/ahead'], { cwd: dir });
      writeFileSync(join(dir, 'b.txt'), 'two\n', 'utf8');
      execFileSync('git', ['add', '.'], { cwd: dir });
      execFileSync('git', ['commit', '-m', 'feat: one'], { cwd: dir });
      writeFileSync(join(dir, 'c.txt'), 'three\n', 'utf8');
      execFileSync('git', ['add', '.'], { cwd: dir });
      execFileSync('git', ['commit', '-m', 'feat: two'], { cwd: dir });

      const { base, branches } = await readLocalBranches(dir);
      expect(base).toBe('main');
      expect(branches).toHaveLength(3);

      const feature = branches.find((b) => b.name === 'feature/ahead');
      const merged = branches.find((b) => b.name === 'merged-branch');
      expect(feature?.current).toBe(true);
      expect(feature?.ahead).toBe(2);
      expect(feature?.behind).toBe(0);
      expect(merged?.mergedIntoBase).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uses defaultBranch from .git-pulse.json in runBranches and runReview when --base is omitted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'git-pulse-default-branch-'));
    try {
      execFileSync('git', ['init', '-b', 'develop'], { cwd: dir });
      execFileSync('git', ['config', 'user.name', 'Ada'], { cwd: dir });
      execFileSync('git', ['config', 'user.email', 'ada@example.com'], { cwd: dir });
      writeFileSync(join(dir, '.git-pulse.json'), JSON.stringify({ defaultBranch: 'develop' }), 'utf8');
      writeFileSync(join(dir, 'a.txt'), 'one\n', 'utf8');
      execFileSync('git', ['add', '.'], { cwd: dir });
      execFileSync('git', ['commit', '-m', 'feat: base on develop'], { cwd: dir });

      execFileSync('git', ['checkout', '-b', 'feature/work'], { cwd: dir });
      writeFileSync(join(dir, 'b.txt'), 'two\n', 'utf8');
      execFileSync('git', ['add', '.'], { cwd: dir });
      execFileSync('git', ['commit', '-m', 'feat: work'], { cwd: dir });

      const capture = async (fn: () => Promise<void>): Promise<string> => {
        let out = '';
        const orig = process.stdout.write;
        process.stdout.write = ((chunk: string | Uint8Array) => {
          out += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString();
          return true;
        }) as typeof process.stdout.write;
        try {
          await fn();
        } finally {
          process.stdout.write = orig;
        }
        return out;
      };

      const branchesJson = JSON.parse(await capture(() => runBranches({ cwd: dir, json: true }))) as {
        base: string;
      };
      expect(branchesJson.base).toBe('develop');

      const reviewJson = JSON.parse(await capture(() => runReview({ cwd: dir, json: true }))) as {
        base: string;
        totals: { commits: number };
      };
      expect(reviewJson.base).toBe('develop');
      expect(reviewJson.totals.commits).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
