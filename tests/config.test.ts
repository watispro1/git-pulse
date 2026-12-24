import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  apiKeyFor,
  applyConfigValue,
  clearConfigValue,
  configFileSchema,
  configFilePath,
  DEFAULT_MODELS,
  defaultConfig,
  loadConfig,
  loadEffectiveConfig,
  loadRepoConfig,
  normalizeConfig,
  ollamaBaseUrl,
  safeConfigView,
  saveConfig,
} from '../src/config/config.js';

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'git-pulse-config-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('config paths', () => {
  it('honours GIT_PULSE_CONFIG and XDG_CONFIG_HOME', () => {
    expect(configFilePath({ GIT_PULSE_CONFIG: '/tmp/pulse.json' })).toBe('/tmp/pulse.json');
    expect(configFilePath({ XDG_CONFIG_HOME: '/tmp/xdg' })).toBe(
      join('/tmp/xdg', 'git-pulse', 'config.json'),
    );
  });
});

describe('normalizeConfig', () => {
  it('returns defaults for empty or broken input', () => {
    expect(normalizeConfig(null)).toEqual(defaultConfig());
    expect(normalizeConfig('nope')).toEqual(defaultConfig());
    expect(normalizeConfig({ provider: 'nope', model: '' })).toEqual(defaultConfig());
  });

  it('keeps valid values and drops unknown fields', () => {
    const config = normalizeConfig({
      provider: 'openai',
      model: 'gpt-4.1-mini',
      apiKeys: { openai: 'sk-secret', nope: 'x' },
      extra: true,
    });
    expect(config.provider).toBe('openai');
    expect(config.model).toBe('gpt-4.1-mini');
    expect(config.apiKeys.openai).toBe('sk-secret');
    expect(config.apiKeys.anthropic).toBeUndefined();
  });
});

describe('applyConfigValue', () => {
  it('resets the model when the provider changes', () => {
    const config = applyConfigValue(defaultConfig(), 'provider', 'anthropic');
    expect(config.provider).toBe('anthropic');
    expect(config.model).toBe(DEFAULT_MODELS.anthropic);
  });

  it('sets a model, key and Ollama URL', () => {
    let config = applyConfigValue(defaultConfig(), 'model', '  llama3.1  ');
    expect(config.model).toBe('llama3.1');

    config = applyConfigValue(config, 'ollama-url', 'http://192.168.1.5:11434/');
    expect(config.ollamaBaseUrl).toBe('http://192.168.1.5:11434');

    config = applyConfigValue(config, 'api-key', 'secret-key');
    expect(config.apiKeys.ollama).toBe('secret-key');
  });

  it('rejects bad values', () => {
    expect(() => applyConfigValue(defaultConfig(), 'provider', 'nope')).toThrow(/Unknown provider/);
    expect(() => applyConfigValue(defaultConfig(), 'model', '  ')).toThrow(/empty/);
    expect(() => applyConfigValue(defaultConfig(), 'ollama-url', 'localhost')).toThrow(/http/);
    expect(() => applyConfigValue(defaultConfig(), 'wat', 'x')).toThrow(/Unknown config key/);
  });

  it('clears a key for the active provider and resets a model', () => {
    let config = applyConfigValue(defaultConfig(), 'api-key', 'secret');
    config = clearConfigValue(config, 'api-key');
    expect(config.apiKeys.ollama).toBeUndefined();

    config = applyConfigValue(config, 'model', 'custom');
    config = clearConfigValue(config, 'model');
    expect(config.model).toBe(DEFAULT_MODELS.ollama);
    expect(() => clearConfigValue(config, 'provider')).toThrow(/Cannot unset/);
  });
});

