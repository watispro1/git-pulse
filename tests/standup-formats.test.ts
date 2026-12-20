import { describe, expect, it } from 'vitest';
import type { Commit } from '../src/git/types.js';
import { classifySubject } from '../src/metrics/changelog.js';
import { formatStandupText, isStandupFormat } from '../src/metrics/standup.js';
import { commitTypeBreakdown } from '../src/metrics/stats.js';

describe('standup formats and commit mix', () => {
  it('validates standup format names', () => {
    expect(isStandupFormat('terminal')).toBe(true);
    expect(isStandupFormat('markdown')).toBe(true);
    expect(isStandupFormat('slack')).toBe(true);
    expect(isStandupFormat('html')).toBe(false);
  });

  it('formats standup output cleanly for markdown and slack', () => {
    const base = {
      repoName: 'git-pulse',
      branch: 'main',
      rangeLabel: 'last 7 days',
      bullets: ['Shipped 3 commits across 2 files (+40 / -5).', 'Added: Health command.'],
      totals: {
        commits: 3,
        insertions: 40,
        deletions: 5,
        filesChanged: 2,
        authors: 1,
        activeDays: 2,
      },
      authorFilter: 'Ada',
    };

    const md = formatStandupText({ ...base, format: 'markdown' });
    expect(md).toContain('## Standup · last 7 days');
    expect(md).toContain('- Shipped 3 commits');
    expect(md).toContain('Ada');

    const slack = formatStandupText({ ...base, format: 'slack' });
    expect(slack).toContain('*Standup · last 7 days*');
    expect(slack).toContain('• Shipped 3 commits');
    expect(slack).toContain('_3 commits · 2 files · +40 / -5_');
  });

  it('computes commit type breakdown percentages', () => {
    const commits: Commit[] = [
      {
        hash: '1',
        shortHash: '1',
        author: 'A',
        email: 'a@x.com',
        date: new Date(),
        subject: 'feat: add health command',
        body: '',
        files: [],
        insertions: 10,
        deletions: 0,
      },
      {
        hash: '2',
        shortHash: '2',
        author: 'A',
        email: 'a@x.com',
        date: new Date(),
        subject: 'feat: add coupling command',
        body: '',
        files: [],
        insertions: 10,
        deletions: 0,
      },
      {
        hash: '3',
        shortHash: '3',
        author: 'A',
        email: 'a@x.com',
        date: new Date(),
        subject: 'fix: handle detached head',
        body: '',
        files: [],
        insertions: 2,
        deletions: 1,
      },
      {
        hash: '4',
        shortHash: '4',
        author: 'A',
        email: 'a@x.com',
        date: new Date(),
        subject: 'docs: update README',
        body: '',
        files: [],
        insertions: 5,
        deletions: 0,
      },
    ];

    const mix = commitTypeBreakdown(commits, classifySubject);
    expect(mix[0]).toEqual({ category: 'Added', commits: 2, share: 50 });
    expect(mix.find((m) => m.category === 'Fixed')?.share).toBe(25);
    expect(mix.find((m) => m.category === 'Documentation')?.share).toBe(25);
  });
});
