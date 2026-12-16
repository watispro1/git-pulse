import { collectDoctorChecks, summarizeDoctorChecks } from '../doctor/checks.js';
import { renderDoctorReport } from '../ui/doctor.js';
import { printJson } from './common.js';

export interface DoctorOptions {
  json?: boolean;
}

export async function runDoctor(options: DoctorOptions = {}): Promise<void> {
  const checks = collectDoctorChecks();
  const summary = summarizeDoctorChecks(checks);

  if (options.json) {
    printJson({
      command: 'doctor',
      generatedAt: new Date().toISOString(),
      checks,
      summary,
    });
  } else {
    process.stdout.write(renderDoctorReport(checks, summary));
  }

  if (summary.fail > 0) process.exitCode = 1;
}
