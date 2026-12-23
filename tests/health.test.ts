import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Commit } from '../src/git/types.js';
import {
  buildHealthReport,
  computeBusFactor,
  findKnowledgeSilos,
  scoreToGrade,
} from '../src/metrics/health.js';
import { collectFileChurn, rankHotspots } from '../src/metrics/hotspots.js';
import { runHealth } from '../src/cli/health.js';
import { renderHealthReport } from '../src/ui/health.js';

function makeCommit(overrides: Partial<Commit> = {}): Commit {
  return {
    hash: 'abcdef1234567890',
    shortHash: 'abcdef1',
    author: 'Ada Lovelace',
    email: 'ada@example.com',
    date: new Date('2026-12-18T12:00:00Z'),
    subject: 'feat: add health scoring',
    body: '',
    files: [{ path: 'src/core.ts', insertions: 20, deletions: 5, binary: false }],
    insertions: 20,
    deletions: 5,
    ...overrides,
  };
}

describe('health metrics', () => {
  it('maps scores to letter grades', () => {
    expect(scoreToGrade(92)).toBe('A');
    expect(scoreToGrade(75)).toBe('B');
    expect(scoreToGrade(60)).toBe('C');
    expect(scoreToGrade(45)).toBe('D');
    expect(scoreToGrade(20)).toBe('F');
  });

  it('computes bus factor accurately for solo and multi-author histories', () => {
    expect(computeBusFactor([])).toBe(0);
    expect(computeBusFactor([makeCommit()])).toBe(1);

    const balanced = [
      makeCommit({ hash: '1', author: 'A', email: 'a@x.com' }),
      makeCommit({ hash: '2', author: 'B', email: 'b@x.com' }),
      makeCommit({ hash: '3', author: 'C', email: 'c@x.com' }),
      makeCommit({ hash: '4', author: 'D', email: 'd@x.com' }),
    ];
    expect(computeBusFactor(balanced)).toBe(2);

    const dominated = [
      makeCommit({ hash: '1', author: 'A', email: 'a@x.com' }),
      makeCommit({ hash: '2', author: 'A', email: 'a@x.com' }),
      makeCommit({ hash: '3', author: 'A', email: 'a@x.com' }),
      makeCommit({ hash: '4', author: 'B', email: 'b@x.com' }),
    ];
    expect(computeBusFactor(dominated)).toBe(1);
  });

  it('detects knowledge silos on high-churn single-owner files', () => {
    const now = new Date('2026-12-19T00:00:00Z');
    const commits = [
      makeCommit({ hash: '1', author: 'Solo', email: 'solo@x.com', date: now }),
      makeCommit({ hash: '2', author: 'Solo', email: 'solo@x.com', date: now }),
      makeCommit({ hash: '3', author: 'Solo', email: 'solo@x.com', date: now }),
      makeCommit({ hash: '4', author: 'Solo', email: 'solo@x.com', date: now }),
      makeCommit({
        hash: '5',
        author: 'Other',
        email: 'other@x.com',
        date: now,
        files: [{ path: 'src/other.ts', insertions: 5, deletions: 0, binary: false }],
      }),
    ];
    const hotspots = rankHotspots(collectFileChurn(commits), { top: 10, now });
    const silos = findKnowledgeSilos(commits, hotspots);
    expect(silos).toHaveLength(1);
    expect(silos[0].path).toBe('src/core.ts');
    expect(silos[0].owner).toBe('Solo');
    expect(silos[0].ownershipShare).toBe(100);
  });

  it('handles empty repositories cleanly', () => {
    const report = buildHealthReport({ commits: [], hotspots: [] });
    expect(report.score).toBe(0);
    expect(report.grade).toBe('F');
    expect(report.busFactor).toBe(0);
    expect(report.dimensions).toHaveLength(5);
    expect(report.recommendations.length).toBeGreaterThan(0);
  });

  it('penalizes dirty working trees and stale branches', () => {
    const now = new Date('2026-12-19T00:00:00Z');
    const commits = [
      makeCommit({ hash: '1', author: 'A', email: 'a@x.com', date: now }),
      makeCommit({ hash: '2', author: 'B', email: 'b@x.com', date: now }),
      makeCommit({ hash: '3', author: 'C', email: 'c@x.com', date: now }),
    ];
    const clean = buildHealthReport({
      commits,
      hotspots: [],
      workingTree: { clean: true, staged: 0, unstaged: 0, untracked: 0 },
      branches: [],
      now,
    });
    const messy = buildHealthReport({
      commits,
      hotspots: [],
      workingTree: { clean: false, staged: 4, unstaged: 5, untracked: 3 },
      branches: [
        {
          name: 'old-feat',
          current: false,
          shortHash: '1234567',
          lastCommitDate: new Date('2026-01-01T00:00:00Z'),
          lastAuthor: 'A',
          lastSubject: 'old work',
          upstream: null,
          ahead: 1,
          behind: 10,
          mergedIntoBase: true,
        },
      ],
      now,
    });

    expect(clean.score).toBeGreaterThan(messy.score);
  });

  it('populates weightedPoints and factors on every dimension for empty, solo, and messy repos', () => {
    const empty = buildHealthReport({ commits: [], hotspots: [] });
    for (const dim of empty.dimensions) {
      expect(dim.weightedPoints).toBe(Math.round(dim.score * dim.weight) / 100);
      expect(dim.factors.length).toBeGreaterThan(0);
    }

    const now = new Date('2026-12-19T00:00:00Z');
    const solo = buildHealthReport({ commits: [makeCommit({ date: now })], hotspots: [], now });
    const soloBus = solo.dimensions.find((d) => d.key === 'busFactor')!;
    expect(soloBus.weightedPoints).toBe(15.5);
    expect(soloBus.factors.join(' ')).toMatch(/solo/i);

    const messy = buildHealthReport({
      commits: [
        makeCommit({ hash: '1', author: 'A', email: 'a@x.com', date: now }),
        makeCommit({ hash: '2', author: 'B', email: 'b@x.com', date: now }),
      ],
      hotspots: [],
      workingTree: { clean: false, staged: 2, unstaged: 2, untracked: 0 },
      branches: [
        {
          name: 'old-feat',
          current: false,
          shortHash: '1234567',
          lastCommitDate: new Date('2026-01-01T00:00:00Z'),
          lastAuthor: 'A',
          lastSubject: 'old',
          upstream: null,
          ahead: 0,
          behind: 5,
          mergedIntoBase: true,
        },
      ],
      now,
    });
    const repoDim = messy.dimensions.find((d) => d.key === 'repoHygiene')!;
    expect(repoDim.factors.join(' ')).toMatch(/uncommitted/i);
    expect(repoDim.factors.join(' ')).toMatch(/stale/i);
    expect(repoDim.factors.join(' ')).toMatch(/merged/i);
  });

  it('renders weighted points at narrow width and full breakdown with --explain', () => {
    const now = new Date('2026-12-19T00:00:00Z');
    const report = buildHealthReport({ commits: [makeCommit({ date: now })], hotspots: [], now });
    const repo = {
      root: '/tmp/demo',
      branch: 'main',
      head: 'abc1234',
      detached: false,
      commits: [makeCommit({ date: now })],
      scannedCommits: 1,
      maxCommits: 200,
      truncated: false,
    };

    const compact = renderHealthReport({ repo, report, width: 64 });
    expect(compact).toContain('15.5/25');
    expect(compact).toContain('--explain');
    expect(compact).not.toContain('SCORE BREAKDOWN');

    const explained = renderHealthReport({ repo, report, width: 100, explain: true });
    expect(explained).toContain('SCORE BREAKDOWN');
    expect(explained).toContain('HOW IT WORKS & LIMITS');
    expect(explained).toContain('A >= 85');
    expect(explained).toContain('email');

    const emptyExplained = renderHealthReport({
      repo: { ...repo, commits: [], scannedCommits: 0 },
      report: buildHealthReport({ commits: [], hotspots: [] }),
      explain: true,
    });
    expect(emptyExplained).toContain('SCORE BREAKDOWN');
    expect(emptyExplained).not.toContain('NaN');
  });
});

