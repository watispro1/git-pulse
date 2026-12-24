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
export const REPO_CONFIG_FILENAME = '.git-pulse.json';

export interface RepoConfig {
  defaultBranch?: string;
  ignorePaths: string[];
  authorAliases: Record<string, string[]>;
}

export interface PulseConfig extends RepoConfig {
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

const defaultBranchSchema = z.string().trim().min(1).catch('');

const ignorePathsSchema = z
  .array(z.string().trim().min(1).catch(''))
  .transform((items) => dedupeStrings(items.filter(Boolean)))
  .catch([]);

const authorAliasesSchema = z
  .record(
    z.string(),
    z
      .array(z.string().trim().min(1).catch(''))
      .transform((items) => dedupeStrings(items.filter(Boolean)))
      .catch([]),
  )
  .transform((record) => normalizeAuthorAliases(record))
  .catch({});

function dedupeStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const clean = item.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
  }
  return result;
}

function normalizeAuthorAliases(raw: Record<string, readonly string[]>): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const [key, aliases] of Object.entries(raw)) {
    const canonical = key.trim();
    if (!canonical) continue;
    const cleanAliases = dedupeStrings(aliases);
    if (cleanAliases.length > 0) {
      result[canonical] = cleanAliases;
    }
  }
  return result;
}

/**
 * Repo-level `.git-pulse.json` schema. Deliberately excludes AI provider
 * settings and API keys so secrets are never read from a tracked repository.
 */
export const repoConfigSchema = z.object({
  defaultBranch: defaultBranchSchema.optional(),
  ignorePaths: ignorePathsSchema.optional(),
  authorAliases: authorAliasesSchema.optional(),
});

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
  defaultBranch: defaultBranchSchema.optional(),
  ignorePaths: ignorePathsSchema.optional(),
  authorAliases: authorAliasesSchema.optional(),
});

export function defaultRepoConfig(): RepoConfig {
  return {
    ignorePaths: [],
    authorAliases: {},
  };
}

