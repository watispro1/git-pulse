import { describe, expect, it } from 'vitest';
import { isMergeCommit, normalizeNumstatPath, parseLog } from '../src/git/parse.js';

function record(
  fields: {
    hash: string;
    short: string;
    author: string;
    email: string;
    date: string;
    subject: string;
    body?: string;
  },
  numstat: string,
): string {
  const body = fields.body ?? '';
  return `\u001e${fields.hash}\u001f${fields.short}\u001f${fields.author}\u001f${fields.email}\u001f${fields.date}\u001f${fields.subject}\u001f${body}\u001f\n${numstat}\n`;
}

describe('parseLog', () => {
  it('parses commits, multiline bodies and numstat totals', () => {
    const raw =
      record(
        {
          hash: 'a'.repeat(40),
          short: 'aaaaaaa',
          author: 'Alteric Turner',
          email: 'alteric@example.com',
          date: '2026-06-14T10:00:00+02:00',
          subject: 'feat(cli): add JSON output',
          body: 'Explain the flag.\n\nSecond paragraph.',
        },
        '10\t2\tsrc/cli/index.ts\n3\t0\tsrc/ui/table.ts',
      ) +
      record(
        {
          hash: 'b'.repeat(40),
          short: 'bbbbbbb',
          author: 'Sam Doe',
          email: 'sam@example.com',
          date: '2026-06-13T08:30:00Z',
          subject: 'fix: handle empty repos',
        },
        '1\t1\tsrc/git/repository.ts',
      );

    const commits = parseLog(raw);

    expect(commits).toHaveLength(2);
    expect(commits[0].subject).toBe('feat(cli): add JSON output');
    expect(commits[0].body).toContain('Second paragraph.');
    expect(commits[0].insertions).toBe(13);
    expect(commits[0].deletions).toBe(2);
    expect(commits[0].files).toHaveLength(2);
    expect(commits[0].files[0]?.path).toBe('src/cli/index.ts');
    expect(commits[0].date.toISOString()).toBe('2026-06-14T08:00:00.000Z');
    expect(commits[1].email).toBe('sam@example.com');
  });

  it('handles binary files with - counts', () => {
    const raw = record(
      {
        hash: 'c'.repeat(40),
        short: 'ccccccc',
        author: 'Alteric Turner',
        email: 'alteric@example.com',
        date: '2026-06-14T10:00:00Z',
        subject: 'add logo',
      },
      '-\t-\tassets/logo.png',
    );

    const [commit] = parseLog(raw);
    expect(commit.files[0]).toEqual({
      path: 'assets/logo.png',
      insertions: 0,
      deletions: 0,
      binary: true,
    });
    expect(commit.insertions).toBe(0);
    expect(commit.deletions).toBe(0);
  });

  it('normalises simple and braced rename paths', () => {
    expect(normalizeNumstatPath('src/old.ts => src/new.ts')).toBe('src/new.ts');
    expect(normalizeNumstatPath('src/{old => new}/file.ts')).toBe('src/new/file.ts');
    expect(normalizeNumstatPath('"src/spaced name.ts"')).toBe('src/spaced name.ts');
    expect(normalizeNumstatPath('src/plain.ts')).toBe('src/plain.ts');
  });

  it('keeps renames and skips malformed lines', () => {
    const raw = record(
      {
        hash: 'd'.repeat(40),
        short: 'ddddddd',
        author: 'Alteric Turner',
        email: 'alteric@example.com',
        date: '2026-06-14T10:00:00Z',
        subject: 'rename a file',
      },
      '2\t2\tsrc/{core => shared}/util.ts\nnot a numstat line',
    );

    const [commit] = parseLog(raw);
    expect(commit.files).toHaveLength(1);
    expect(commit.files[0]?.path).toBe('src/shared/util.ts');
  });

  it('returns an empty array for empty or malformed input', () => {
    expect(parseLog('')).toEqual([]);
    expect(parseLog('\n')).toEqual([]);
    expect(parseLog('garbage without separators')).toEqual([]);
    expect(parseLog('\u001eonly\u001fthree\u001ffields')).toEqual([]);
  });

  it('detects merge commits', () => {
    expect(isMergeCommit({ subject: 'Merge branch feature into main' })).toBe(true);
    expect(isMergeCommit({ subject: 'Merge pull request #4 from x/y' })).toBe(true);
    expect(isMergeCommit({ subject: 'fix: merging logic' })).toBe(false);
  });
});
