import { describe, expect, it } from 'vitest';
import type { Commit } from '../src/git/types.js';
import {
  canonicalizeCommits,
  expandAuthorQueries,
} from '../src/metrics/author-identity.js';
import { filterCommitsByAuthor } from '../src/metrics/author-stats.js';
import { computeBusFactor } from '../src/metrics/health.js';
import { topAuthors } from '../src/metrics/stats.js';

function makeCommit(author: string, email: string, hash = 'abc1234'): Commit {
  return {
    hash,
    shortHash: hash.slice(0, 7),
    author,
    email,
    date: new Date('2026-12-20T12:00:00Z'),
    subject: 'feat: work',
    body: '',
    files: [{ path: 'src/core.ts', insertions: 10, deletions: 2, binary: false }],
    insertions: 10,
    deletions: 2,
  };
}

describe('canonicalizeCommits', () => {
  it('merges multi-email commits for the same developer in topAuthors and busFactor', () => {
    const commits = [
      makeCommit('Ada Lovelace', 'ada@work.com', '1111111'),
      makeCommit('Ada L.', 'ada@personal.com', '2222222'),
      makeCommit('Ada', '123+ada@users.noreply.github.com', '3333333'),
      makeCommit('Bob', 'bob@work.com', '4444444'),
    ];
    const aliases = {
      'ada@work.com': ['ada@personal.com', '123+ada@users.noreply.github.com'],
    };

    // Without aliases, Ada appears as 3 separate authors.
    expect(topAuthors(commits, 10)).toHaveLength(4);
    expect(computeBusFactor(commits)).toBe(2);

    const unified = canonicalizeCommits(commits, aliases);
    const authors = topAuthors(unified, 10);
    expect(authors).toHaveLength(2);
    expect(authors[0].commits).toBe(3);
    expect(authors[0].email).toBe('ada@work.com');
    expect(computeBusFactor(unified)).toBe(1);
  });

  it('returns commits untouched when authorAliases is empty', () => {
    const commits = [makeCommit('Ada', 'ada@work.com')];
    expect(canonicalizeCommits(commits, {})).toEqual(commits);
  });
});

describe('expandAuthorQueries & filterCommitsByAuthor', () => {
  const aliases = {
    'ada@work.com': ['ada@personal.com', 'Ada L.'],
  };

  it('expands --author me across git identity and configured aliases', () => {
    const queries = expandAuthorQueries(
      'me',
      { name: 'Ada Lovelace', email: 'ada@personal.com' },
      aliases,
    );
    expect(queries).toContain('ada@personal.com');
    expect(queries).toContain('ada@work.com');
    expect(queries).toContain('Ada L.');

    const commits = [
      makeCommit('Ada Lovelace', 'ada@work.com', '1'),
      makeCommit('Ada L.', 'ada@personal.com', '2'),
      makeCommit('Bob', 'bob@work.com', '3'),
    ];
    const matched = filterCommitsByAuthor(commits, queries);
    expect(matched).toHaveLength(2);
  });

  it('expands explicit --author query when it matches a canonical key or alias', () => {
    const queries = expandAuthorQueries('ada@work.com', null, aliases);
    expect(queries).toEqual(['ada@work.com', 'ada@personal.com', 'Ada L.']);
  });
});
