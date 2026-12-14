import type { Commit, CommitFileChange } from './types.js';

const RECORD_SEPARATOR = '\u001e';
const FIELD_SEPARATOR = '\u001f';

/**
 * `git log` pretty format used by every read. The record starts with RS so a
 * parser can recover even if a commit body contains newlines. Fields are
 * separated by US, which does not occur in author names or subjects.
 */
export const LOG_PRETTY_FORMAT =
  '%x1e%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%s%x1f%b%x1f';

/** Path of a numstat entry, including rename forms. */
export function normalizeNumstatPath(rawPath: string): string {
  let path = rawPath.trim();

  // git quotes unusual paths as "src/with space.ts".
  if (path.startsWith('"') && path.endsWith('"')) {
    path = path.slice(1, -1).replace(/\\(.)/g, '$1');
  }

  if (!path.includes('=>')) return path;

  // dir/{old name.ts => new name.ts}
  if (path.includes('{') && path.includes('}')) {
    path = path.replace(/\{([^{}]*) => ([^{}]*)\}/g, (_match, _oldName, newName) =>
      String(newName),
    );
    return path.replace(/\/{2,}/g, '/');
  }

  // old name.ts => new name.ts
  const parts = path.split('=>');
  return (parts[parts.length - 1] ?? path).trim();
}

function parseNumstatLine(line: string): CommitFileChange | null {
  const match = /^(-|\d+)\t(-|\d+)\t(.+)$/.exec(line.replace(/\r$/, ''));
  if (!match) return null;

  const [, rawInsertions, rawDeletions, rawPath] = match;
  const binary = rawInsertions === '-' || rawDeletions === '-';
  const path = normalizeNumstatPath(rawPath);
  if (!path) return null;

  return {
    path,
    insertions: binary ? 0 : Number(rawInsertions),
    deletions: binary ? 0 : Number(rawDeletions),
    binary,
  };
}

/**
 * Parse output of:
 * git log --pretty=format:LOG_PRETTY_FORMAT --numstat
 *
 * Pure: no git calls, so it is easy to unit test.
 */
export function parseLog(raw: string): Commit[] {
  if (!raw || !raw.trim()) return [];

  const commits: Commit[] = [];

  for (const record of raw.split(RECORD_SEPARATOR)) {
    if (!record.trim()) continue;

    const fields = record.split(FIELD_SEPARATOR);
    if (fields.length < 8) continue;

    const [hash, shortHash, author, email, isoDate, subject, body] = fields;
    const date = new Date(isoDate);
    if (!hash || Number.isNaN(date.getTime())) continue;

    const files: CommitFileChange[] = [];
    let insertions = 0;
    let deletions = 0;

    // fields[7] holds the trailing separator plus the numstat block.
    const numstatBlock = fields.slice(7).join(FIELD_SEPARATOR);
    for (const line of numstatBlock.split('\n')) {
      const change = parseNumstatLine(line);
      if (!change) continue;
      files.push(change);
      insertions += change.insertions;
      deletions += change.deletions;
    }

    commits.push({
      hash,
      shortHash: shortHash || hash.slice(0, 7),
      author,
      email,
      date,
      subject,
      body: body.trim(),
      files,
      insertions,
      deletions,
    });
  }

  return commits;
}

/** True when the subject looks like a merge commit. */
export function isMergeCommit(commit: Pick<Commit, 'subject'>): boolean {
  return /^Merge (branch|pull request|remote-tracking branch|tag)\b/i.test(commit.subject);
}
