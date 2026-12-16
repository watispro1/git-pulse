import type { DoctorCheck, DoctorSummary } from '../doctor/checks.js';
import { padVisible } from './format.js';
import { pc, theme } from './theme.js';

function statusIcon(status: DoctorCheck['status']): string {
  if (status === 'ok') return theme.ok('✓');
  if (status === 'warn') return theme.warn('!');
  return theme.error('✖');
}

export function renderDoctorReport(
  checks: readonly DoctorCheck[],
  summary: DoctorSummary,
): string {
  const lines: string[] = ['', `  ${theme.title('DOCTOR')}`, ''];

  for (const check of checks) {
    lines.push(
      `  ${statusIcon(check.status)} ${pc.bold(padVisible(check.name, 12))} ${check.detail}`,
    );
    if (check.hint) lines.push(`    ${pc.dim(check.hint)}`);
  }

  lines.push('');
  lines.push(
    `  ${summary.ok} ok · ${summary.warn} warning${summary.warn === 1 ? '' : 's'} · ${summary.fail} failed`,
  );
  lines.push('');
  return lines.join('\n');
}
