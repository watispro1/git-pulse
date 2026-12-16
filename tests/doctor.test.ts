import { describe, expect, it } from 'vitest';
import {
  checkClipboard,
  checkConfig,
  checkGitAvailable,
  checkNodeVersion,
  checkProvider,
  checkProviderPackage,
  checkRepository,
  collectDoctorChecks,
  summarizeDoctorChecks,
} from '../src/doctor/checks.js';
import { defaultConfig, type LoadedConfig } from '../src/config/config.js';
import type { GitRunner } from '../src/doctor/checks.js';

function loaded(overrides: Partial<LoadedConfig> = {}): LoadedConfig {
  return {
    config: defaultConfig(),
    path: '/tmp/git-pulse/config.json',
    exists: true,
    ...overrides,
  };
}

function fakeGit(replies: Record<string, string | null>): GitRunner {
  return (args) => replies[args.join(' ')] ?? null;
}

describe('doctor checks', () => {
  it('checks the Node.js engine version', () => {
    expect(checkNodeVersion('20.12.0').status).toBe('ok');
    expect(checkNodeVersion('20.11.9').status).toBe('fail');
    expect(checkNodeVersion('22.0.0').status).toBe('ok');
    expect(checkNodeVersion('not-a-version').status).toBe('fail');
  });

  it('checks whether git is available', () => {
    const ok = checkGitAvailable(() => 'git version 2.43.0');
    expect(ok.status).toBe('ok');
    expect(ok.detail).toContain('git version 2.43.0');

    const missing = checkGitAvailable(() => null);
    expect(missing.status).toBe('fail');
  });

  it('reports a clean repository, a dirty repository and a non-repository', () => {
    const baseReplies = {
      'rev-parse --is-inside-work-tree': 'true',
      'rev-parse --show-toplevel': '/tmp/repo',
      'symbolic-ref --short HEAD': 'main',
      'rev-parse --short HEAD': 'abc1234',
      'status --porcelain': '',
    };

    const clean = checkRepository({ runGit: fakeGit(baseReplies) });
    expect(clean.status).toBe('ok');
    expect(clean.detail).toContain('branch main');
    expect(clean.detail).toContain('working tree is clean');

    const dirty = checkRepository({
      runGit: fakeGit({ ...baseReplies, 'status --porcelain': ' M README.md' }),
    });
    expect(dirty.status).toBe('warn');
    expect(dirty.detail).toContain('not clean');

    const detached = checkRepository({
      runGit: fakeGit({
        ...baseReplies,
        'symbolic-ref --short HEAD': null,
      }),
    });
    expect(detached.detail).toContain('detached at abc1234');

    const outside = checkRepository({
      runGit: fakeGit({ 'rev-parse --is-inside-work-tree': 'false' }),
    });
    expect(outside.status).toBe('warn');
    expect(outside.detail).toContain('Not inside a Git repository');
  });

  it('reports config presence, errors and missing files', () => {
    expect(checkConfig(loaded()).status).toBe('ok');
    expect(checkConfig(loaded({ exists: false })).status).toBe('warn');
    const broken = checkConfig(
      loaded({ error: 'prefix sk-secret-key is not valid JSON' }),
    );
    expect(broken.status).toBe('fail');
    expect(broken.detail).not.toContain('sk-secret-key');
  });

  it('checks provider readiness without printing API keys', () => {
    const config = defaultConfig();
    config.provider = 'openai';
    config.model = 'gpt-4o-mini';

    const missing = checkProvider(config, {});
    expect(missing.status).toBe('warn');

    const env = { OPENAI_API_KEY: 'sk-test-secret-value' };
    const ok = checkProvider(config, env);
    expect(ok.status).toBe('ok');
    expect(ok.detail).toContain('environment');
    expect(ok.detail).not.toContain('sk-test-secret-value');

    const ollama = checkProvider(defaultConfig(), {});
    expect(ollama.status).toBe('ok');
    expect(ollama.detail).toContain('not contacted');
  });

  it('checks optional provider packages', () => {
    expect(checkProviderPackage('openai', () => true).status).toBe('ok');
    const missing = checkProviderPackage('openai', () => false);
    expect(missing.status).toBe('warn');
    expect(missing.detail).toContain('@ai-sdk/openai');
  });

  it('checks the clipboard helper only on Linux', () => {
    expect(checkClipboard('darwin').status).toBe('ok');
    expect(checkClipboard('linux', {}, (command) => command === 'xclip').status).toBe('ok');
    const missing = checkClipboard('linux', {}, () => false);
    expect(missing.status).toBe('warn');
    expect(missing.hint).toContain('xclip');
  });

  it('collects checks and summarizes their status', () => {
    const runGit = fakeGit({
      '--version': 'git version 2.43.0',
      'rev-parse --is-inside-work-tree': 'true',
      'rev-parse --show-toplevel': '/tmp/repo',
      'symbolic-ref --short HEAD': 'main',
      'rev-parse --short HEAD': 'abc1234',
      'status --porcelain': '',
    });

    const checks = collectDoctorChecks({
      cwd: '/tmp/repo',
      platform: 'darwin',
      env: {},
      nodeVersion: '22.0.0',
      loadedConfig: loaded(),
      runGit,
      packageAvailable: () => true,
    });

    expect(checks.map((check) => check.name)).toEqual([
      'node',
      'git',
      'repository',
      'config',
      'ai-provider',
      'ai-package',
      'clipboard',
    ]);
    const summary = summarizeDoctorChecks(checks);
    expect(summary).toEqual({ ok: 7, warn: 0, fail: 0 });
  });
});
