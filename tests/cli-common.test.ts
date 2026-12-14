import { describe, expect, it } from 'vitest';
import { AIUnavailableError } from '../src/ai/errors.js';
import { CliError, normalizeError } from '../src/cli/common.js';
import { NotARepositoryError } from '../src/git/repository.js';

describe('normalizeError', () => {
  it('turns a missing .git directory into an actionable message', () => {
    const error = normalizeError(new NotARepositoryError('/tmp/not-a-repo'));
    expect(error).toBeInstanceOf(CliError);
    expect(error.message).toBe('Not a git repository.');
    expect(error.hint).toMatch(/git init/);
  });

  it('keeps the AI hint for the fallback notice', () => {
    const error = normalizeError(
      new AIUnavailableError('Ollama is not running.', 'Start `ollama serve`.'),
    );
    expect(error.message).toBe('Ollama is not running.');
    expect(error.hint).toBe('Start `ollama serve`.');
  });

  it('passes an unknown error message through', () => {
    expect(normalizeError(new Error('git exploded')).message).toBe('git exploded');
  });
});
