import { existsSync } from 'node:fs';
import {
  applyConfigValue,
  configFilePath,
  defaultConfig,
  loadConfig,
  saveConfig,
  type PulseConfig,
} from './config.js';

export interface InitSettings {
  provider?: string;
  model?: string;
  ollamaUrl?: string;
}

export interface InitResult {
  action: 'created' | 'exists';
  path: string;
  config: PulseConfig;
}

/** Build a fresh config from defaults and optional CLI flags. */
export function buildInitialConfig(settings: InitSettings = {}): PulseConfig {
  let config = defaultConfig();

  if (settings.provider !== undefined) {
    config = applyConfigValue(config, 'provider', settings.provider);
  }
  if (settings.model !== undefined) {
    config = applyConfigValue(config, 'model', settings.model);
  }
  if (settings.ollamaUrl !== undefined) {
    config = applyConfigValue(config, 'ollama-url', settings.ollamaUrl);
  }

  return config;
}

/**
 * Create the config file if it does not exist. Without `force`, an existing
 * file is left untouched and reported as `exists`.
 */
export function writeInitialConfig(
  settings: InitSettings = {},
  options: { path?: string; force?: boolean } = {},
): InitResult {
  const path = options.path ?? configFilePath();

  if (existsSync(path) && !options.force) {
    return {
      action: 'exists',
      path,
      config: loadConfig(path, {}).config,
    };
  }

  const config = buildInitialConfig(settings);
  const savedPath = saveConfig(config, path);
  return { action: 'created', path: savedPath, config };
}
