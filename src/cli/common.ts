import { basename } from 'node:path';
import { InvalidArgumentError, type Command } from 'commander';
import type { Ora } from 'ora';
import { readRepository, NotARepositoryError, type ReadRepositoryOptions } from '../git/repository.js';
import type { RepoSnapshot } from '../git/types.js';
import { RangeError as SinceError } from '../metrics/ranges.js';
import { AIUnavailableError } from '../ai/errors.js';
import { aiUnavailableNotice } from '../ui/reports.js';
import { pc } from '../ui/theme.js';

export class CliError extends Error {
  constructor(
    message: string,
    public readonly hint?: string,
  ) {
    super(message);
    this.name = 'CliError';
  }
}

export function positiveInt(value: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new InvalidArgumentError('Expected a positive whole number.');
  }
  return parsed;
}

export function addCommonOptions(command: Command): Command {
  return command
    .option('--json', 'print machine-readable JSON')
    .option('--max-commits <n>', 'stop after N commits', positiveInt)
    .option('-C, --cwd <path>', 'run against a repository at another path');
}

export function resolveCwd(cwd?: string): string {
  return cwd?.trim() ? cwd.trim() : process.cwd();
}

export function canUseClack(): boolean {
  // Clack writes to stdout by default. Only use it when a person is watching
  // both streams; JSON and piped output stay clean.
  return Boolean(process.stdout.isTTY && process.stderr.isTTY);
}

export async function startSpinner(text: string, json: boolean): Promise<Ora | null> {
  // Keep piped output and JSON clean: a spinner only helps an interactive run.
  if (json || !process.stderr.isTTY || !process.stdout.isTTY) return null;
  const { default: ora } = await import('ora');
  return ora({ text, stream: process.stderr }).start();
}

export function normalizeError(error: unknown): CliError {
  if (error instanceof CliError) return error;

  if (error instanceof NotARepositoryError) {
    return new CliError(
      'Not a git repository.',
      'Run git-pulse inside a Git repository, or start one with `git init`.',
    );
  }

  if (error instanceof SinceError) return new CliError(error.message);

  if (error instanceof AIUnavailableError) {
    return new CliError(error.message, error.hint);
  }

  const message = error instanceof Error ? error.message : String(error);
  return new CliError(message);
}

export async function printError(error: unknown): Promise<void> {
  const cliError = normalizeError(error);
  if (canUseClack()) {
    const { log } = await import('@clack/prompts');
    log.error(cliError.message);
    if (cliError.hint) log.message(pc.dim(cliError.hint));
  } else {
    console.error(`${pc.red('✖')} ${cliError.message}`);
    if (cliError.hint) console.error(`  ${pc.dim(cliError.hint)}`);
  }
  process.exitCode = 1;
}

/** Pull a message and optional hint out of an unknown AI failure. */
export function aiFailure(error: unknown): { message: string; hint?: string } {
  const message = error instanceof Error ? error.message : String(error);
  return { message, hint: error instanceof AIUnavailableError ? error.hint : undefined };
}

export async function warnAI(message: string, hint?: string, json = false): Promise<void> {
  if (canUseClack() && !json) {
    const { log } = await import('@clack/prompts');
    log.warn(message);
    if (hint) log.message(`  ${pc.dim(hint)}`);
    log.message(`  ${pc.dim('Falling back to the local report.')}`);
    return;
  }
  console.error(aiUnavailableNotice(message, hint));
}

export async function requireRepo(
  options: ReadRepositoryOptions,
  config: { json: boolean },
): Promise<RepoSnapshot> {
  const spinner = await startSpinner('Reading git history…', config.json);
  try {
    const snapshot = await readRepository(options);
    spinner?.stop();
    return snapshot;
  } catch (error) {
    spinner?.fail('Could not read the repository');
    throw normalizeError(error);
  }
}

export interface RepoJson {
  name: string;
  root: string;
  branch: string | null;
  detached: boolean;
  head: string | null;
  scannedCommits: number;
  truncated: boolean;
  maxCommits: number;
}

export function repoJson(snapshot: RepoSnapshot): RepoJson {
  return {
    name: basename(snapshot.root) || snapshot.root,
    root: snapshot.root,
    branch: snapshot.branch,
    detached: snapshot.detached,
    head: snapshot.head,
    scannedCommits: snapshot.commits.length,
    truncated: snapshot.truncated,
    maxCommits: snapshot.maxCommits,
  };
}

export function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export function parseTop(value: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 100) {
    throw new InvalidArgumentError('Expected a number between 1 and 100.');
  }
  return parsed;
}
