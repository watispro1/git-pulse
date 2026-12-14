import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { z } from 'zod';
import type { ProviderName } from '../git/types.js';

const providerSchema = z.enum(['ollama', 'openai', 'anthropic', 'google']);

export const PROVIDERS: readonly ProviderName[] = providerSchema.options;

export const DEFAULT_MODELS: Record<ProviderName, string> = {
  ollama: 'llama3.2',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-sonnet-4-5',
  google: 'gemini-2.5-flash',
};

export const KEY_ENV_VARS: Record<Exclude<ProviderName, 'ollama'>, string> = {
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  google: 'GOOGLE_GENERATIVE_AI_API_KEY',
};

export const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434';

export interface PulseConfig {
  provider: ProviderName;
  model: string;
  ollamaBaseUrl: string;
  apiKeys: Partial<Record<ProviderName, string>>;
}

export function isProvider(value: unknown): value is ProviderName {
  return providerSchema.safeParse(value).success;
}

const keySchema = z.string().trim().min(1).catch('');

const apiKeysSchema = z
  .object({
    ollama: keySchema.optional(),
    openai: keySchema.optional(),
    anthropic: keySchema.optional(),
    google: keySchema.optional(),
  })
  .catch({});

/**
 * External config is untrusted JSON. Every field falls back on its own, so one
 * bad value cannot discard the rest of a user's settings.
 */
export const configFileSchema = z.object({
  provider: providerSchema.catch('ollama'),
  model: z.string().trim().min(1).catch(''),
  ollamaBaseUrl: z
    .string()
    .trim()
    .regex(/^https?:\/\//, 'must use http or https')
    .catch(''),
  apiKeys: apiKeysSchema,
});

export function defaultConfig(): PulseConfig {
  return {
    provider: 'ollama',
    model: DEFAULT_MODELS.ollama,
    ollamaBaseUrl: DEFAULT_OLLAMA_BASE_URL,
    apiKeys: {},
  };
}

/** Where the config lives. GIT_PULSE_CONFIG makes tests and demos isolated. */
export function configFilePath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.GIT_PULSE_CONFIG) return env.GIT_PULSE_CONFIG;

  if (env.XDG_CONFIG_HOME) return join(env.XDG_CONFIG_HOME, 'git-pulse', 'config.json');
  if (process.platform === 'win32' && env.APPDATA) {
    return join(env.APPDATA, 'git-pulse', 'config.json');
  }
  return join(homedir(), '.config', 'git-pulse', 'config.json');
}

/** Turn untrusted JSON into a valid config with Zod. Unknown fields are dropped. */
export function normalizeConfig(raw: unknown): PulseConfig {
  const parsed = configFileSchema.safeParse(raw);
  if (!parsed.success) return defaultConfig();

  const config = defaultConfig();
  config.provider = parsed.data.provider;
  config.model = parsed.data.model || DEFAULT_MODELS[parsed.data.provider];
  config.ollamaBaseUrl =
    parsed.data.ollamaBaseUrl.replace(/\/+$/, '') || DEFAULT_OLLAMA_BASE_URL;

  for (const provider of PROVIDERS) {
    const key = parsed.data.apiKeys[provider];
    if (key) config.apiKeys[provider] = key;
  }

  return config;
}

export interface LoadedConfig {
  config: PulseConfig;
  path: string;
  exists: boolean;
  error?: string;
}

export function loadConfig(
  path = configFilePath(),
  env: NodeJS.ProcessEnv = process.env,
): LoadedConfig {
  const resolved = env.GIT_PULSE_CONFIG ?? path;
  if (!existsSync(resolved)) {
    return { config: defaultConfig(), path: resolved, exists: false };
  }

  try {
    const parsed = JSON.parse(readFileSync(resolved, 'utf8')) as unknown;
    return { config: normalizeConfig(parsed), path: resolved, exists: true };
  } catch (error) {
    return {
      config: defaultConfig(),
      path: resolved,
      exists: true,
      error: `Could not read config: ${(error as Error).message}`,
    };
  }
}

