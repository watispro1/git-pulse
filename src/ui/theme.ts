import pc from 'picocolors';

export { pc };

const RESET = '\u001b[0m';

// GitHub-like green shades. Truecolor works in most modern terminals; picocolors
// disables every code when NO_COLOR is set or the output is not a TTY.
const HEAT = [
  '\u001b[38;2;58;66;74m',
  '\u001b[38;2;20;83;45m',
  '\u001b[38;2;26;127;55m',
  '\u001b[38;2;38;166;65m',
  '\u001b[38;2;57;211;83m',
];

export function heat(text: string, level: 0 | 1 | 2 | 3 | 4): string {
  if (!pc.isColorSupported) return text;
  return `${HEAT[level]}${text}${RESET}`;
}

export const theme = {
  title: (text: string) => pc.bold(pc.cyan(text)),
  label: (text: string) => pc.bold(text),
  dim: (text: string) => pc.dim(text),
  muted: (text: string) => pc.gray(text),
  accent: (text: string) => pc.cyan(text),
  number: (text: string) => pc.bold(text),
  add: (text: string) => pc.green(text),
  del: (text: string) => pc.red(text),
  warn: (text: string) => pc.yellow(text),
  error: (text: string) => pc.red(text),
  ok: (text: string) => pc.green(text),
  bullet: (text: string) => pc.cyan(text),
};

export function levelColor(level: 'low' | 'medium' | 'high'): (text: string) => string {
  if (level === 'high') return pc.red;
  if (level === 'medium') return pc.yellow;
  return pc.green;
}
