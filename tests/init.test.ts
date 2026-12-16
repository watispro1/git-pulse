import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildInitialConfig, writeInitialConfig } from '../src/config/init.js';
import { runInit } from '../src/cli/init.js';

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'git-pulse-init-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('config init', () => {
  it('builds a config from flags and resets the model with the provider', () => {
    const defaults = buildInitialConfig();
    expect(defaults.provider).toBe('ollama');
    expect(defaults.model).toBe('llama3.2');

    const anthropic = buildInitialConfig({ provider: 'anthropic' });
    expect(anthropic.provider).toBe('anthropic');
    expect(anthropic.model).toBe('claude-sonnet-4-5');

    const custom = buildInitialConfig({
      provider: 'openai',
      model: 'gpt-4o',
      ollamaUrl: 'http://box:11434/',
    });
    expect(custom.model).toBe('gpt-4o');
    expect(custom.ollamaBaseUrl).toBe('http://box:11434');
  });

  it('creates a config file once and leaves it alone without force', () => {
    const path = join(tempDir(), 'config.json');

    const first = writeInitialConfig({ provider: 'openai', model: 'gpt-4o-mini' }, { path });
    expect(first.action).toBe('created');
    const firstData = JSON.parse(readFileSync(path, 'utf8')) as {
      provider: string;
      model: string;
      apiKeys: Record<string, string>;
    };
    expect(firstData.provider).toBe('openai');
    expect(firstData.model).toBe('gpt-4o-mini');
    expect(firstData.apiKeys).toEqual({});

    const second = writeInitialConfig({ provider: 'anthropic' }, { path });
    expect(second.action).toBe('exists');
    expect(second.config.provider).toBe('openai');
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(firstData);

    const forced = writeInitialConfig({ provider: 'anthropic' }, { path, force: true });
    expect(forced.action).toBe('created');
    expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ provider: 'anthropic' });
  });

  it('rejects an unknown provider', () => {
    expect(() => buildInitialConfig({ provider: 'nope' })).toThrow(/Unknown provider/);
  });

  it('prints clean JSON without API keys and does not overwrite by default', async () => {
    const path = join(tempDir(), 'config.json');
    const previous = process.env.GIT_PULSE_CONFIG;
    process.env.GIT_PULSE_CONFIG = path;

    const originalWrite = process.stdout.write;
    let output = '';
    process.stdout.write = ((chunk: string | Uint8Array) => {
      output += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString();
      return true;
    }) as typeof process.stdout.write;

    try {
      await runInit({ provider: 'openai', model: 'gpt-4o-mini', json: true });
      const created = JSON.parse(output) as {
        command: string;
        action: string;
        path: string;
        provider: string;
        model: string;
        apiKeys: Record<string, { configured: boolean; source: string | null }>;
      };
      expect(created.command).toBe('init');
      expect(created.action).toBe('created');
      expect(created.path).toBe(path);
      expect(created.provider).toBe('openai');
      expect(created.model).toBe('gpt-4o-mini');
      expect(created.apiKeys.openai).toEqual({ configured: false, source: null });
      expect(output).not.toContain('sk-');

      output = '';
      await runInit({ provider: 'anthropic', json: true });
      const exists = JSON.parse(output) as { action: string; provider: string };
      expect(exists.action).toBe('exists');
      expect(exists.provider).toBe('openai');
    } finally {
      process.stdout.write = originalWrite;
      if (previous === undefined) delete process.env.GIT_PULSE_CONFIG;
      else process.env.GIT_PULSE_CONFIG = previous;
    }
  });
});
