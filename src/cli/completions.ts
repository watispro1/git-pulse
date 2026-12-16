import {
  buildCompletionScript,
  COMPLETION_SHELLS,
  isCompletionShell,
} from '../completions/scripts.js';
import { CliError, printJson } from './common.js';

export interface CompletionsOptions {
  json?: boolean;
}

export function runCompletions(
  shell: string | undefined,
  options: CompletionsOptions = {},
): void {
  const requested = (shell ?? '').trim().toLowerCase();
  const choices = COMPLETION_SHELLS.join(', ');

  if (!requested) {
    throw new CliError('Missing shell for completions.', `Choose one of: ${choices}.`);
  }
  if (!isCompletionShell(requested)) {
    throw new CliError(`Unknown shell "${shell}".`, `Choose one of: ${choices}.`);
  }

  const script = buildCompletionScript(requested);

  if (options.json) {
    printJson({ command: 'completions', shell: requested, script });
    return;
  }

  process.stdout.write(script);
}
