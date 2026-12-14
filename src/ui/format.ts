import { pc } from './theme.js';

const ANSI = /\u001b\[[0-9;]*m/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI, '');
}

export function visibleWidth(text: string): number {
  return stripAnsi(text).length;
}

export function formatNumber(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 999_950_000) return `${sign}${trim(abs / 1_000_000_000)}B`;
  if (abs >= 999_950) return `${sign}${trim(abs / 1_000_000)}M`;
  if (abs >= 1000) return `${sign}${trim(abs / 1000)}k`;
  return `${sign}${Math.round(abs)}`;
}

function trim(value: number): string {
  const fixed = value >= 100 ? value.toFixed(0) : value.toFixed(1);
  return fixed.replace(/\.0$/, '');
}

export function formatDelta(insertions: number, deletions: number): string {
  return `${pc.green(`+${formatNumber(insertions)}`)} ${pc.red(`-${formatNumber(deletions)}`)}`;
}

export function truncate(text: string, max: number): string {
  if (max <= 0) return '';
  if (text.length <= max) return text;
  if (max <= 3) return text.slice(0, max);
  return `${text.slice(0, max - 1)}…`;
}

/** Keep the end of a long path, which is usually the informative part. */
export function truncatePath(path: string, max: number): string {
  if (path.length <= max) return path;
  if (max <= 4) return truncate(path, max);
  return `…${path.slice(path.length - (max - 1))}`;
}

export function padVisible(text: string, width: number): string {
  const missing = width - visibleWidth(text);
  return missing > 0 ? text + ' '.repeat(missing) : text;
}

export function padLeft(text: string, width: number): string {
  const missing = width - visibleWidth(text);
  return missing > 0 ? ' '.repeat(missing) + text : text;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function relativeTime(date: Date, now = new Date()): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

export function formatHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

export function sectionHeader(label: string, width: number, right = ''): string {
  const prefix = `  ${pc.bold(pc.cyan(label))}`;
  const rightText = right ? pc.dim(right) : '';
  const used = visibleWidth(prefix) + visibleWidth(rightText);
  const rule = Math.max(2, width - used - 4);
  return `${prefix} ${pc.dim('─'.repeat(rule))}${rightText ? ` ${rightText}` : ''}`;
}
