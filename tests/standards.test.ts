import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DEFAULT_MAX_COMMITS, HEATMAP_MAX_COMMITS } from '../src/git/limits.js';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.isFile() && entry.name.endsWith('.ts') ? [path] : [];
  });
}

describe('repository standards', () => {
  it('uses no explicit any in source or tests', () => {
    const files = [...sourceFiles(resolve('src')), ...sourceFiles(resolve('tests'))].filter(
      (file) => !file.endsWith('standards.test.ts'),
    );
    const anyPattern = /(:\s*any\b|as\s+any\b|<any>|Array<any>|ReadonlyArray<any>)/;
    const offenders = files.filter((file) => anyPattern.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('keeps every default history query capped', () => {
    for (const cap of Object.values(DEFAULT_MAX_COMMITS)) {
      expect(cap).toBeGreaterThan(0);
      expect(cap).toBeLessThanOrEqual(500);
    }
    expect(HEATMAP_MAX_COMMITS).toBeGreaterThan(0);
    expect(HEATMAP_MAX_COMMITS).toBeLessThanOrEqual(5000);
  });

  it('keeps strict TypeScript enabled', () => {
    const tsconfig = JSON.parse(readFileSync(resolve('tsconfig.json'), 'utf8')) as {
      compilerOptions?: { strict?: boolean };
    };
    expect(tsconfig.compilerOptions?.strict).toBe(true);
  });

  it('publishes the correct npx bin entry with a shebang', () => {
    const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
      type?: string;
      bin?: Record<string, string>;
    };
    expect(pkg.type).toBe('module');
    expect(pkg.bin?.['git-pulse']).toBe('./dist/index.js');
    expect(readFileSync(resolve('src/index.ts'), 'utf8').split(/\r?\n/)[0]).toBe(
      '#!/usr/bin/env node',
    );
  });

  it('ships CI and publish workflows', () => {
    expect(existsSync(resolve('.github/workflows/ci.yml'))).toBe(true);
    expect(existsSync(resolve('.github/workflows/publish.yml'))).toBe(true);
  });

  it('keeps the README demo asset and tape', () => {
    const readme = readFileSync(resolve('README.md'), 'utf8');
    expect(readme).toContain('demo/git-pulse.gif');
    expect(existsSync(resolve('demo/git-pulse.tape'))).toBe(true);
    const gif = resolve('demo/git-pulse.gif');
    expect(existsSync(gif)).toBe(true);
    expect(statSync(gif).size).toBeGreaterThan(10_000);
  });
});
