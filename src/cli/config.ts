import {
  cancel,
  intro,
  isCancel,
  outro,
  password,
  select,
  text,
} from '@clack/prompts';
import {
  applyConfigValue,
  clearConfigValue,
  DEFAULT_MODELS,
  KEY_ENV_VARS,
  loadConfig,
  loadEffectiveConfig,
  PROVIDERS,
  safeConfigView,
  saveConfig,
} from '../config/config.js';
import type { ProviderName } from '../git/types.js';
import { padVisible } from '../ui/format.js';
import { pc, theme } from '../ui/theme.js';
import { CliError, printJson } from './common.js';

function showConfig(cwd?: string): void {
  const loaded = loadEffectiveConfig(cwd);
  const view = safeConfigView(loaded);

  if (loaded.error) {
    console.error(`${theme.warn('!')} ${loaded.error} Using defaults.`);
  }
  if (loaded.repoError) {
    console.error(`${theme.warn('!')} ${loaded.repoError} Ignoring repo overrides.`);
  }

  const lines: string[] = [''];
  lines.push(`  ${theme.title('CONFIGURATION')}`, '');
  lines.push(`  ${pc.dim(padVisible('path', 15))}${view.path}`);
  if (view.repoPath) {
    lines.push(`  ${pc.dim(padVisible('repo config', 15))}${view.repoPath}`);
  }
  lines.push(`  ${pc.dim(padVisible('provider', 15))}${pc.bold(view.provider)}`);
  lines.push(`  ${pc.dim(padVisible('model', 15))}${view.model}`);
  lines.push(`  ${pc.dim(padVisible('base url', 15))}${view.ollamaBaseUrl}`);
  lines.push(
    `  ${pc.dim(padVisible('default branch', 15))}${view.defaultBranch ?? pc.dim('auto (main / master)')}`,
  );
  lines.push(
    `  ${pc.dim(padVisible('ignore paths', 15))}${view.ignorePaths.length > 0 ? view.ignorePaths.join(', ') : pc.dim('none')}`,
  );
  const aliasEntries = Object.entries(view.authorAliases);
  lines.push(
    `  ${pc.dim(padVisible('author aliases', 15))}${aliasEntries.length > 0 ? aliasEntries.map(([k, v]) => `${k} ← ${v.join(', ')}`).join(' · ') : pc.dim('none')}`,
  );
  lines.push('');
  lines.push(`  ${pc.bold('API KEYS')}`);
  for (const provider of PROVIDERS) {
    if (provider === 'ollama') continue;
    const info = view.apiKeys[provider];
    const label =
      info?.source === 'env'
        ? pc.green('set (env)')
        : info?.source === 'config'
          ? pc.green('set (hidden)')
          : pc.dim('not set');
    lines.push(
      `  ${padVisible(provider, 12)}${padVisible(info?.configured ? label : pc.dim('not set'), 24)}${pc.dim(KEY_ENV_VARS[provider])}`,
    );
  }
  lines.push('');
  lines.push(
    `  ${pc.dim('Keys are never printed. Environment variables win over the config file.')}`,
  );
  lines.push(
    `  ${pc.dim('Optional per-repo .git-pulse.json overrides defaultBranch, ignorePaths and authorAliases.')}`,
  );
  lines.push('');
  lines.push(`  ${theme.accent('git-pulse config set default-branch develop')}`);
  lines.push(`  ${theme.accent('git-pulse config set ignore-paths "generated/,*.snap"')}`);
  lines.push(`  ${theme.accent('git-pulse config set author-alias "ada@work.com=ada@home.com"')}`);
  lines.push(`  ${theme.accent('git-pulse config set provider openai')}`);
  lines.push(`  ${theme.accent('git-pulse config setup')} ${pc.dim('(interactive AI setup)')}`);
  lines.push('');

  process.stdout.write(`${lines.join('\n')}\n`);
}

export function runConfigShow(options: { json?: boolean; cwd?: string } = {}): void {
  const loaded = loadEffectiveConfig(options.cwd);
  if (options.json) {
    printJson({
      command: 'config',
      action: 'show',
      exists: loaded.exists,
      repoExists: loaded.repoExists,
      error: loaded.error ?? null,
      repoError: loaded.repoError ?? null,
      ...safeConfigView(loaded),
      defaultModels: DEFAULT_MODELS,
    });
    return;
  }
  showConfig(options.cwd);
}

export function runConfigPath(options: { json?: boolean } = {}): void {
  const loaded = loadConfig();
  if (options.json) {
    printJson({ command: 'config', action: 'path', path: loaded.path, exists: loaded.exists });
    return;
  }
  process.stdout.write(`${loaded.path}\n`);
}

