import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

interface ReviewInput {
  repo?: { name?: string; branch?: string };
  base?: string;
  range?: { from?: string; to?: string };
  totals?: { commits?: number; insertions?: number; deletions?: number; filesChanged?: number; authors?: number };
  files?: Array<{ path?: string; commits?: number; churn?: number; score?: number; lastTouched?: string }>;
  authors?: Array<{ name?: string; email?: string; commits?: number; insertions?: number; deletions?: number }>;
  commits?: Array<{ shortHash?: string; subject?: string; author?: string }>;
  focus?: string[];
}

async function loadCommentBuilder(): Promise<(review: unknown) => string> {
  const url = pathToFileURL(resolve('scripts/pr-summary.mjs')).href;
  const mod = (await import(/* @vite-ignore */ url)) as {
    buildReviewComment: (review: unknown) => string;
  };
  return mod.buildReviewComment;
}

describe('GitHub Action and PR summary workflow', () => {
  it('declares the composite action and its inputs', () => {
    expect(existsSync(resolve('action.yml'))).toBe(true);
    const action = readFileSync(resolve('action.yml'), 'utf8');
    expect(action).toContain('using: composite');
    expect(action).toContain('base:');
    expect(action).toContain('comment:');
    expect(action).toContain('github-token:');
    expect(action).toContain('default: ${{ github.token }}');
    expect(action).toContain('npm ci --prefix "$GITHUB_ACTION_PATH"');
    expect(action).toContain('npm run build --prefix "$GITHUB_ACTION_PATH"');
    expect(action).toContain('review --base "$INPUT_BASE" --json');
    expect(action).toContain('scripts/pr-summary.mjs');
    expect(action).toContain('GITHUB_TOKEN: ${{ inputs.github-token }}');
  });

  it('runs the PR summary workflow with pull request write access', () => {
    expect(existsSync(resolve('.github/workflows/pr-summary.yml'))).toBe(true);
    const workflow = readFileSync(resolve('.github/workflows/pr-summary.yml'), 'utf8');
    expect(workflow).toContain('pull_request:');
    expect(workflow).toContain('[opened, synchronize, reopened]');
    expect(workflow).toContain('fetch-depth: 0');
    expect(workflow).toContain('pull-requests: write');
    expect(workflow).toContain('uses: ./');
    expect(workflow).toContain('github.event.pull_request.base.sha');
  });

  it('builds a deterministic, update-safe PR comment', async () => {
    const buildReviewComment = await loadCommentBuilder();
    const review: ReviewInput = {
      repo: { name: 'demo-repo', branch: 'feature/review' },
      base: 'main',
      totals: { commits: 2, insertions: 42, deletions: 5, filesChanged: 2, authors: 2 },
      focus: ['Check auth changes first.'],
      files: [
        { path: 'src/auth.ts', commits: 2, churn: 44, score: 88 },
        { path: 'tests/auth.test.ts', commits: 1, churn: 3, score: 12 },
      ],
      authors: [
        { name: 'Sam Doe', email: 'sam@example.com', commits: 1, insertions: 30, deletions: 1 },
        { name: 'Mia Chen', email: 'mia@example.com', commits: 1, insertions: 12, deletions: 4 },
      ],
      commits: [
        { shortHash: 'abc1234', subject: 'feat: add review command', author: 'Sam Doe' },
        { shortHash: 'def5678', subject: 'test: cover review JSON', author: 'Mia Chen' },
      ],
    };

    const first = buildReviewComment(review);
    const second = buildReviewComment(review);

    expect(first).toBe(second);
    expect(first).toContain('<!-- git-pulse-review -->');
    expect(first).toContain('demo-repo');
    expect(first).toContain('feature/review');
    expect(first).toContain('main');
    expect(first).toContain('2 commits · 2 files · +42 / -5 · 2 authors');
    expect(first).toContain('Check auth changes first.');
    expect(first).toContain('src/auth.ts');
    expect(first).toContain('88');
    expect(first).toContain('Sam Doe');
    expect(first).toContain('`abc1234`');
    expect(first).toContain('feat: add review command');
  });

  it('handles empty and missing review fields safely', async () => {
    const buildReviewComment = await loadCommentBuilder();

    const empty = buildReviewComment({});
    expect(empty).toContain('<!-- git-pulse-review -->');
    expect(empty).toContain('No new commits in this range.');
    expect(empty).toContain('0 commits');

    const odd = buildReviewComment({
      repo: { name: 'repo' },
      commits: [{ shortHash: 'abc1234', subject: 'fix: escape <script> | `tick`', author: 'A & B' }],
    });
    expect(odd).not.toContain('<script>');
    expect(odd).toContain('&lt;script&gt;');
    expect(odd).toContain('A &amp; B');
  });
});
