import { loadEffectiveConfig } from '../config/config.js';
import { DEFAULT_MAX_COMMITS } from '../git/limits.js';
import { readGitUserIdentity } from '../git/repository.js';
import { canonicalizeCommits, expandAuthorQueries } from '../metrics/author-identity.js';
import { filterCommitsByAuthor } from '../metrics/author-stats.js';
import { parseSince, windowDays } from '../metrics/ranges.js';
import {
  buildStandupBullets,
  formatStandupText,
  isStandupFormat,
  repositoryAreas,
  type StandupFormat,
} from '../metrics/standup.js';
import { summarize, topAuthors } from '../metrics/stats.js';
import { stripAnsi } from '../ui/format.js';
import { renderStandupReport } from '../ui/reports.js';
import { pc } from '../ui/theme.js';
import {
  aiFailure,
  CliError,
  printJson,
  repoJson,
  requireRepo,
  resolveCwd,
  warnAI,
} from './common.js';
import { commitJson } from './serialize.js';

export interface StandupOptions {
  since?: string;
  author?: string;
  format?: string;
  ai?: boolean;
  copy?: boolean;
  json?: boolean;
  maxCommits?: number;
  cwd?: string;
}

export async function runStandup(options: StandupOptions): Promise<void> {
  const json = Boolean(options.json);
  const cwd = resolveCwd(options.cwd);
  const now = new Date();
  const window = parseSince(options.since ?? '24h', now);

  const rawFormat = (options.format ?? 'terminal').toLowerCase();
  if (!isStandupFormat(rawFormat)) {
    throw new CliError(
      `Unsupported standup format "${options.format}".`,
      'Choose one of: terminal, markdown, slack.',
    );
  }
  const format: StandupFormat = rawFormat;

  const snapshot = await requireRepo(
    { cwd, since: window.date, maxCommits: options.maxCommits ?? DEFAULT_MAX_COMMITS.standup },
    { json },
  );
  const { config: effectiveConfig } = loadEffectiveConfig(snapshot.root);
  const canonicalCommits = canonicalizeCommits(snapshot.commits, effectiveConfig.authorAliases);

  const rawAuthorQuery = options.author?.trim();
  let authorQuery = rawAuthorQuery;
  let authorQueries: string[] = [];
  if (rawAuthorQuery) {
    const identity =
      rawAuthorQuery.toLowerCase() === 'me'
        ? await readGitUserIdentity(snapshot.root)
        : null;
    authorQueries = expandAuthorQueries(rawAuthorQuery, identity, effectiveConfig.authorAliases);
    if (rawAuthorQuery.toLowerCase() === 'me') {
      authorQuery = identity?.email ?? identity?.name ?? undefined;
      if (!authorQuery) {
        throw new CliError(
          'Could not resolve `--author me` because git user.name and user.email are not set.',
          'Set them with `git config user.name` / `git config user.email`, or pass an explicit name/email.',
        );
      }
    }
  }

  const commits =
    authorQueries.length > 0
      ? filterCommitsByAuthor(canonicalCommits, authorQueries)
      : canonicalCommits;

  const totals = summarize(commits);
  const authors = topAuthors(commits, 3);
  const areas = repositoryAreas(commits, 3);
  const days = windowDays(window.date, now);

  let bullets = buildStandupBullets({
    commits,
    totals,
    authors,
    areas,
    rangeLabel: window.label,
    branch: snapshot.branch,
    detached: snapshot.detached,
    windowDayCount: days,
    truncated: snapshot.truncated,
  });

  const ai: {
    requested: boolean;
    used: boolean;
    provider?: string;
    model?: string;
    error?: string;
  } = { requested: Boolean(options.ai), used: false };

  if (options.ai && commits.length > 0) {
    try {
      const [{ loadConfig }, provider, prompts, schemas] = await Promise.all([
        import('../config/config.js'),
        import('../ai/provider.js'),
        import('../ai/prompts.js'),
        import('../ai/schemas.js'),
      ]);

      const settings = provider.resolveAISettings(loadConfig().config);
      ai.provider = settings.provider;
      ai.model = settings.model;

      await provider.assertAIAvailable(settings);
      const text = await provider.generateCompletion(
        settings,
        prompts.buildStandupPrompt({
          repoName: repoJson(snapshot).name,
          branch: snapshot.branch,
          rangeLabel: window.label,
          totals,
          commits,
        }),
      );

      const output = schemas.parseModelJson(text, schemas.standupOutputSchema);
      bullets = output.bullets;
      ai.used = true;
    } catch (error) {
      const { message, hint } = aiFailure(error);
      ai.error = message;
      await warnAI(message, hint, json);
    }
  } else if (options.ai) {
    ai.error = `No commits ${window.label}.`;
  }

  const aiLabel = ai.used && ai.provider ? `${ai.provider}/${ai.model}` : null;
  const repoInfo = repoJson(snapshot);
  const report =
    format === 'terminal'
      ? renderStandupReport({
          repo: snapshot,
          rangeLabel: authorQuery ? `${window.label} · ${authorQuery}` : window.label,
          bullets,
          totals,
          aiLabel,
        })
      : formatStandupText({
          format,
          repoName: repoInfo.name,
          branch: snapshot.branch,
          rangeLabel: window.label,
          bullets,
          totals,
          authorFilter: authorQuery,
        });

  const copy: { requested: boolean; ok: boolean | null; error?: string } = {
    requested: Boolean(options.copy),
    ok: null,
  };

  if (options.copy) {
    const { copyToClipboard } = await import('./clipboard.js');
    const result = await copyToClipboard(stripAnsi(report).trim());
    copy.ok = result.ok;
    if (result.ok) {
      process.stderr.write(`${pc.dim('Copied standup to the clipboard.')}\n`);
    } else {
      copy.error = result.error;
      process.stderr.write(
        `${pc.yellow('!')} Could not copy to the clipboard. ${pc.dim('On Linux, install xclip or xsel.')}\n`,
      );
    }
  }

  if (json) {
    printJson({
      command: 'standup',
      generatedAt: now.toISOString(),
      repo: repoInfo,
      format,
      ...(authorQuery ? { authorFilter: authorQuery } : {}),
      range: {
        since: window.date.toISOString(),
        until: now.toISOString(),
        label: window.label,
        days,
      },
      totals,
      bullets,
      ai,
      copy,
      authors,
      areas,
      commits: commits.map(commitJson),
    });
    return;
  }

  process.stdout.write(report);
}
