import { simpleGit, type SimpleGit } from 'simple-git';
import { DEFAULT_REPOSITORY_MAX_COMMITS, HEATMAP_MAX_COMMITS } from './limits.js';
import { LOG_PRETTY_FORMAT, parseLog } from './parse.js';
import type { Commit, LocalBranch, RepoSnapshot, WorkingTreeStatus } from './types.js';

export class NotARepositoryError extends Error {
  constructor(public readonly cwd: string) {
    super(`Not a git repository: ${cwd}`);
    this.name = 'NotARepositoryError';
  }
}

export interface ReadRepositoryOptions {
  cwd?: string;
  /** Only include commits newer than this date. */
  since?: Date;
  /** Explicit revision range, for example `v1.0.0..HEAD`. */
  range?: string;
  /** Hard cap on commits read from git. */
  maxCommits?: number;
}

export interface ReadCommitDatesOptions {
  cwd?: string;
  since?: Date;
  maxCommits?: number;
}

function createGit(cwd: string): SimpleGit {
  return simpleGit({
    baseDir: cwd,
    binary: 'git',
    maxConcurrentProcesses: 4,
  });
}

async function tryRaw(git: SimpleGit, args: string[]): Promise<string | null> {
  try {
    return (await git.raw(args)).trim();
  } catch {
    return null;
  }
}

/**
 * Read a bounded slice of a local repository. No network, no config changes.
 * The git log query asks for one extra commit so `truncated` is exact without
 * walking the whole history with `rev-list --count`.
 */
export async function readRepository(
  options: ReadRepositoryOptions = {},
): Promise<RepoSnapshot> {
  const cwd = options.cwd ?? process.cwd();
  const git = createGit(cwd);
  const maxCommits = Math.max(1, Math.floor(options.maxCommits ?? DEFAULT_REPOSITORY_MAX_COMMITS));

  // Combine repo detection and root discovery into a single git subprocess.
  const repoInfo = await tryRaw(git, ['rev-parse', '--is-inside-work-tree', '--show-toplevel']);
  if (!repoInfo) throw new NotARepositoryError(cwd);
  const repoLines = repoInfo.split(/\r?\n/);
  if (repoLines[0]?.trim() !== 'true') throw new NotARepositoryError(cwd);
  const root = repoLines[1]?.trim() || cwd;

  const [branchName, headShort] = await Promise.all([
    tryRaw(git, ['symbolic-ref', '--short', 'HEAD']),
    tryRaw(git, ['rev-parse', '--short', 'HEAD']),
  ]);
  const detached = !branchName && headShort !== null;

  let commits: Commit[] = [];
  if (headShort) {
    const args = [
      '-c',
      'core.quotePath=false',
      'log',
      '--no-color',
      `--max-count=${maxCommits + 1}`,
      `--pretty=format:${LOG_PRETTY_FORMAT}`,
      '--numstat',
    ];

    if (options.range) {
      args.push(options.range);
    } else if (options.since) {
      args.push(`--since=${options.since.toISOString()}`);
    }

    try {
      commits = parseLog(await git.raw(args));
    } catch {
      commits = [];
    }
  }

  const truncated = commits.length > maxCommits;
  if (truncated) commits = commits.slice(0, maxCommits);

  return {
    root,
    branch: branchName || null,
    detached,
    head: headShort,
    commits,
    scannedCommits: commits.length,
    truncated,
    maxCommits,
  };
}

/**
 * Read only commit dates for the 12-month heatmap. This is much cheaper than
 * asking git for numstat data over a year, and it is still capped.
 */
export async function readCommitDates(
  options: ReadCommitDatesOptions = {},
): Promise<Date[]> {
  const cwd = options.cwd ?? process.cwd();
  const git = createGit(cwd);
  const maxCommits = Math.max(1, Math.floor(options.maxCommits ?? HEATMAP_MAX_COMMITS));
  const args = [
    'log',
    '--no-color',
    `--max-count=${maxCommits + 1}`,
    '--pretty=format:%aI',
  ];

  if (options.since) args.push(`--since=${options.since.toISOString()}`);

  const raw = await tryRaw(git, args);
  if (!raw) return [];

  const dates = raw
    .split('\n')
    .map((line) => new Date(line.trim()))
    .filter((date) => !Number.isNaN(date.getTime()));

  return dates.slice(0, maxCommits);
}

