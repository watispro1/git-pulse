import type { Commit } from '../git/types.js';

function normalizePath(path: string): string {
  return path.trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

function globToRegExp(pattern: string): RegExp {
  // Handle `**/` (zero or more directories), `**` (anything), `*` (single segment), `?` (single char).
  let regex = '';
  let i = 0;
  while (i < pattern.length) {
    if (pattern[i] === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') {
        regex += '(?:.*/)?';
        i += 3;
      } else {
        regex += '.*';
        i += 2;
      }
    } else if (pattern[i] === '*') {
      regex += '[^/]*';
      i += 1;
    } else if (pattern[i] === '?') {
      regex += '[^/]';
      i += 1;
    } else {
      regex += escapeRegExp(pattern[i]);
      i += 1;
    }
  }
  return new RegExp(`^${regex}$`);
}

/**
 * Match a repo-relative file path against a user-configured ignore pattern.
 * Supports directory prefixes (`dist/`), exact paths (`package-lock.json`),
 * basename globs (`*.snap`), and path globs (`src/**\/*.gen.ts`).
 */
export function matchesIgnorePattern(filePath: string, rawPattern: string): boolean {
  const path = normalizePath(filePath);
  const pattern = normalizePath(rawPattern);
  if (!path || !pattern) return false;

  if (pattern.endsWith('/')) {
    return path.startsWith(pattern);
  }

  if (!pattern.includes('/') && (pattern.includes('*') || pattern.includes('?'))) {
    const basename = path.slice(path.lastIndexOf('/') + 1);
    return globToRegExp(pattern).test(basename);
  }

  if (pattern.includes('*') || pattern.includes('?')) {
    return globToRegExp(pattern).test(path);
  }

  return path === pattern;
}

export function shouldIgnorePath(filePath: string, patterns: readonly string[]): boolean {
  if (patterns.length === 0) return false;
  return patterns.some((pattern) => matchesIgnorePattern(filePath, pattern));
}

/** Return commits with ignored file entries removed. Pure. */
export function filterIgnoredFiles(
  commits: readonly Commit[],
  patterns: readonly string[],
): Commit[] {
  if (patterns.length === 0) return [...commits];
  return commits.map((commit) => {
    const files = commit.files.filter((file) => !shouldIgnorePath(file.path, patterns));
    if (files.length === commit.files.length) return commit;
    return { ...commit, files };
  });
}
