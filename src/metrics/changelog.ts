import type { Commit } from '../git/types.js';
import { isMergeCommit } from '../git/parse.js';

export type ChangeCategory =
  | 'Added'
  | 'Changed'
  | 'Fixed'
  | 'Removed'
  | 'Performance'
  | 'Security'
  | 'Documentation';

export const CATEGORY_ORDER: ChangeCategory[] = [
  'Added',
  'Changed',
  'Fixed',
  'Removed',
  'Performance',
  'Security',
  'Documentation',
];

export interface ChangelogEntry {
  category: ChangeCategory;
  subject: string;
  hash: string;
  shortHash: string;
  author: string;
  date: Date;
  commits: number;
}

export interface ChangelogSection {
  title: ChangeCategory;
  entries: ChangelogEntry[];
}

const NOISE = /^chore(\(.+\))?!?:\s*(release|bump|version|v?\d)/i;

/** Remove the Conventional Commit prefix and tidy the subject. */
export function cleanSubject(subject: string): string {
  let text = subject
    .trim()
    .replace(
      /^(feat|fix|perf|docs|refactor|test|build|ci|chore|style|revert)(\([^)]*\))?!?:\s*/i,
      '',
    )
    .replace(/^[-*]\s+/, '')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/, '')
    .trim();

  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function classifySubject(subject: string): ChangeCategory {
  const text = subject.toLowerCase();

  if (/^revert\b/.test(text)) return 'Removed';
  if (/^docs(\(|!|:)/.test(text) || /\b(readme|documentation|docstrings?)\b/.test(text)) {
    return 'Documentation';
  }
  if (/^perf(\(|!|:)/.test(text) || /\b(performance|optimi[sz]e|speed|faster|caching)\b/.test(text)) {
    return 'Performance';
  }
  if (/^security(\(|!|:)/.test(text) || /\b(security|vulnerab\w*|cve-\d+)\b/.test(text)) {
    return 'Security';
  }
  if (/\b(fix|fixes|fixed|bug|bugfix|hotfix|repair|regression)\b/.test(text)) return 'Fixed';
  if (/\b(remove|removed|delete|drop|deprecate)\b/.test(text)) return 'Removed';
  if (/^feat(\(|!|:)/.test(text) || /\b(add|added|introduce|create|new|support)\b/.test(text)) {
    return 'Added';
  }
  return 'Changed';
}

export function shouldSkipCommit(commit: Pick<Commit, 'subject'>): boolean {
  const subject = commit.subject.trim();
  if (!subject) return true;
  if (isMergeCommit(commit) || /^Revert "Merge\b/.test(subject)) return true;
  if (NOISE.test(subject)) return true;
  return /^v?\d+\.\d+\.\d+$/.test(subject);
}

/**
 * Group commits into Added / Changed / Fixed / Removed style sections.
 * Commits that differ only by hash (same subject) are merged.
 */
export function groupCommits(commits: readonly Commit[]): ChangelogSection[] {
  const buckets = new Map<ChangeCategory, Map<string, ChangelogEntry>>();

  for (const commit of commits) {
    if (shouldSkipCommit(commit)) continue;

    const category = classifySubject(commit.subject);
    const subject = cleanSubject(commit.subject);
    if (!subject) continue;

    if (!buckets.has(category)) buckets.set(category, new Map());
    const bucket = buckets.get(category)!;
    const key = subject.toLowerCase();
    const existing = bucket.get(key);
    if (existing) {
      existing.commits += 1;
      continue;
    }

    bucket.set(key, {
      category,
      subject,
      hash: commit.hash,
      shortHash: commit.shortHash,
      author: commit.author,
      date: commit.date,
      commits: 1,
    });
  }

  return CATEGORY_ORDER.filter((category) => buckets.has(category)).map((category) => ({
    title: category,
    entries: [...(buckets.get(category)?.values() ?? [])],
  }));
}

export interface ChangelogMarkdownOptions {
  title?: string;
  rangeLabel: string;
  commitCount: number;
  generatedBy?: string;
}

/** Deterministic Markdown draft. Also used as the shape for AI output. */
export function renderChangelogMarkdown(
  sections: readonly ChangelogSection[],
  options: ChangelogMarkdownOptions,
): string {
  const lines: string[] = [];
  lines.push(`# ${options.title ?? 'Changelog draft'}`, '');
  lines.push(
    `> ${options.rangeLabel} · ${options.commitCount} commit${options.commitCount === 1 ? '' : 's'}`,
  );
  if (options.generatedBy) lines.push(`> ${options.generatedBy}`);
  lines.push('');

  const entryCount = sections.reduce((total, section) => total + section.entries.length, 0);
  if (entryCount === 0) {
    lines.push('_No user-facing changes in this range._', '');
    return lines.join('\n');
  }

  for (const section of sections) {
    lines.push(`## ${section.title}`, '');
    for (const entry of section.entries) {
      const repeats = entry.commits > 1 ? ` (${entry.commits} commits)` : '';
      lines.push(`- ${entry.subject}${repeats} (\`${entry.shortHash}\`)`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