/** List tags, newest first, without touching the working tree. */
export async function listTags(cwd = process.cwd()): Promise<string[]> {
  const git = createGit(cwd);
  const raw = await tryRaw(git, ['tag', '--sort=-creatordate']);
  if (!raw) return [];
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Most recent reachable tag, or null for an untagged repository. */
export async function lastTag(cwd = process.cwd()): Promise<string | null> {
  const git = createGit(cwd);
  return tryRaw(git, ['describe', '--tags', '--abbrev=0']);
}

/** Resolve `HEAD` or an arbitrary ref to a short hash. */
export async function resolveShortHash(
  ref = 'HEAD',
  cwd = process.cwd(),
): Promise<string | null> {
  const git = createGit(cwd);
  return tryRaw(git, ['rev-parse', '--short', ref]);
}

/** Read the configured git user name/email (used for `--author me`). */
export async function readGitUserIdentity(
  cwd = process.cwd(),
): Promise<{ name: string | null; email: string | null }> {
  const git = createGit(cwd);
  const [name, email] = await Promise.all([
    tryRaw(git, ['config', 'user.name']),
    tryRaw(git, ['config', 'user.email']),
  ]);
  return { name: name || null, email: email || null };
}

/** Read a lightweight working-tree status summary via porcelain v1 output. */
export async function readWorkingTreeStatus(cwd = process.cwd()): Promise<WorkingTreeStatus> {
  const git = createGit(cwd);
  let raw = '';
  try {
    raw = await git.raw(['status', '--porcelain=v1', '--untracked-files=normal']);
  } catch {
    return { clean: true, staged: 0, unstaged: 0, untracked: 0 };
  }

  let staged = 0;
  let unstaged = 0;
  let untracked = 0;

  for (const line of raw.split(/\r?\n/)) {
    if (line.length < 2) continue;
    const x = line[0];
    const y = line[1];
    if (x === '?' && y === '?') {
      untracked += 1;
      continue;
    }
    if (x !== ' ' && x !== '?') staged += 1;
    if (y !== ' ' && y !== '?') unstaged += 1;
  }

  return {
    clean: staged === 0 && unstaged === 0 && untracked === 0,
    staged,
    unstaged,
    untracked,
  };
}

const BRANCH_FIELD_SEP = '\x1f';

/**
 * Read local branches with metadata, merged status and ahead/behind counts
 * relative to the detected default branch (`main` or `master`, or current HEAD).
 */
export async function readLocalBranches(
  cwd = process.cwd(),
  options: { base?: string; maxBranches?: number } = {},
): Promise<{ base: string | null; branches: LocalBranch[] }> {
  const git = createGit(cwd);
  const maxBranches = Math.max(1, Math.min(200, Math.floor(options.maxBranches ?? 100)));

  const format = [
    '%(refname:short)',
    '%(HEAD)',
    '%(objectname:short)',
    '%(committerdate:iso-strict)',
    '%(authorname)',
    '%(subject)',
    '%(upstream:short)',
  ].join(BRANCH_FIELD_SEP);

  const raw = await tryRaw(git, [
    'for-each-ref',
    '--sort=-committerdate',
    `--count=${maxBranches}`,
    `--format=${format}`,
    'refs/heads',
  ]);

  if (!raw) return { base: null, branches: [] };

  const parsed: Array<{
    name: string;
    current: boolean;
    shortHash: string;
    lastCommitDate: Date;
    lastAuthor: string;
    lastSubject: string;
    upstream: string | null;
  }> = [];

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split(BRANCH_FIELD_SEP);
    if (parts.length < 6) continue;
    const [name, headMarker, shortHash, dateStr, author, subject, upstream] = parts;
    const date = new Date(dateStr);
    if (!name || Number.isNaN(date.getTime())) continue;
    parsed.push({
      name,
      current: headMarker.trim() === '*',
      shortHash: shortHash.trim(),
      lastCommitDate: date,
      lastAuthor: author.trim(),
      lastSubject: subject.trim(),
      upstream: upstream?.trim() || null,
    });
  }

  if (parsed.length === 0) return { base: null, branches: [] };

  const names = new Set(parsed.map((b) => b.name));
  let base: string | null = null;
  if (options.base && names.has(options.base)) {
    base = options.base;
  } else if (names.has('main')) {
    base = 'main';
  } else if (names.has('master')) {
    base = 'master';
  } else {
    base = parsed.find((b) => b.current)?.name ?? parsed[0].name;
  }

  const mergedSet = new Set<string>();
  if (base) {
    const mergedRaw = await tryRaw(git, ['branch', '--merged', base, '--format=%(refname:short)']);
    if (mergedRaw) {
      for (const line of mergedRaw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed) mergedSet.add(trimmed);
      }
    }
  }

  // Compute ahead/behind in small parallel batches against base (capped to keep fast).
  const branches: LocalBranch[] = await Promise.all(
    parsed.map(async (branch) => {
      let ahead = 0;
      let behind = 0;
      if (base && branch.name !== base) {
        const counts = await tryRaw(git, [
          'rev-list',
          '--left-right',
          '--count',
          `${base}...${branch.name}`,
        ]);
        if (counts) {
          const [behindStr, aheadStr] = counts.split(/\s+/);
          behind = Number.parseInt(behindStr ?? '0', 10) || 0;
          ahead = Number.parseInt(aheadStr ?? '0', 10) || 0;
        }
      }
      return {
        ...branch,
        ahead,
        behind,
        mergedIntoBase: base !== null && branch.name !== base && mergedSet.has(branch.name),
      };
    }),
  );

  return { base, branches };
}
