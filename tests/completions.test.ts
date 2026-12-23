import { describe, expect, it } from 'vitest';
import {
  buildCompletionScript,
  COMPLETION_SHELLS,
  isCompletionShell,
} from '../src/completions/scripts.js';
import { runCompletions } from '../src/cli/completions.js';
import { CliError } from '../src/cli/common.js';

describe('shell completions', () => {
  it('builds a script for every supported shell with the current and new commands', () => {
    for (const shell of COMPLETION_SHELLS) {
      const script = buildCompletionScript(shell);
      expect(script.length).toBeGreaterThan(100);
      expect(script).toContain('git-pulse');
      for (const command of [
        'dashboard',
        'standup',
        'health',
        'coupling',
        'branches',
        'velocity',
        'review',
        'compare',
        'stats',
        'doctor',
        'init',
        'completions',
      ]) {
        expect(script).toContain(command);
      }
      expect(script).toContain(shell === 'fish' ? '-l json' : '--json');
      expect(script).toContain(shell === 'fish' ? '-l explain' : '--explain');
    }

    expect(buildCompletionScript('bash')).toContain('complete -F _git_pulse_completions git-pulse');
    expect(buildCompletionScript('zsh').startsWith('#compdef git-pulse')).toBe(true);
    expect(buildCompletionScript('fish')).toContain('complete -c git-pulse');
    expect(buildCompletionScript('powershell')).toContain('Register-ArgumentCompleter');
  });

  it('recognizes only supported shells', () => {
    expect(isCompletionShell('bash')).toBe(true);
    expect(isCompletionShell('zsh')).toBe(true);
    expect(isCompletionShell('fish')).toBe(true);
    expect(isCompletionShell('powershell')).toBe(true);
    expect(isCompletionShell('cmd')).toBe(false);
  });

  it('rejects a missing or unsupported shell', () => {
    expect(() => runCompletions(undefined)).toThrow(CliError);
    expect(() => runCompletions('cmd')).toThrow(CliError);
    expect(() => runCompletions('cmd')).toThrow(/Unknown shell/);
  });

  it('prints only the script by default and JSON when requested', () => {
    const originalWrite = process.stdout.write;
    let output = '';
    process.stdout.write = ((chunk: string | Uint8Array) => {
      output += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString();
      return true;
    }) as typeof process.stdout.write;

    try {
      runCompletions('Bash');
      expect(output).toContain('complete -F _git_pulse_completions git-pulse');
      expect(output.startsWith('{')).toBe(false);

      output = '';
      runCompletions('Fish', { json: true });
      const parsed = JSON.parse(output) as {
        command: string;
        shell: string;
        script: string;
      };
      expect(parsed.command).toBe('completions');
      expect(parsed.shell).toBe('fish');
      expect(parsed.script).toContain('complete -c git-pulse');
    } finally {
      process.stdout.write = originalWrite;
    }
  });
});
