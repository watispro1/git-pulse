import { DEFAULT_MAX_COMMITS } from '../git/limits.js';
import { parseSince, windowDays } from '../metrics/ranges.js';
import { buildStandupBullets, repositoryAreas } from '../metrics/standup.js';
import { summarize, topAuthors } from '../metrics/stats.js';
import { stripAnsi } from '../ui/format.js';
import { renderStandupReport } from '../ui/reports.js';
import { pc } from '../ui/theme.js';
import { aiFailure, printJson, repoJson, requireRepo, warnAI } from './common.js';
import { commitJson } from './serialize.js';

export interface StandupOptions {
  since?: string;
  ai?: boolean;
  copy?: boolean;
  json?: boolean;
  maxCommits?: number;
}

export async function runStandup(options: StandupOptions): Promise<void> {
  const json = Boolean(options.json);
  const now = new Date();
  const window = parseSince(options.since ?? '24h', now);

  const snapshot = await requireRepo(
    { since: window.date, maxCommits: options.maxCommits ?? DEFAULT_MAX_COMMITS.standup },
    { json },
  );

  const totals = summarize(snapshot.commits);
  const authors = topAuthors(snapshot.commits, 3);
  const areas = repositoryAreas(snapshot.commits, 3);
  const days = windowDays(window.date, now);

  let bullets = buildStandupBullets({
    commits: snapshot.commits,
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

  if (options.ai && snapshot.commits.length > 0) {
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
          commits: snapshot.commits,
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
  const report = renderStandupReport({
    repo: snapshot,
    rangeLabel: window.label,
    bullets,
    totals,
    aiLabel,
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
      repo: repoJson(snapshot),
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
      commits: snapshot.commits.map(commitJson),
    });
    return;
  }

  process.stdout.write(report);
}