/** Write with mode 600. API keys never go to stdout or logs. */
export function saveConfig(config: PulseConfig, path = configFilePath()): string {
  mkdirSync(dirname(path), { recursive: true });
  const data = `${JSON.stringify(normalizeConfig(config), null, 2)}\n`;
  writeFileSync(path, data, { mode: 0o600 });
  try {
    chmodSync(path, 0o600);
  } catch {
    // Some filesystems (for example mounted volumes) do not support chmod.
  }
  return path;
}

export type ConfigKey = 'provider' | 'model' | 'api-key' | 'ollama-url' | 'base-url';

export function applyConfigValue(
  config: PulseConfig,
  key: string,
  value: string,
): PulseConfig {
  const next = normalizeConfig(config);
  const clean = value.trim();

  switch (key as ConfigKey) {
    case 'provider':
      if (!isProvider(clean)) {
        throw new Error(`Unknown provider "${clean}". Choose one of: ${PROVIDERS.join(', ')}.`);
      }
      next.provider = clean;
      next.model = DEFAULT_MODELS[clean];
      return next;
    case 'model':
      if (!clean) throw new Error('The model name is empty.');
      next.model = clean;
      return next;
    case 'api-key':
      if (!clean) throw new Error('The API key is empty.');
      next.apiKeys[next.provider] = clean;
      return next;
    case 'ollama-url':
    case 'base-url':
      if (!/^https?:\/\//.test(clean)) {
        throw new Error('The Ollama URL must start with http:// or https://.');
      }
      next.ollamaBaseUrl = clean.replace(/\/+$/, '');
      return next;
    default:
      throw new Error(
        `Unknown config key "${key}". Use provider, model, api-key or ollama-url.`,
      );
  }
}

export function clearConfigValue(config: PulseConfig, key: string): PulseConfig {
  const next = normalizeConfig(config);
  if (key === 'api-key') {
    delete next.apiKeys[next.provider];
    return next;
  }
  if (key === 'model') {
    next.model = DEFAULT_MODELS[next.provider];
    return next;
  }
  throw new Error(`Cannot unset "${key}". Only api-key and model can be unset.`);
}

export type ApiKeySource = 'env' | 'config' | null;

export function apiKeyFor(
  config: PulseConfig,
  provider: ProviderName,
  env: NodeJS.ProcessEnv = process.env,
): { key: string | null; source: ApiKeySource } {
  if (provider === 'ollama') return { key: null, source: null };

  const envName = KEY_ENV_VARS[provider];
  const fromEnv = env[envName];
  if (fromEnv && fromEnv.trim()) return { key: fromEnv.trim(), source: 'env' };

  const fromConfig = config.apiKeys[provider];
  if (fromConfig) return { key: fromConfig, source: 'config' };

  return { key: null, source: null };
}

export function ollamaBaseUrl(
  config: PulseConfig,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return (env.OLLAMA_BASE_URL || config.ollamaBaseUrl || DEFAULT_OLLAMA_BASE_URL).replace(
    /\/+$/,
    '',
  );
}

export interface SafeConfigView {
  path: string;
  provider: ProviderName;
  model: string;
  ollamaBaseUrl: string;
  apiKeys: Partial<Record<ProviderName, { configured: boolean; source: ApiKeySource }>>;
}

/** A view that cannot leak a key, for both human and JSON output. */
export function safeConfigView(
  loaded: LoadedConfig,
  env: NodeJS.ProcessEnv = process.env,
): SafeConfigView {
  const apiKeys: SafeConfigView['apiKeys'] = {};
  for (const provider of PROVIDERS) {
    if (provider === 'ollama') continue;
    const { source } = apiKeyFor(loaded.config, provider, env);
    apiKeys[provider] = { configured: source !== null, source };
  }

  return {
    path: loaded.path,
    provider: loaded.config.provider,
    model: loaded.config.model,
    ollamaBaseUrl: ollamaBaseUrl(loaded.config, env),
    apiKeys,
  };
}
