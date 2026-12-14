import type { Commit } from '../git/types.js';
import type { ChangelogSection } from '../metrics/changelog.js';
import type { Totals } from '../metrics/stats.js';

const MAX_PROMPT_COMMITS = 200;

function commitLines(commits: readonly Commit[], limit = MAX_PROMPT_COMMITS): string {
  return commits
    .slice(0, limit)
    .map(
      (commit) =>
        `- ${commit.date.toISOString().slice(0, 16).replace('T', ' ')} | ${commit.shortHash} | ${commit.author} | ${commit.subject.slice(0, 160)}`,
    )
    .join('\n');
}

export interface StandupPromptInput {
  repoName: string;
  branch: string | null;
  rangeLabel: string;
  totals: Totals;
  commits: readonly Commit[];
}

export function buildStandupPrompt(input: StandupPromptInput): string {
  return [
    'You write short daily standup notes for a software team.',
    'Use only the commit data below. Do not invent work, people or numbers.',
    'Group related commits into outcomes. Use plain English, no greetings and no preamble.',
    'Write 3 to 6 bullets. Each bullet is one line and under 20 words.',
    'Return only a JSON object, with no Markdown fence and no extra text.',
    'JSON shape: {"bullets":["first bullet","second bullet"]}',
    '',
    `Repository: ${input.repoName}`,
    `Branch: ${input.branch ?? 'detached HEAD'}`,
    `Window: ${input.rangeLabel}`,
    `Commits: ${input.totals.commits}, files: ${input.totals.filesChanged}, +${input.totals.insertions}/-${input.totals.deletions}`,
    '',
    'Commits:',
    commitLines(input.commits),
  ].join('\n');
}

export interface ChangelogPromptInput {
  repoName: string;
  rangeLabel: string;
  sections: readonly ChangelogSection[];
  commits: readonly Commit[];
}

export function buildChangelogPrompt(input: ChangelogPromptInput): string {
  const grouped = input.sections
    .map(
      (section) =>
        `## ${section.title}\n${section.entries.map((entry) => `- ${entry.subject}`).join('\n')}`,
    )
    .join('\n\n');

  return [
    'You write release changelog drafts for a software project.',
    'Use only the commit data below. Do not invent features, fixes or breaking changes.',
    'Merge duplicate or closely related items. Use short past-tense entries, one line each.',
    'Allowed section titles: Added, Changed, Fixed, Removed, Performance, Security, Documentation.',
    'Keep only sections that have entries.',
    'Return only a JSON object, with no Markdown fence and no extra text.',
    'JSON shape: {"sections":[{"title":"Added","entries":["Added a JSON output flag"]}]}',
    '',
    `Repository: ${input.repoName}`,
    `Range: ${input.rangeLabel}`,
    '',
    'Rough grouping (you may move items between groups):',
    grouped || '(none)',
    '',
    'Raw commits:',
    commitLines(input.commits),
  ].join('\n');
}
