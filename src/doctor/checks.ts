import { execFileSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, join } from 'node:path';
import {
  apiKeyFor,
  configFilePath,
  KEY_ENV_VARS,
  loadConfig,
  ollamaBaseUrl,
  type LoadedConfig,
  type PulseConfig,
} from '../config/config.js';
import type { ProviderName } from '../git/types.js';

export type CheckStatus = 'ok' | 'warn' | 'fail';

export interface DoctorCheck {
  name: string;
  status: CheckStatus;
  detail: string;
  hint?: string;
}

export interface DoctorSummary {
  ok: number;
  warn: number;
  fail: number;
}

export type GitRunner = (args: string[], cwd: string) => string | null;

export interface DoctorContext {
  cwd?: string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  nodeVersion?: string;
  loadedConfig?: LoadedConfig;
  runGit?: GitRunner;
  hasCommand?: (command: string) => boolean;
  packageAvailable?: (name: string) => boolean;
}

const PROVIDER_PACKAGES: Record<ProviderName, string> = {
  ollama: 'ollama-ai-provider-v2',
  openai: '@ai-sdk/openai',
  anthropic: '@ai-sdk/anthropic',
  google: '@ai-sdk/google',
};

function defaultRunGit(args: string[], cwd: string): string | null {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2500,
    }).trim();
  } catch {
    return null;
  }
}

function defaultPackageAvailable(name: string): boolean {
  try {
    const require = createRequire(import.meta.url);
    require.resolve(name);
    return true;
  } catch {
    return false;
  }
}

/** Check a command on PATH without spawning a shell. */
export function commandOnPath(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const pathValue = env.PATH ?? env.Path ?? '';
  const extensions =
    platform === 'win32' && command.includes('.') === false
      ? (env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';')
      : [''];

  for (const directory of pathValue.split(delimiter)) {
    if (!directory) continue;
    for (const extension of extensions) {
      const candidate = join(directory, `${command}${extension}`);
      try {
        accessSync(candidate, constants.X_OK);
        return true;
      } catch {
        // Keep looking in the next PATH entry.
      }
    }
  }
  return false;
}

export function checkNodeVersion(version: string = process.versions.node): DoctorCheck {
  const match = /^v?(\d+)\.(\d+)/.exec(version);
  if (!match) {
    return {
      name: 'node',
      status: 'fail',
      detail: `Cannot read Node.js version "${version}".`,
      hint: 'Install Node.js 20.12 or newer.',
    };
  }

  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const ok = major > 20 || (major === 20 && minor >= 12);
  return {
    name: 'node',
    status: ok ? 'ok' : 'fail',
    detail: ok ? `Node.js ${version} is supported.` : `Node.js ${version} is too old.`,
    ...(ok ? {} : { hint: 'Install Node.js 20.12 or newer.' }),
  };
}

export function checkGitAvailable(runGit: GitRunner = defaultRunGit): DoctorCheck {
  const output = runGit(['--version'], process.cwd());
  if (!output) {
    return {
      name: 'git',
      status: 'fail',
      detail: 'Git is not available on PATH.',
      hint: 'Install Git 2.23 or newer and try again.',
    };
  }

  return {
    name: 'git',
    status: 'ok',
    detail: `${output} is available.`,
  };
}

export function checkRepository(
  context: Pick<DoctorContext, 'cwd' | 'runGit'> = {},
): DoctorCheck {
  const cwd = context.cwd ?? process.cwd();
  const runGit = context.runGit ?? defaultRunGit;
  const inside = runGit(['rev-parse', '--is-inside-work-tree'], cwd);

  if (inside !== 'true') {
    return {
      name: 'repository',
      status: 'warn',
      detail: 'Not inside a Git repository.',
      hint: 'Run git-pulse doctor inside a repository, or start one with git init.',
    };
  }

  const root = runGit(['rev-parse', '--show-toplevel'], cwd) ?? cwd;
  const branch = runGit(['symbolic-ref', '--short', 'HEAD'], cwd);
  const head = runGit(['rev-parse', '--short', 'HEAD'], cwd);

  if (!head) {
    return {
      name: 'repository',
      status: 'ok',
      detail: `Git repository at ${root} (no commits yet).`,
    };
  }

  const location = branch ? `branch ${branch}` : `detached at ${head}`;
  const status = runGit(['status', '--porcelain'], cwd);
  if (status === null) {
    return {
      name: 'repository',
      status: 'warn',
      detail: `Git repository at ${root} · ${location} · status could not be read.`,
      hint: 'Check that Git can read the repository without errors.',
    };
  }

  const dirty = status.length > 0;
  return {
    name: 'repository',
    status: dirty ? 'warn' : 'ok',
    detail: `Git repository at ${root} · ${location} · working tree is ${dirty ? 'not clean' : 'clean'}.`,
    ...(dirty
      ? { hint: 'Commit or stash local changes before you compare branches.' }
      : {}),
  };
}

