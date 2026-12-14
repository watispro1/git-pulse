import type { generateText as generateTextFn } from 'ai';
import type { ProviderName } from '../git/types.js';
import { AIUnavailableError } from './errors.js';
import { stripCodeFence } from './text.js';
import {
  apiKeyFor,
  DEFAULT_MODELS,
  isProvider,
  KEY_ENV_VARS,
  ollamaBaseUrl,
  type PulseConfig,
} from '../config/config.js';

export { AIUnavailableError } from './errors.js';

export interface AISettings {
  provider: ProviderName;
  model: string;
  apiKey?: string;
  baseUrl?: string;
}

export interface AIOverride {
  provider?: string;
  model?: string;
}

/**
 * Resolve provider, model and key. Env vars win over the config file.
 * GIT_PULSE_PROVIDER and GIT_PULSE_MODEL allow a one-off switch.
 */
export function resolveAISettings(
  config: PulseConfig,
  override: AIOverride = {},
  env: NodeJS.ProcessEnv = process.env,
): AISettings {
  const providerCandidate = override.provider ?? env.GIT_PULSE_PROVIDER ?? config.provider;
  if (!isProvider(providerCandidate)) {
    throw new AIUnavailableError(
      `Unknown AI provider "${providerCandidate}". Choose ollama, openai, anthropic or google.`,
    );
  }

  const model =
    override.model ??
    env.GIT_PULSE_MODEL ??
    (providerCandidate === config.provider ? config.model : DEFAULT_MODELS[providerCandidate]);

  const { key } = apiKeyFor(config, providerCandidate, env);
  const settings: AISettings = {
    provider: providerCandidate,
    model: model || DEFAULT_MODELS[providerCandidate],
  };

  if (providerCandidate === 'ollama') settings.baseUrl = ollamaBaseUrl(config, env);
  else if (key) settings.apiKey = key;

  return settings;
}

function providerEnvName(provider: ProviderName): string | null {
  return provider === 'ollama' ? null : KEY_ENV_VARS[provider];
}

/**
 * Users set OLLAMA_BASE_URL to the host root (http://host:11434). The Vercel
 * provider expects the API root (http://host:11434/api). Accept both forms.
 */
function ollamaEndpoints(baseUrl?: string): { root: string; api: string } {
  const trimmed = (baseUrl ?? 'http://localhost:11434').trim().replace(/\/+$/, '');
  const root = trimmed.endsWith('/api') ? trimmed.slice(0, -4) : trimmed;
  const safeRoot = root || 'http://localhost:11434';
  return { root: safeRoot, api: `${safeRoot}/api` };
}

/**
 * Fail fast with a useful message before a request is sent. Cloud providers
 * need a key; Ollama needs a running server.
 */
export async function assertAIAvailable(
  settings: AISettings,
  timeoutMs = 2000,
): Promise<void> {
  if (settings.provider === 'ollama') {
    const url = `${ollamaEndpoints(settings.baseUrl).root}/api/tags`;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch {
      throw new AIUnavailableError(
        `Ollama is not running at ${settings.baseUrl}.`,
        'Start it with `ollama serve`, then pull a model: `ollama pull llama3.2`.',
      );
    }
    return;
  }

  if (!settings.apiKey) {
    const envName = providerEnvName(settings.provider);
    throw new AIUnavailableError(
      `No API key for ${settings.provider}.`,
      `Set ${envName} or run \`git-pulse config set api-key\`.`,
    );
  }
}

async function loadOptionalPackage(name: string): Promise<Record<string, unknown>> {
  try {
    return (await import(/* webpackIgnore: true */ name)) as Record<string, unknown>;
  } catch {
    throw new AIUnavailableError(
      `The ${name} package is not installed.`,
      `Run \`npm install -g @watispro1/gitpulse\` again, or \`npm install ${name}\` next to the CLI.`,
    );
  }
}

async function createModel(settings: AISettings): Promise<unknown> {
  switch (settings.provider) {
    case 'openai': {
      const mod = await loadOptionalPackage('@ai-sdk/openai');
      const create = mod.createOpenAI as (options: { apiKey: string }) => {
        chat: (model: string) => unknown;
      };
      return create({ apiKey: settings.apiKey ?? '' }).chat(settings.model);
    }
    case 'anthropic': {
      const mod = await loadOptionalPackage('@ai-sdk/anthropic');
      const create = mod.createAnthropic as (options: { apiKey: string }) => (model: string) => unknown;
      return create({ apiKey: settings.apiKey ?? '' })(settings.model);
    }
    case 'google': {
      const mod = await loadOptionalPackage('@ai-sdk/google');
      const create = mod.createGoogleGenerativeAI as (options: {
        apiKey: string;
      }) => (model: string) => unknown;
      return create({ apiKey: settings.apiKey ?? '' })(settings.model);
    }
    case 'ollama': {
      const mod = await loadOptionalPackage('ollama-ai-provider-v2');
      const create = mod.createOllama as (options: { baseURL: string }) => (model: string) => unknown;
      return create({ baseURL: ollamaEndpoints(settings.baseUrl).api })(settings.model);
    }
  }
}

/** Generate text. Throws AIUnavailableError on any failure. */
export async function generateCompletion(
  settings: AISettings,
  prompt: string,
): Promise<string> {
  const model = await createModel(settings);

  try {
    const { generateText } = await import('ai');
    const result = await generateText({
      // The provider model types are only available when the optional package
      // is installed, so the abstraction keeps this boundary loose.
      model: model as Parameters<typeof generateTextFn>[0]['model'],
      prompt,
      temperature: 0.2,
      maxOutputTokens: 900,
      abortSignal: AbortSignal.timeout(45_000),
    });

    const text = stripCodeFence(result.text ?? '');
    if (!text) throw new AIUnavailableError('The AI provider returned an empty answer.');
    return text;
  } catch (error) {
    if (error instanceof AIUnavailableError) throw error;

    let message = error instanceof Error ? error.message : String(error);
    if (settings.apiKey) message = message.split(settings.apiKey).join('[redacted]');
    // Providers sometimes echo a masked key. Remove any key-like fragment.
    message = message
      .replace(/sk-[A-Za-z0-9*_-]{6,}/g, '[redacted]')
      .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted]')
      .split('\n')[0]
      .slice(0, 280);

    throw new AIUnavailableError(
      `The AI request failed (${settings.provider}/${settings.model}): ${message}`,
    );
  }
}