async function readApiKey(provider: ProviderName): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new CliError(
      'No API key value was given.',
      `Pass it as an argument, or set ${KEY_ENV_VARS[provider as keyof typeof KEY_ENV_VARS]}.`,
    );
  }
  const entered = await password({
    message: `API key for ${provider} (hidden)`,
  });
  if (isCancel(entered)) {
    cancel('Cancelled.');
    process.exitCode = 0;
    return '';
  }
  return String(entered ?? '').trim();
}

export async function runConfigSet(
  key: string | undefined,
  value: string | undefined,
  options: { json?: boolean } = {},
): Promise<void> {
  if (!key) {
    throw new CliError(
      'Missing config key.',
      'Use provider, model, api-key or ollama-url.',
    );
  }

  const loaded = loadConfig();
  let next = loaded.config;
  let nextValue = value;

  if (key === 'api-key') {
    if (next.provider === 'ollama') {
      throw new CliError(
        'Ollama does not use an API key.',
        'Set a cloud provider first: git-pulse config set provider openai',
      );
    }
    if (!nextValue) nextValue = await readApiKey(next.provider);
    if (!nextValue) return;
  }

  if (nextValue === undefined) {
    throw new CliError(`Missing value for "${key}".`);
  }

  next = applyConfigValue(next, key, nextValue);
  const path = saveConfig(next);

  if (options.json) {
    printJson({
      ...safeConfigView({ ...loaded, config: next }),
      command: 'config',
      action: 'set',
      key: key === 'api-key' ? 'api-key' : key,
    });
    return;
  }

  if (key === 'api-key') {
    process.stdout.write(
      `${theme.ok('✓')} API key saved for ${next.provider} (hidden).\n`,
    );
  } else if (key === 'provider') {
    process.stdout.write(
      `${theme.ok('✓')} provider = ${pc.bold(next.provider)} · model = ${next.model}\n`,
    );
  } else if (key === 'model') {
    process.stdout.write(`${theme.ok('✓')} model = ${pc.bold(next.model)}\n`);
  } else {
    process.stdout.write(`${theme.ok('✓')} ${key} = ${pc.bold(nextValue)}\n`);
  }
  process.stdout.write(`${pc.dim(`Saved to ${path}`)}\n`);
}

export function runConfigUnset(
  key: string | undefined,
  options: { json?: boolean } = {},
): void {
  if (!key) throw new CliError('Missing config key.', 'Only api-key and model can be unset.');
  const loaded = loadConfig();
  const next = clearConfigValue(loaded.config, key);
  const path = saveConfig(next);

  if (options.json) {
    printJson({
      ...safeConfigView({ ...loaded, config: next }),
      command: 'config',
      action: 'unset',
      key,
    });
    return;
  }
  process.stdout.write(`${theme.ok('✓')} Removed ${key} setting.\n`);
  process.stdout.write(`${pc.dim(`Saved to ${path}`)}\n`);
}

export async function runConfigSetup(): Promise<void> {
  if (!process.stdin.isTTY) {
    throw new CliError(
      'Interactive setup needs a terminal.',
      'Use `git-pulse config set provider <name>` instead.',
    );
  }

  const loaded = loadConfig();
  intro('git-pulse · AI setup');

  const provider = await select({
    message: 'Which provider should write your standups and changelogs?',
    options: [
      { value: 'ollama', label: 'Ollama', hint: 'local, free, no API key' },
      { value: 'openai', label: 'OpenAI', hint: 'OPENAI_API_KEY' },
      { value: 'anthropic', label: 'Anthropic', hint: 'ANTHROPIC_API_KEY' },
      { value: 'google', label: 'Google Gemini', hint: 'GOOGLE_GENERATIVE_AI_API_KEY' },
    ],
  });
  if (isCancel(provider)) {
    cancel('Setup cancelled.');
    return;
  }

  const providerName = String(provider) as ProviderName;
  const modelAnswer = await text({
    message: 'Model name',
    placeholder: DEFAULT_MODELS[providerName],
  });
  if (isCancel(modelAnswer)) {
    cancel('Setup cancelled.');
    return;
  }

  let config = { ...loaded.config, provider: providerName };
  const model = String(modelAnswer ?? '').trim() || DEFAULT_MODELS[providerName];
  config = applyConfigValue(config, 'model', model);

  if (providerName !== 'ollama') {
    const key = await password({
      message: `API key for ${providerName} (hidden, empty to use ${KEY_ENV_VARS[providerName]})`,
    });
    if (isCancel(key)) {
      cancel('Setup cancelled.');
      return;
    }
    const keyText = String(key ?? '').trim();
    if (keyText) config = applyConfigValue(config, 'api-key', keyText);
  }

  const path = saveConfig(config);
  outro(
    `Saved ${providerName}/${model} to ${path}\n` +
      'Try: git-pulse standup --since 7d --ai',
  );
}
