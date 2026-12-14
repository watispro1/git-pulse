import { simpleGit, type SimpleGit } from 'simple-git';
import { DEFAULT_REPOSITORY_MAX_COMMITS, HEATMAP_MAX_COMMITS } from './limits.js';
import { LOG_PRETTY_FORMAT, parseLog } from './parse.js';
import type { Commit, RepoSnapshot } from './types.js';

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

  let isRepo = false;
  try {
    isRepo = await git.checkIsRepo();
  } catch {
    isRepo = false;
  }
  if (!isRepo) throw new NotARepositoryError(cwd);

  const root = (await tryRaw(git, ['rev-parse', '--show-toplevel'])) ?? cwd;
  const branchName = await tryRaw(git, ['symbolic-ref', '--short', 'HEAD']);
  const headShort = await tryRaw(git, ['rev-parse', '--short', 'HEAD']);
  const rawBranch = await tryRaw(git, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const detached = rawBranch === 'HEAD' && headShort !== null;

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