export function checkConfig(loaded: LoadedConfig): DoctorCheck {
  if (loaded.error) {
    return {
      name: 'config',
      status: 'fail',
      detail: 'Config file is not valid JSON or could not be read.',
      hint: `Fix or remove ${loaded.path}.`,
    };
  }

  if (!loaded.exists) {
    return {
      name: 'config',
      status: 'warn',
      detail: `No config file at ${loaded.path}. Defaults are in use.`,
      hint: 'Run git-pulse init to create one.',
    };
  }

  return {
    name: 'config',
    status: 'ok',
    detail: `Config file found at ${loaded.path}.`,
  };
}

export function checkProvider(
  config: PulseConfig,
  env: NodeJS.ProcessEnv = process.env,
): DoctorCheck {
  const label = `Provider ${config.provider} · model ${config.model}`;

  if (config.provider === 'ollama') {
    return {
      name: 'ai-provider',
      status: 'ok',
      detail: `${label} · ${ollamaBaseUrl(config, env)} (local, not contacted).`,
    };
  }

  const { source } = apiKeyFor(config, config.provider, env);
  if (!source) {
    return {
      name: 'ai-provider',
      status: 'warn',
      detail: `${label} · API key is not set.`,
      hint: `Set ${KEY_ENV_VARS[config.provider]} or run git-pulse config set api-key.`,
    };
  }

  return {
    name: 'ai-provider',
    status: 'ok',
    detail: `${label} · API key is set (${source === 'env' ? 'environment' : 'hidden config'}).`,
  };
}

export function checkProviderPackage(
  provider: ProviderName,
  packageAvailable: (name: string) => boolean = defaultPackageAvailable,
): DoctorCheck {
  const packageName = PROVIDER_PACKAGES[provider];
  if (!packageAvailable(packageName)) {
    return {
      name: 'ai-package',
      status: 'warn',
      detail: `Optional package ${packageName} is not installed.`,
      hint: 'AI runs fall back to local reports. Reinstall git-pulse to restore optional packages.',
    };
  }

  return {
    name: 'ai-package',
    status: 'ok',
    detail: `Optional package ${packageName} is installed.`,
  };
}

export function checkClipboard(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  hasCommand: (command: string) => boolean = (command) =>
    commandOnPath(command, env, platform),
): DoctorCheck {
  if (platform !== 'linux') {
    return {
      name: 'clipboard',
      status: 'ok',
      detail: `No separate clipboard helper is needed on ${platform}.`,
    };
  }

  const found = ['xclip', 'xsel'].filter((command) => hasCommand(command));
  if (found.length > 0) {
    return {
      name: 'clipboard',
      status: 'ok',
      detail: `Clipboard helper found: ${found.join(', ')}.`,
    };
  }

  return {
    name: 'clipboard',
    status: 'warn',
    detail: 'No clipboard helper found on Linux.',
    hint: 'Install xclip or xsel to use git-pulse standup --copy.',
  };
}

export function collectDoctorChecks(context: DoctorContext = {}): DoctorCheck[] {
  const platform = context.platform ?? process.platform;
  const env = context.env ?? process.env;
  const runGit = context.runGit ?? defaultRunGit;
  const loaded = context.loadedConfig ?? loadConfig(configFilePath(env), env);

  return [
    checkNodeVersion(context.nodeVersion ?? process.versions.node),
    checkGitAvailable(runGit),
    checkRepository({ cwd: context.cwd, runGit }),
    checkConfig(loaded),
    checkProvider(loaded.config, env),
    checkProviderPackage(loaded.config.provider, context.packageAvailable),
    checkClipboard(platform, env, context.hasCommand),
  ];
}

export function summarizeDoctorChecks(checks: readonly DoctorCheck[]): DoctorSummary {
  const summary: DoctorSummary = { ok: 0, warn: 0, fail: 0 };
  for (const check of checks) summary[check.status] += 1;
  return summary;
}