export function defaultConfig(): PulseConfig {
  return {
    provider: 'ollama',
    model: DEFAULT_MODELS.ollama,
    ollamaBaseUrl: DEFAULT_OLLAMA_BASE_URL,
    apiKeys: {},
    ignorePaths: [],
    authorAliases: {},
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

/** Normalize untrusted repo-level JSON. Drops any AI/secret fields. */
export function normalizeRepoConfig(raw: unknown): RepoConfig {
  const parsed = repoConfigSchema.safeParse(raw);
  if (!parsed.success) return defaultRepoConfig();

  const config = defaultRepoConfig();
  if (parsed.data.defaultBranch) config.defaultBranch = parsed.data.defaultBranch;
  config.ignorePaths = parsed.data.ignorePaths ?? [];
  config.authorAliases = parsed.data.authorAliases ?? {};
  return config;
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

  if (parsed.data.defaultBranch) config.defaultBranch = parsed.data.defaultBranch;
  config.ignorePaths = parsed.data.ignorePaths ?? [];
  config.authorAliases = parsed.data.authorAliases ?? {};

  return config;
}

export interface LoadedConfig {
  config: PulseConfig;
  path: string;
  exists: boolean;
  error?: string;
}

export interface LoadedRepoConfig {
  config: RepoConfig;
  path: string;
  exists: boolean;
  error?: string;
}

export interface EffectiveConfig extends LoadedConfig {
  repoPath?: string;
  repoExists: boolean;
  repoError?: string;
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

export function loadRepoConfig(repoRoot: string): LoadedRepoConfig {
  const path = join(repoRoot, REPO_CONFIG_FILENAME);
  if (!existsSync(path)) {
    return { config: defaultRepoConfig(), path, exists: false };
  }

  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    return { config: normalizeRepoConfig(parsed), path, exists: true };
  } catch (error) {
    return {
      config: defaultRepoConfig(),
      path,
      exists: true,
      error: `Could not read ${REPO_CONFIG_FILENAME}: ${(error as Error).message}`,
    };
  }
}

function mergeAuthorAliases(
  base: Record<string, string[]>,
  override: Record<string, string[]>,
): Record<string, string[]> {
  const merged: Record<string, string[]> = {};
  const canonicalByLower = new Map<string, string>();

  for (const [key, aliases] of Object.entries(base)) {
    canonicalByLower.set(key.toLowerCase(), key);
    merged[key] = [...aliases];
  }

  for (const [key, aliases] of Object.entries(override)) {
    const existingKey = canonicalByLower.get(key.toLowerCase());
    if (existingKey) {
      merged[existingKey] = dedupeStrings([...merged[existingKey], ...aliases]);
    } else {
      canonicalByLower.set(key.toLowerCase(), key);
      merged[key] = [...aliases];
    }
  }

  return merged;
}

/**
 * Load global config and merge optional per-repo `.git-pulse.json` settings
 * (`defaultBranch`, `ignorePaths`, `authorAliases`). Secrets remain global-only.
 */
export function loadEffectiveConfig(
  repoRoot?: string,
  globalPath = configFilePath(),
  env: NodeJS.ProcessEnv = process.env,
): EffectiveConfig {
  const globalLoaded = loadConfig(globalPath, env);
  if (!repoRoot) {
    return { ...globalLoaded, repoExists: false };
  }

  const repoLoaded = loadRepoConfig(repoRoot);
  if (!repoLoaded.exists || repoLoaded.error) {
    return {
      ...globalLoaded,
      repoPath: repoLoaded.path,
      repoExists: repoLoaded.exists,
      ...(repoLoaded.error ? { repoError: repoLoaded.error } : {}),
    };
  }

  const merged: PulseConfig = {
    ...globalLoaded.config,
    defaultBranch: repoLoaded.config.defaultBranch ?? globalLoaded.config.defaultBranch,
    ignorePaths: dedupeStrings([
      ...globalLoaded.config.ignorePaths,
      ...repoLoaded.config.ignorePaths,
    ]),
    authorAliases: mergeAuthorAliases(
      globalLoaded.config.authorAliases,
      repoLoaded.config.authorAliases,
    ),
  };

  return {
    ...globalLoaded,
    config: merged,
    repoPath: repoLoaded.path,
    repoExists: true,
  };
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

export type ConfigKey =
  | 'provider'
  | 'model'
  | 'api-key'
  | 'ollama-url'
  | 'base-url'
  | 'default-branch'
  | 'ignore-paths'
  | 'author-alias';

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
    case 'default-branch':
      if (!clean) throw new Error('The default branch name is empty.');
      next.defaultBranch = clean;
      return next;
    case 'ignore-paths':
      next.ignorePaths = dedupeStrings(
        clean
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      );
      return next;
    case 'author-alias': {
      const eqIndex = clean.indexOf('=');
      if (eqIndex <= 0) {
        throw new Error(
          'Expected format "canonical=alias1,alias2" (for example "ada@work.com=ada@home.com").',
        );
      }
      const canonical = clean.slice(0, eqIndex).trim();
      const aliases = dedupeStrings(
        clean
          .slice(eqIndex + 1)
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      );
      if (!canonical || aliases.length === 0) {
        throw new Error('Provide a canonical identity and at least one alias.');
      }
      next.authorAliases = {
        ...next.authorAliases,
        [canonical]: aliases,
      };
      return next;
    }
    default:
      throw new Error(
        `Unknown config key "${key}". Use provider, model, api-key, ollama-url, default-branch, ignore-paths or author-alias.`,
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
  if (key === 'default-branch') {
    delete next.defaultBranch;
    return next;
  }
  if (key === 'ignore-paths') {
    next.ignorePaths = [];
    return next;
  }
  if (key === 'author-aliases' || key === 'author-alias') {
    next.authorAliases = {};
    return next;
  }
  throw new Error(
    `Cannot unset "${key}". Supported keys: api-key, model, default-branch, ignore-paths, author-aliases.`,
  );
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
  repoPath?: string | null;
  provider: ProviderName;
  model: string;
  ollamaBaseUrl: string;
  defaultBranch: string | null;
  ignorePaths: string[];
  authorAliases: Record<string, string[]>;
  apiKeys: Partial<Record<ProviderName, { configured: boolean; source: ApiKeySource }>>;
}

/** A view that cannot leak a key, for both human and JSON output. */
export function safeConfigView(
  loaded: LoadedConfig | EffectiveConfig,
  env: NodeJS.ProcessEnv = process.env,
): SafeConfigView {
  const apiKeys: SafeConfigView['apiKeys'] = {};
  for (const provider of PROVIDERS) {
    if (provider === 'ollama') continue;
    const { source } = apiKeyFor(loaded.config, provider, env);
    apiKeys[provider] = { configured: source !== null, source };
  }

  const repoPath = 'repoExists' in loaded && loaded.repoExists ? (loaded.repoPath ?? null) : undefined;

  return {
    path: loaded.path,
    ...(repoPath !== undefined ? { repoPath } : {}),
    provider: loaded.config.provider,
    model: loaded.config.model,
    ollamaBaseUrl: ollamaBaseUrl(loaded.config, env),
    defaultBranch: loaded.config.defaultBranch ?? null,
    ignorePaths: loaded.config.ignorePaths,
    authorAliases: loaded.config.authorAliases,
    apiKeys,
  };
}
