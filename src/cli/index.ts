import { Command } from 'commander';
import { VERSION } from '../version.js';
import { addCommonOptions, parseTop, positiveInt, printError } from './common.js';

const EXAMPLES = `
Examples:
  git-pulse                              dashboard for the current repo
  git-pulse standup --since 7d           local standup bullets
  git-pulse standup --since 7d --ai      AI standup (needs a provider)
  git-pulse standup --since 7d --copy    copy the report to the clipboard
  git-pulse changelog --since v1.0.0     grouped draft
  git-pulse changelog --ai --write       semantic draft saved to CHANGELOG.draft.md
  git-pulse hotspots --top 10            ranked churn table
  git-pulse review --base main           changes on this branch for review
  git-pulse compare v0.1.0 v0.1.1        commits between two refs
  git-pulse stats --author "Ada"         stats for one author
  git-pulse doctor                       check the local setup
  git-pulse init                         create a config file
  git-pulse completions bash             print shell completion code
  git-pulse config                       show settings
  git-pulse config setup                 interactive AI setup
  git-pulse --json                       dashboard as JSON`;

export async function runCli(argv: string[] = process.argv): Promise<void> {
  const program = new Command();

  program
    .name('git-pulse')
    .description("Your terminal's morning coffee for Git repositories.")
    .usage('[command] [options]')
    .version(VERSION, '-v, --version')
    .option('--json', 'print machine-readable JSON')
    .option('--max-commits <n>', 'stop after N commits', positiveInt)
    .showHelpAfterError('(run git-pulse --help for more)')
    .addHelpText('after', EXAMPLES);

  program.action(async () => {
    const { runDashboard } = await import('./dashboard.js');
    await runDashboard(program.opts());
  });

  const dashboard = addCommonOptions(
    program.command('dashboard').description('Show the repo dashboard (default command)'),
  );
  dashboard.action(async () => {
    const { runDashboard } = await import('./dashboard.js');
    await runDashboard(dashboard.optsWithGlobals());
  });

  const standup = addCommonOptions(
    program
      .command('standup')
      .description('Turn recent commits into standup bullets'),
  )
    .option('--since <when>', 'window: 24h, 7d, or a date', '24h')
    .option('--ai', 'use the configured AI provider')
    .option('--copy', 'copy the report to the system clipboard');
  standup.action(async () => {
    const { runStandup } = await import('./standup.js');
    await runStandup(standup.optsWithGlobals());
  });

  const changelog = addCommonOptions(
    program
      .command('changelog')
      .description('Draft a grouped changelog from commits'),
  )
    .option('--since <ref>', 'tag, branch or date to start from')
    .option('--ai', 'group semantically with the configured AI provider')
    .option('--write', 'save the draft to CHANGELOG.draft.md');
  changelog.action(async () => {
    const { runChangelog } = await import('./changelog.js');
    await runChangelog(changelog.optsWithGlobals());
  });

  const hotspots = addCommonOptions(
    program.command('hotspots').description('Rank files by churn and size'),
  ).option('--top <n>', 'number of files to show', parseTop, 10);
  hotspots.action(async () => {
    const { runHotspots } = await import('./hotspots.js');
    await runHotspots(hotspots.optsWithGlobals());
  });

  const review = addCommonOptions(
    program
      .command('review')
      .description('Summarize changes since a base branch'),
  ).option('--base <ref>', 'base branch or ref to compare against (default: main, then master)');
  review.action(async () => {
    const { runReview } = await import('./review.js');
    await runReview(review.optsWithGlobals());
  });

  const compare = addCommonOptions(
    program
      .command('compare <from> <to>')
      .description('Compare commits between two refs'),
  );
  compare.action(async (from: string, to: string) => {
    const { runCompare } = await import('./compare.js');
    await runCompare(from, to, compare.optsWithGlobals());
  });

  const stats = addCommonOptions(
    program.command('stats').description('Show detailed commit stats for a repo or author'),
  )
    .option('--author <query>', 'filter by author name or email')
    .option('--since <when>', 'window: 24h, 7d, or a date');
  stats.action(async () => {
    const { runStats } = await import('./stats.js');
    await runStats(stats.optsWithGlobals());
  });

  const doctor = program
    .command('doctor')
    .description('Check Node, Git, config and optional AI setup')
    .option('--json', 'print machine-readable JSON');
  doctor.action(async () => {
    const { runDoctor } = await import('./doctor.js');
    await runDoctor(doctor.optsWithGlobals());
  });

  const init = program
    .command('init')
    .description('Create a config file with a guided setup')
    .option('--provider <provider>', 'ollama, openai, anthropic or google')
    .option('--model <model>', 'model name')
    .option('--ollama-url <url>', 'Ollama server URL')
    .option('--force', 'overwrite an existing config file')
    .option('--json', 'print machine-readable JSON');
  init.action(async () => {
    const { runInit } = await import('./init.js');
    await runInit(init.optsWithGlobals());
  });

  const completions = program
    .command('completions <shell>')
    .description('Print shell completion code (bash, zsh, fish or powershell)')
    .option('--json', 'print machine-readable JSON');
  completions.action(async (shell: string) => {
    const { runCompletions } = await import('./completions.js');
    runCompletions(shell, completions.optsWithGlobals());
  });

  const config = addCommonOptions(
    program.command('config').description('Show or change AI settings'),
  );
  config.action(async () => {
    const { runConfigShow } = await import('./config.js');
    runConfigShow(config.optsWithGlobals());
  });

  addCommonOptions(
    config.command('show').description('Show the current settings (default)'),
  ).action(async function (this: Command) {
    const { runConfigShow } = await import('./config.js');
    runConfigShow(this.optsWithGlobals());
  });

  addCommonOptions(config.command('path').description('Print the config file path')).action(
    async function (this: Command) {
      const { runConfigPath } = await import('./config.js');
      runConfigPath(this.optsWithGlobals());
    },
  );

  addCommonOptions(
    config
      .command('set <key> [value]')
      .description('Set provider, model, api-key or ollama-url'),
  ).action(async function (this: Command, key: string, value?: string) {
    const { runConfigSet } = await import('./config.js');
    await runConfigSet(key, value, this.optsWithGlobals());
  });

  addCommonOptions(
    config.command('unset <key>').description('Remove api-key or reset model'),
  ).action(async function (this: Command, key: string) {
    const { runConfigUnset } = await import('./config.js');
    runConfigUnset(key, this.optsWithGlobals());
  });

  config.command('setup').description('Walk through provider setup interactively').action(
    async () => {
      const { runConfigSetup } = await import('./config.js');
      await runConfigSetup();
    },
  );

  try {
    await program.parseAsync(argv);
  } catch (error) {
    await printError(error);
  }
}