describe('key resolution', () => {
  it('prefers env keys and never exposes them in the safe view', () => {
    const config = applyConfigValue(defaultConfig(), 'provider', 'openai');
    config.apiKeys.openai = 'from-config';

    const fromEnv = apiKeyFor(config, 'openai', { OPENAI_API_KEY: 'from-env' });
    expect(fromEnv).toEqual({ key: 'from-env', source: 'env' });

    const view = safeConfigView({ config, path: '/tmp/config.json', exists: true }, {
      OPENAI_API_KEY: 'from-env',
    });
    expect(view.apiKeys.openai).toEqual({ configured: true, source: 'env' });
    expect(JSON.stringify(view)).not.toContain('from-env');
    expect(JSON.stringify(view)).not.toContain('from-config');

    const withoutEnv = safeConfigView({ config, path: '/tmp/config.json', exists: true }, {});
    expect(withoutEnv.apiKeys.openai).toEqual({ configured: true, source: 'config' });
  });

  it('reads the Ollama URL from the environment', () => {
    expect(ollamaBaseUrl(defaultConfig(), { OLLAMA_BASE_URL: 'http://box:11434/' })).toBe(
      'http://box:11434',
    );
    expect(ollamaBaseUrl(defaultConfig(), {})).toBe('http://localhost:11434');
  });
});

describe('saveConfig and loadConfig', () => {
  it('writes a 600 file, reads it back and hides the key from the safe view', () => {
    const path = join(tempDir(), 'nested', 'config.json');
    let config = applyConfigValue(defaultConfig(), 'provider', 'openai');
    config = applyConfigValue(config, 'api-key', 'sk-super-secret');
    saveConfig(config, path);

    const raw = readFileSync(path, 'utf8');
    expect(raw).toContain('sk-super-secret');
    if (process.platform !== 'win32') {
      expect(statSync(path).mode & 0o777).toBe(0o600);
    }

    const loaded = loadConfig(path, {});
    expect(loaded.exists).toBe(true);
    expect(loaded.config.provider).toBe('openai');
    expect(loaded.config.apiKeys.openai).toBe('sk-super-secret');
    expect(JSON.stringify(safeConfigView(loaded, {}))).not.toContain('sk-super-secret');
  });

  it('falls back to defaults for a missing file or broken JSON', () => {
    const missing = loadConfig(join(tempDir(), 'none.json'), {});
    expect(missing.exists).toBe(false);
    expect(missing.config).toEqual(defaultConfig());

    const path = join(tempDir(), 'bad.json');
    saveConfig(defaultConfig(), path);
    const broken = join(tempDir(), 'broken.json');
    writeFileSync(broken, '{nope');
    const loaded = loadConfig(broken, {});
    expect(loaded.exists).toBe(true);
    expect(loaded.error).toMatch(/Could not read config/);
    expect(loaded.config).toEqual(defaultConfig());
  });
});

