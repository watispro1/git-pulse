import { cancel, intro, isCancel, outro, password, select, text } from '@clack/prompts';
import {
  applyConfigValue,
  DEFAULT_MODELS,
  KEY_ENV_VARS,
  loadConfig,
  PROVIDERS,
  safeConfigView,
  saveConfig,
  type LoadedConfig,
  type PulseConfig,
} from '../config/config.js';
import { buildInitialConfig } from '../config/init.js';
import type { ProviderName } from '../git/types.js';
import { pc, theme } from '../ui/theme.js';
import { CliError, printJson } from './common.js';

export interface InitOptions {
  provider?: string;
  model?: string;
  ollamaUrl?: string;
  force?: boolean;
  json?: boolean;
}

const PROVIDER_LABELS: Record<ProviderName, { label: string; hint: string }> = {
  ollama: { label: 'Ollama', hint: 'local, free, no API key' },
  openai: { label: 'OpenAI', hint: KEY_ENV_VARS.openai },
  anthropic: { label: 'Anthropic', hint: KEY_ENV_VARS.anthropic },
  google: { label: 'Google Gemini', hint: KEY_ENV_VARS.google },
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runInit(options: InitOptions = {}): Promise<void> {
  const json = Boolean(options.json);
  const loaded = loadConfig();

  if (loaded.exists && !options.force) {
    if (json) {
      printJson({
        command: 'init',
        action: 'exists',
        ...safeConfigView(loaded),
        message: 'Config already exists. Use --force to overwrite.',
      });
      return;
    }

    process.stdout.write(
      `${theme.warn('!')} Config already exists at ${loaded.path}. Use ${pc.bold('git-pulse init --force')} to overwrite.\n`,
    );
    return;
  }

  const interactive = !options.provider && process.stdin.isTTY && !json;
  let config: PulseConfig;
  let secretKey = '';

  if (interactive) {
    intro('git-pulse · init');

    const providerAnswer = await select({
      message: 'Which provider should write your standups and changelogs?',
      options: PROVIDERS.map((provider) => ({
        value: provider,
        label: PROVIDER_LABELS[provider].label,
        hint: PROVIDER_LABELS[provider].hint,
      })),
    });
    if (isCancel(providerAnswer)) {
      cancel('Setup cancelled.');
      process.exitCode = 0;
      return;
    }

    const providerName = String(providerAnswer) as ProviderName;
    const modelAnswer = await text({
      message: 'Model name',
      placeholder: DEFAULT_MODELS[providerName],
    });
    if (isCancel(modelAnswer)) {
      cancel('Setup cancelled.');
      process.exitCode = 0;
      return;
    }

    const model = String(modelAnswer ?? '').trim() || DEFAULT_MODELS[providerName];

    if (providerName !== 'ollama') {
      const keyAnswer = await password({
        message: `API key for ${providerName} (hidden, empty to use ${KEY_ENV_VARS[providerName]})`,
      });
      if (isCancel(keyAnswer)) {
        cancel('Setup cancelled.');
        process.exitCode = 0;
        return;
      }
      secretKey = String(keyAnswer ?? '').trim();
    }

    try {
      config = buildInitialConfig({
        provider: providerName,
        model,
        ollamaUrl: options.ollamaUrl,
      });
      if (secretKey) config = applyConfigValue(config, 'api-key', secretKey);
    } catch (error) {
      throw new CliError(errorMessage(error));
    }
  } else {
    try {
      config = buildInitialConfig({
        provider: options.provider,
        model: options.model,
        ollamaUrl: options.ollamaUrl,
      });
    } catch (error) {
      throw new CliError(errorMessage(error));
    }
  }

  const path = saveConfig(config, loaded.path);
  const nextLoaded: LoadedConfig = { config, path, exists: true };
  const view = safeConfigView(nextLoaded);

  if (json) {
    printJson({
      command: 'init',
      action: 'created',
      ...view,
    });
    return;
  }

  if (interactive) {
    outro(
      `Saved ${view.provider}/${view.model} to ${path}\n` +
        'Try: git-pulse standup --since 7d --ai',
    );
    return;
  }

  process.stdout.write(`${theme.ok('✓')} Created config at ${path}\n`);
  process.stdout.write(
    `  provider = ${pc.bold(view.provider)} · model = ${view.model}\n`,
  );
  if (view.provider === 'ollama') {
    process.stdout.write(`  base url = ${view.ollamaBaseUrl}\n`);
  }
  process.stdout.write(`${pc.dim('Try: git-pulse standup --since 7d --ai')}\n`);
}
