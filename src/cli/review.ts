import { loadEffectiveConfig } from '../config/config.js';
import { readFileSizes } from '../git/file-signals.js';
import { DEFAULT_MAX_COMMITS } from '../git/limits.js';
import { resolveShortHash } from '../git/repository.js';
import type { RepoSnapshot } from '../git/types.js';
import { collectFileChurn } from '../metrics/hotspots.js';
import { buildReview } from '../metrics/review.js';
import { renderReviewReport } from '../ui/review.js';
import { CliError, printJson, repoJson, requireRepo, resolveCwd } from './common.js';
import { commitJson } from './serialize.js';

export interface ReviewOptions {
  base?: string;
  json?: boolean;
  maxCommits?: number;
  cwd?: string;
}

const DEFAULT_BASES = ['main', 'master'] as const;

async function readEmptyRepo(
  cwd: string,
  json: boolean,
  maxCommits: number,
): Promise<RepoSnapshot | null> {
  const snapshot = await requireRepo({ cwd, maxCommits: 1 }, { json });
  return snapshot.head ? null : { ...snapshot, maxCommits };
}

export async function runReview(options: ReviewOptions = {}): Promise<void> {
  const json = Boolean(options.json);
  const cwd = resolveCwd(options.cwd);
  const maxCommits = options.maxCommits ?? DEFAULT_MAX_COMMITS.dashboard;
  const explicitBase = options.base?.trim();

  let base: string | null = null;
  let baseLabel = explicitBase || 'main';
  let snapshot: RepoSnapshot | null = null;

  if (explicitBase) {
    baseLabel = explicitBase;
    if (await resolveShortHash(explicitBase, cwd)) {
      base = explicitBase;
    } else {
      // An empty repository has no refs yet. Treat it as a clean, empty review
      // instead of reporting a missing base branch.
      snapshot = await readEmptyRepo(cwd, json, maxCommits);
      if (!snapshot) {
        throw new CliError(
          `Base ref "${explicitBase}" was not found.`,
          'Check the branch name with `git branch -a`, or pass --base <ref>.',
        );
      }
    }
  } else {
    const { config } = loadEffectiveConfig(cwd);
    const candidates = config.defaultBranch
      ? [config.defaultBranch, ...DEFAULT_BASES.filter((b) => b !== config.defaultBranch)]
      : [...DEFAULT_BASES];

    for (const candidate of candidates) {
      if (await resolveShortHash(candidate, cwd)) {
        base = candidate;
        baseLabel = candidate;
        break;
      }
    }

    if (!base) {
      snapshot = await readEmptyRepo(cwd, json, maxCommits);
      if (!snapshot) {
        throw new CliError(
          'Could not find a base branch to review against.',
          'Pass one with --base <ref>, for example --base main.',
        );
      }
    }
  }

  if (!snapshot) {
    snapshot = await requireRepo(
      { cwd, range: `${base}..HEAD`, maxCommits },
      { json },
    );
  }

  const now = new Date();
  const commits = snapshot.head ? snapshot.commits : [];
  const churnCandidates = collectFileChurn(commits).slice(0, 15);
  const sizes = await readFileSizes(
    snapshot.root,
    churnCandidates.map((file) => file.path),
  );
  const review = buildReview(commits, {
    sizes,
    now,
    topFiles: 15,
    topAuthors: 5,
    truncated: snapshot.truncated,
  });

  if (json) {
    printJson({
      command: 'review',
      generatedAt: now.toISOString(),
      repo: repoJson(snapshot),
      base: baseLabel,
      range: { from: baseLabel, to: 'HEAD' },
      totals: review.totals,
      files: review.files.map((file) => ({
        path: file.path,
        commits: file.commits,
        insertions: file.insertions,
        deletions: file.deletions,
        churn: file.churn,
        authors: file.authors,
        lastTouched: file.lastTouched.toISOString(),
        ...(typeof file.lines === 'number' ? { lines: file.lines } : {}),
        ...(typeof file.score === 'number' ? { score: file.score } : {}),
        ...(file.level ? { level: file.level } : {}),
      })),
      authors: review.authors,
      commits: commits.map(commitJson),
      focus: review.focus,
    });
    return;
  }

  process.stdout.write(
    renderReviewReport({
      repo: snapshot,
      now,
      base: baseLabel,
      review,
      commits,
      width: process.stdout.columns ?? 120,
    }),
  );
}