describe('runHealth integration', () => {
  it('outputs valid JSON for a real git repository using --cwd (even with --explain)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'git-pulse-health-'));
    try {
      execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
      execFileSync('git', ['config', 'user.name', 'Ada Lovelace'], { cwd: dir });
      execFileSync('git', ['config', 'user.email', 'ada@example.com'], { cwd: dir });
      writeFileSync(join(dir, 'index.ts'), 'export const x = 1;\n', 'utf8');
      execFileSync('git', ['add', '.'], { cwd: dir });
      execFileSync('git', ['commit', '-m', 'feat: initial commit'], { cwd: dir });

      let out = '';
      const origWrite = process.stdout.write;
      process.stdout.write = ((chunk: string | Uint8Array) => {
        out += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString();
        return true;
      }) as typeof process.stdout.write;

      try {
        await runHealth({ cwd: dir, json: true, explain: true });
      } finally {
        process.stdout.write = origWrite;
      }

      const parsed = JSON.parse(out) as {
        command: string;
        score: number;
        grade: string;
        busFactor: number;
        dimensions: Array<{ weightedPoints: number; factors: string[] }>;
      };
      expect(parsed.command).toBe('health');
      expect(parsed.score).toBeGreaterThan(0);
      expect(['A', 'B', 'C', 'D', 'F']).toContain(parsed.grade);
      expect(parsed.busFactor).toBe(1);
      expect(parsed.dimensions).toHaveLength(5);
      for (const dim of parsed.dimensions) {
        expect(typeof dim.weightedPoints).toBe('number');
        expect(Array.isArray(dim.factors)).toBe(true);
        expect(dim.factors.length).toBeGreaterThan(0);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