describe('Zod config validation', () => {
  it('falls back per field instead of discarding the whole file', () => {
    const parsed = configFileSchema.safeParse({
      provider: 'openai',
      model: 42,
      ollamaBaseUrl: 'ftp://example.com',
      apiKeys: { openai: 'good-key', anthropic: 42 },
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.provider).toBe('openai');
    expect(parsed.data.model).toBe('');
    expect(parsed.data.ollamaBaseUrl).toBe('');
    expect(parsed.data.apiKeys.openai).toBe('good-key');
    expect(parsed.data.apiKeys.anthropic).toBe('');
  });

  it('normalises invalid fields to defaults and keeps valid neighbours', () => {
    const config = normalizeConfig({
      provider: 'openai',
      model: 42,
      ollamaBaseUrl: 'ftp://bad',
      apiKeys: { openai: 'sk-good', anthropic: 42 },
    });

    expect(config.provider).toBe('openai');
    expect(config.model).toBe(DEFAULT_MODELS.openai);
    expect(config.ollamaBaseUrl).toBe('http://localhost:11434');
    expect(config.apiKeys.openai).toBe('sk-good');
    expect(config.apiKeys.anthropic).toBeUndefined();
  });

  it('rejects non-object JSON', () => {
    expect(configFileSchema.safeParse(null).success).toBe(false);
    expect(configFileSchema.safeParse([]).success).toBe(false);
    expect(normalizeConfig([1, 2, 3])).toEqual(defaultConfig());
  });
});

describe('optional config surface & per-repo .git-pulse.json', () => {
  it('supports setting and unsetting default-branch, ignore-paths, and author-alias', () => {
    let config = defaultConfig();
    expect(config.defaultBranch).toBeUndefined();
    expect(config.ignorePaths).toEqual([]);
    expect(config.authorAliases).toEqual({});

    config = applyConfigValue(config, 'default-branch', '  develop  ');
    expect(config.defaultBranch).toBe('develop');

    config = applyConfigValue(config, 'ignore-paths', 'dist/, *.lock, dist/');
    expect(config.ignorePaths).toEqual(['dist/', '*.lock']);

    config = applyConfigValue(config, 'author-alias', 'ada@work.com=ada@home.com,Ada L.');
    expect(config.authorAliases).toEqual({
      'ada@work.com': ['ada@home.com', 'Ada L.'],
    });

    config = clearConfigValue(config, 'default-branch');
    expect(config.defaultBranch).toBeUndefined();

    config = clearConfigValue(config, 'ignore-paths');
    expect(config.ignorePaths).toEqual([]);

    config = clearConfigValue(config, 'author-aliases');
    expect(config.authorAliases).toEqual({});
  });

  it('rejects malformed author-alias or empty default-branch', () => {
    expect(() => applyConfigValue(defaultConfig(), 'default-branch', '   ')).toThrow(/empty/i);
    expect(() => applyConfigValue(defaultConfig(), 'author-alias', 'missing-equals')).toThrow(
      /canonical=alias/i,
    );
    expect(() => applyConfigValue(defaultConfig(), 'author-alias', 'ada@x.com=')).toThrow(
      /at least one alias/i,
    );
  });

  it('merges global config with optional .git-pulse.json and ignores secrets in repo config', () => {
    const dir = tempDir();
    const globalPath = join(dir, 'global.json');
    const repoRoot = join(dir, 'repo');
    writeFileSync(
      globalPath,
      JSON.stringify({
        provider: 'openai',
        model: 'gpt-4o-mini',
        apiKeys: { openai: 'sk-global' },
        defaultBranch: 'main',
        ignorePaths: ['*.snap'],
        authorAliases: {
          'ada@work.com': ['ada@personal.com'],
        },
      }),
    );

    const repoConfigPath = join(repoRoot, '.git-pulse.json');
    saveConfig(defaultConfig(), join(repoRoot, 'placeholder.json'));
    writeFileSync(
      repoConfigPath,
      JSON.stringify({
        provider: 'anthropic',
        apiKeys: { openai: 'sk-evil-repo-key', anthropic: 'sk-evil' },
        defaultBranch: 'develop',
        ignorePaths: ['generated/', '*.snap'],
        authorAliases: {
          'ada@work.com': ['ada@users.noreply.github.com'],
          'bob@work.com': ['bob@old.com'],
        },
      }),
    );

    const repoLoaded = loadRepoConfig(repoRoot);
    expect(repoLoaded.exists).toBe(true);
    expect(repoLoaded.config.defaultBranch).toBe('develop');

    const effective = loadEffectiveConfig(repoRoot, globalPath, {});
    expect(effective.repoExists).toBe(true);
    expect(effective.config.provider).toBe('openai');
    expect(effective.config.apiKeys.openai).toBe('sk-global');
    expect(effective.config.apiKeys.anthropic).toBeUndefined();
    expect(effective.config.defaultBranch).toBe('develop');
    expect(effective.config.ignorePaths).toEqual(['*.snap', 'generated/']);
    expect(effective.config.authorAliases).toEqual({
      'ada@work.com': ['ada@personal.com', 'ada@users.noreply.github.com'],
      'bob@work.com': ['bob@old.com'],
    });

    const view = safeConfigView(effective, {});
    expect(view.defaultBranch).toBe('develop');
    expect(view.ignorePaths).toEqual(['*.snap', 'generated/']);
    expect(view.authorAliases['ada@work.com']).toContain('ada@users.noreply.github.com');
  });

  it('handles broken .git-pulse.json gracefully without breaking global config', () => {
    const dir = tempDir();
    const globalPath = join(dir, 'global.json');
    writeFileSync(globalPath, JSON.stringify({ defaultBranch: 'trunk' }));
    writeFileSync(join(dir, '.git-pulse.json'), '{broken json');

    const effective = loadEffectiveConfig(dir, globalPath, {});
    expect(effective.repoExists).toBe(true);
    expect(effective.repoError).toMatch(/Could not read/);
    expect(effective.config.defaultBranch).toBe('trunk');
  });
});
