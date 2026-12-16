import { execFile, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HEATMAP_MAX_COMMITS, DEFAULT_MAX_COMMITS } from '../src/git/limits.js';
import { readCommitDates, readRepository } from '../src/git/repository.js';

const COMMIT_COUNT = 4000;
const FILE_COUNT = 60;

let repoDir = '';

function runGit(args: readonly string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      [...args],
      { cwd, windowsHide: true, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`git ${args.join(' ')} failed: ${stderr || error.message}`));
          return;
        }
        resolve(stdout);
      },
    );
  });
}

function fastImport(cwd: string, stream: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['fast-import', '--quiet'], {
      cwd,
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`git fast-import exited with ${code}: ${stderr}`));
    });
    child.stdin.end(stream, 'utf8');
  });
}

function buildFastImportStream(commitCount: number, fileCount: number): string {
  const parts: string[] = [];
  const baseTimestamp = 1_767_225_600; // 2026-01-01T00:00:00Z

  for (let index = 0; index < commitCount; index += 1) {
    const file = `src/mod-${String(index % fileCount).padStart(2, '0')}.ts`;
    const blob = `export const revision${index} = ${index};\n`;
    const message = `feat: update ${file} (${index})\n`;
    const timestamp = baseTimestamp + index * 3600;
    const mark = index + 1;

    parts.push(
      'blob\n',
      `mark :${mark}\n`,
      `data ${Buffer.byteLength(blob, 'utf8')}\n`,
      blob,
      'commit refs/heads/main\n',
      `author Test Author <test@example.com> ${timestamp} +0000\n`,
      `committer Test Author <test@example.com> ${timestamp} +0000\n`,
      `data ${Buffer.byteLength(message, 'utf8')}\n`,
      message,
      `M 100644 :${mark} ${file}\n`,
      '\n',
    );
  }

  return parts.join('');
}

async function medianDuration(run: () => Promise<void>, runs = 5): Promise<number> {
  const samples: number[] = [];
  for (let index = 0; index < runs; index += 1) {
    const start = performance.now();
    await run();
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

describe('large repository performance', () => {
  beforeAll(async () => {
    repoDir = await mkdtemp(join(tmpdir(), 'git-pulse-perf-'));
    await runGit(['init', '--quiet'], repoDir);
    await fastImport(repoDir, buildFastImportStream(COMMIT_COUNT, FILE_COUNT));
    await runGit(['symbolic-ref', 'HEAD', 'refs/heads/main'], repoDir);
  }, 60_000);

  afterAll(async () => {
    if (repoDir) await rm(repoDir, { recursive: true, force: true });
  });

  it('caps dashboard and heatmap reads on a large repository', async () => {
    const snapshot = await readRepository({
      cwd: repoDir,
      maxCommits: DEFAULT_MAX_COMMITS.dashboard,
    });

    expect(snapshot.head).not.toBeNull();
    expect(snapshot.commits).toHaveLength(DEFAULT_MAX_COMMITS.dashboard);
    expect(snapshot.scannedCommits).toBe(DEFAULT_MAX_COMMITS.dashboard);
    expect(snapshot.truncated).toBe(true);
    expect(snapshot.scannedCommits).toBeLessThan(COMMIT_COUNT);

    const dates = await readCommitDates({
      cwd: repoDir,
      maxCommits: HEATMAP_MAX_COMMITS,
    });

    expect(dates).toHaveLength(HEATMAP_MAX_COMMITS);
    expect(dates.length).toBeLessThan(COMMIT_COUNT);
  });

  it('keeps warm reads fast on a large repository', async () => {
    // Warm up git and the filesystem cache before measuring. The budget is
    // deliberately loose enough for shared CI runners (especially Windows and
    // macOS) but still catches a regression that scans the full history.
    await readRepository({ cwd: repoDir, maxCommits: DEFAULT_MAX_COMMITS.dashboard });
    await readCommitDates({ cwd: repoDir, maxCommits: HEATMAP_MAX_COMMITS });

    const dashboardMedian = await medianDuration(async () => {
      await readRepository({ cwd: repoDir, maxCommits: DEFAULT_MAX_COMMITS.dashboard });
    });
    const heatmapMedian = await medianDuration(async () => {
      await readCommitDates({ cwd: repoDir, maxCommits: HEATMAP_MAX_COMMITS });
    });

    const budgetMs = process.env.CI ? 1500 : 750;
    expect(dashboardMedian, `dashboard median ${dashboardMedian.toFixed(1)}ms`).toBeLessThan(
      budgetMs,
    );
    expect(heatmapMedian, `heatmap median ${heatmapMedian.toFixed(1)}ms`).toBeLessThan(budgetMs);
  }, 30_000);
});
