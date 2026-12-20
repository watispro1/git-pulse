import type { Commit } from '../git/types.js';
import type { AuthorStat, Totals } from './stats.js';
import {
  CATEGORY_ORDER,
  classifySubject,
  cleanSubject,
  shouldSkipCommit,
  type ChangeCategory,
} from './changelog.js';

export interface AreaStat {
  area: string;
  commits: number;
  insertions: number;
  deletions: number;
}

/** Group touched files by first path segment (src/ui/x.ts -> src/ui). */
export function repositoryAreas(commits: readonly Commit[], limit = 3): AreaStat[] {
  const areas = new Map<string, AreaStat & { seen: Set<string> }>();

  for (const commit of commits) {
    for (const file of commit.files) {
      const parts = file.path.split('/');
      const area = parts.length >= 3 ? `${parts[0]}/${parts[1]}` : parts[0];
      if (!area) continue;

      let entry = areas.get(area);
      if (!entry) {
        entry = { area, commits: 0, insertions: 0, deletions: 0, seen: new Set() };
        areas.set(area, entry);
      }
      entry.insertions += file.insertions;
      entry.deletions += file.deletions;
      entry.seen.add(commit.hash);
    }
  }

  return [...areas.values()]
    .map(({ seen, ...entry }) => ({ ...entry, commits: seen.size }))
    .sort(
      (a, b) =>
        b.commits - a.commits ||
        b.insertions + b.deletions - (a.insertions + a.deletions) ||
        a.area.localeCompare(b.area),
    )
    .slice(0, Math.max(0, limit));
}

export interface StandupInput {
  commits: readonly Commit[];
  totals: Totals;
  authors: readonly AuthorStat[];
  areas: readonly AreaStat[];
  rangeLabel: string;
  branch: string | null;
  detached?: boolean;
  windowDayCount: number;
  truncated?: boolean;
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export interface SubjectGroup {
  title: ChangeCategory;
  subjects: string[];
}

function shorten(subject: string, max = 70): string {
  return subject.length <= max ? subject : `${subject.slice(0, max - 1)}…`;
}

/** Group commit subjects for the local, no-AI standup. */
export function groupCommitSubjects(
  commits: readonly Commit[],
  perGroup = 3,
): SubjectGroup[] {
  const groups = new Map<ChangeCategory, string[]>();

  for (const commit of commits) {
    if (shouldSkipCommit(commit)) continue;
    const subject = shorten(cleanSubject(commit.subject));
    if (!subject) continue;

    const category = classifySubject(commit.subject);
    const entries = groups.get(category) ?? [];
    if (!entries.some((entry) => entry.toLowerCase() === subject.toLowerCase())) {
      entries.push(subject);
    }
    groups.set(category, entries);
  }

  return CATEGORY_ORDER.filter((category) => (groups.get(category)?.length ?? 0) > 0).map(
    (category) => ({
      title: category,
      subjects: (groups.get(category) ?? []).slice(0, perGroup),
    }),
  );
}

/** Local, deterministic standup bullets. Same input always gives same output. */
export function buildStandupBullets(input: StandupInput): string[] {
  const { commits, totals, authors, areas, rangeLabel } = input;
  const bullets: string[] = [];

  if (commits.length === 0) {
    bullets.push(`No commits ${rangeLabel}. The repository is quiet.`);
    return bullets;
  }

  bullets.push(
    `Shipped ${plural(totals.commits, 'commit')} across ${plural(totals.filesChanged, 'file')} (+${totals.insertions.toLocaleString('en-US')} / -${totals.deletions.toLocaleString('en-US')}).`,
  );

  const fixes = commits.filter((commit) => classifySubject(commit.subject) === 'Fixed').length;
  const added = commits.filter((commit) => classifySubject(commit.subject) === 'Added').length;
  if (fixes > 0 && added > 0) {
    bullets.push(`Added ${plural(added, 'feature')} and fixed ${plural(fixes, 'bug')}.`);
  } else if (fixes > 0) {
    bullets.push(`Fixed ${plural(fixes, 'bug')}.`);
  } else if (added > 0) {
    bullets.push(`Added ${plural(added, 'feature')} or improvement.`);
  }

  for (const group of groupCommitSubjects(commits, 3).slice(0, 2)) {
    bullets.push(`${group.title}: ${group.subjects.join('; ')}.`);
  }

  if (areas.length > 0) {
    const top = areas[0];
    bullets.push(
      `Most activity in ${top.area}: ${plural(top.commits, 'commit')} (+${top.insertions.toLocaleString('en-US')} / -${top.deletions.toLocaleString('en-US')}).`,
    );
  }

  if (authors.length > 0) {
    const names = authors.slice(0, 3).map((author) => `${author.name} (${author.commits})`);
    bullets.push(`Top contributors: ${names.join(', ')}.`);
  }

  bullets.push(
    `Active on ${totals.activeDays} of ${input.windowDayCount} days.` +
      (input.detached ? ' Repository is on a detached HEAD.' : input.branch ? ` On ${input.branch}.` : ''),
  );

  const latest = commits[0];
  if (latest) {
    bullets.push(`Latest: "${latest.subject}" by ${latest.author}.`);
  }

  if (input.truncated) {
    bullets.push(`Note: the history scan stopped at ${totals.commits} commits.`);
  }

  return bullets;
}

export type StandupFormat = 'terminal' | 'markdown' | 'slack';

export function isStandupFormat(value: string): value is StandupFormat {
  return value === 'terminal' || value === 'markdown' || value === 'slack';
}

/** Format standup bullets as plain Markdown or Slack mrkdwn for easy pasting. */
export function formatStandupText(input: {
  format: 'markdown' | 'slack';
  repoName: string;
  branch: string | null;
  rangeLabel: string;
  bullets: readonly string[];
  totals: Totals;
  authorFilter?: string;
}): string {
  const { format, repoName, branch, rangeLabel, bullets, totals, authorFilter } = input;
  const branchText = branch ?? 'detached';
  const authorNote = authorFilter ? ` · ${authorFilter}` : '';
  const summaryLine = `${totals.commits} commits · ${totals.filesChanged} files · +${totals.insertions.toLocaleString('en-US')} / -${totals.deletions.toLocaleString('en-US')}`;

  if (format === 'slack') {
    const lines = [
      `*Standup · ${rangeLabel}* (\`${repoName}\` · \`${branchText}\`${authorNote})`,
      '',
      ...bullets.map((b) => `• ${b}`),
      '',
      `_${summaryLine}_`,
    ];
    return `${lines.join('\n')}\n`;
  }

  const lines = [
    `## Standup · ${rangeLabel}`,
    '',
    `> \`${repoName}\` · \`${branchText}\`${authorNote} · ${summaryLine}`,
    '',
    ...bullets.map((b) => `- ${b}`),
  ];
  return `${lines.join('\n')}\n`;
}
