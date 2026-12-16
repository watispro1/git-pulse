import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REVIEW_MARKER = '<!-- git-pulse-review -->';

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toNumber(value, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function toCount(value, fallback = 0) {
  return Math.max(0, Math.trunc(toNumber(value, fallback)));
}

function toText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function escapeText(value) {
  return String(value ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_|])/g, '\\$1')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

function codeSpan(value) {
  const text = String(value ?? '').replace(/\r?\n/g, ' ').trim() || '—';
  const maxRun = (text.match(/`+/g) ?? []).reduce((max, run) => Math.max(max, run.length), 0);
  const fence = '`'.repeat(maxRun + 1);
  const padded = maxRun > 0 || text.startsWith('`') || text.endsWith('`');
  return `${fence}${padded ? ' ' : ''}${text}${padded ? ' ' : ''}${fence}`;
}

function listOf(value) {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function focusOf(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0)
    .slice(0, 8);
}

/**
 * Build deterministic Markdown for a pull request comment from review JSON.
 * Missing optional fields are tolerated so older or partial output still posts.
 */
export function buildReviewComment(input) {
  const review = isRecord(input) ? input : {};
  const repo = isRecord(review.repo) ? review.repo : {};
  const range = isRecord(review.range) ? review.range : {};
  const totalsRaw = isRecord(review.totals) ? review.totals : {};
  const commits = listOf(review.commits);
  const files = listOf(review.files);
  const authors = listOf(review.authors);
  const focus = focusOf(review.focus);

  const totals = {
    commits: toCount(totalsRaw.commits, commits.length),
    insertions: toCount(totalsRaw.insertions),
    deletions: toCount(totalsRaw.deletions),
    filesChanged: toCount(totalsRaw.filesChanged, files.length),
    authors: toCount(totalsRaw.authors, authors.length),
  };

  const repoName = toText(repo.name) || 'repository';
  const branch = toText(repo.branch) || 'unknown';
  const base = toText(review.base) || toText(range.from) || 'base';

  const lines = [
    REVIEW_MARKER,
    '## git-pulse review',
    '',
    `**Repository:** ${escapeText(repoName)} · **Branch:** ${escapeText(branch)} · **Base:** ${escapeText(base)}`,
    '',
    `**Summary:** ${totals.commits} commits · ${totals.filesChanged} files · +${totals.insertions} / -${totals.deletions} · ${totals.authors} authors`,
  ];

  if (focus.length > 0) {
    lines.push('', '### Review focus', '');
    for (const item of focus) lines.push(`- ${escapeText(item)}`);
  }

  if (files.length > 0) {
    lines.push('', '### Files to check', '', '| File | Score | Commits | Churn |', '| --- | ---: | ---: | ---: |');
    for (const file of files.slice(0, 8)) {
      const path = escapeText(toText(file.path) || '(unknown)');
      const score = typeof file.score === 'number' && Number.isFinite(file.score)
        ? String(Math.round(file.score))
        : '—';
      const fileCommits = toCount(file.commits);
      const churn = toCount(file.churn);
      lines.push(`| ${path} | ${score} | ${fileCommits} | ${churn} |`);
    }
    if (files.length > 8) lines.push('', `_... and ${files.length - 8} more files._`);
  }

  if (authors.length > 0) {
    lines.push('', '### Authors', '');
    for (const author of authors.slice(0, 5)) {
      const name = toText(author.name) || toText(author.email) || 'Unknown author';
      const authorCommits = toCount(author.commits);
      const insertions = toCount(author.insertions);
      const deletions = toCount(author.deletions);
      lines.push(
        `- **${escapeText(name)}** — ${authorCommits} commits, +${insertions} / -${deletions}`,
      );
    }
    if (authors.length > 5) lines.push('', `_... and ${authors.length - 5} more authors._`);
  }

  lines.push('', '### Recent commits', '');
  if (commits.length === 0) {
    lines.push('_No new commits in this range._');
  } else {
    for (const commit of commits.slice(0, 8)) {
      const shortHash = toText(commit.shortHash) || toText(commit.hash).slice(0, 7);
      const hashLabel = /^[0-9a-f]{4,40}$/i.test(shortHash)
        ? codeSpan(shortHash)
        : escapeText(shortHash || 'commit');
      const subject = escapeText(toText(commit.subject) || '(no subject)');
      const author = escapeText(toText(commit.author) || 'unknown author');
      lines.push(`- ${hashLabel} ${subject} — ${author}`);
    }
    if (commits.length > 8) lines.push('', `_... and ${commits.length - 8} more commits._`);
  }

  return `${lines.join('\n')}\n`;
}

function eventPullRequest(event) {
  if (!isRecord(event)) return null;
  if (isRecord(event.pull_request)) return event.pull_request;
  return null;
}

function eventNumber(event, pullRequest) {
  if (pullRequest && typeof pullRequest.number === 'number') return pullRequest.number;
  if (isRecord(event) && typeof event.number === 'number') return event.number;
  return null;
}

function repoFullName(value) {
  if (!isRecord(value)) return '';
  return toText(value.full_name);
}

async function errorBody(response) {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

async function run() {
  const jsonPath = process.argv[2];
  if (!jsonPath) {
    console.error('Usage: node scripts/pr-summary.mjs <review-json-path>');
    process.exitCode = 1;
    return;
  }

  let review;
  try {
    review = JSON.parse(await readFile(jsonPath, 'utf8'));
  } catch (error) {
    console.error(
      `git-pulse: could not read review JSON at ${jsonPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
    return;
  }

  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) {
    console.log('git-pulse: GITHUB_EVENT_PATH is not set; skipping pull request comment.');
    return;
  }

  let event;
  try {
    event = JSON.parse(await readFile(eventPath, 'utf8'));
  } catch (error) {
    console.log(
      `git-pulse: could not read GitHub event; skipping pull request comment (${error instanceof Error ? error.message : String(error)}).`,
    );
    return;
  }

  const pullRequest = eventPullRequest(event);
  const prNumber = eventNumber(event, pullRequest);
  if (!pullRequest || !prNumber) {
    console.log('git-pulse: not a pull request event; skipping pull request comment.');
    return;
  }

  const repoSlug = toText(process.env.GITHUB_REPOSITORY);
  const token = toText(process.env.GITHUB_TOKEN);
  if (!repoSlug || !token) {
    console.log('git-pulse: GITHUB_REPOSITORY or GITHUB_TOKEN is not set; skipping pull request comment.');
    return;
  }

  if (!/^[^/]+\/[^/]+$/.test(repoSlug)) {
    console.log(`git-pulse: GITHUB_REPOSITORY is not valid (${repoSlug}); skipping pull request comment.`);
    return;
  }

  const baseRepo = repoFullName(isRecord(pullRequest.base) ? pullRequest.base.repo : null);
  const headRepo = repoFullName(isRecord(pullRequest.head) ? pullRequest.head.repo : null);
  if (baseRepo && headRepo && baseRepo !== headRepo) {
    console.log(
      `git-pulse: fork pull request (${headRepo} -> ${baseRepo}); skipping comment because the token is read-only.`,
    );
    return;
  }

  const apiUrl = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'git-pulse-action',
  };
  const body = buildReviewComment(review);

  let existingId = null;
  for (let page = 1; page <= 20 && existingId === null; page += 1) {
    const response = await fetch(
      `${apiUrl}/repos/${repoSlug}/issues/${prNumber}/comments?per_page=100&page=${page}`,
      { headers },
    );
    if (!response.ok) {
      const detail = await errorBody(response);
      throw new Error(`listing pull request comments failed with HTTP ${response.status}: ${detail}`);
    }
    const comments = await response.json();
    if (!Array.isArray(comments)) break;

    for (const comment of comments) {
      if (
        isRecord(comment) &&
        typeof comment.body === 'string' &&
        comment.body.includes(REVIEW_MARKER)
      ) {
        existingId = typeof comment.id === 'number' ? comment.id : null;
        break;
      }
    }
    if (comments.length < 100) break;
  }

  const method = existingId === null ? 'POST' : 'PATCH';
  const url = existingId === null
    ? `${apiUrl}/repos/${repoSlug}/issues/${prNumber}/comments`
    : `${apiUrl}/repos/${repoSlug}/issues/comments/${existingId}`;

  const response = await fetch(url, {
    method,
    headers,
    body: JSON.stringify({ body }),
  });

  if (!response.ok) {
    const detail = await errorBody(response);
    if (response.status === 403) {
      console.log(
        `git-pulse: could not write the pull request comment with this token (HTTP 403); skipping. ${detail}`,
      );
      return;
    }
    throw new Error(`writing pull request comment failed with HTTP ${response.status}: ${detail}`);
  }

  const saved = await response.json().catch(() => null);
  const commentId = isRecord(saved) && typeof saved.id === 'number' ? saved.id : existingId;
  console.log(
    `git-pulse: ${existingId === null ? 'created' : 'updated'} pull request comment${commentId ? ` #${commentId}` : ''}.`,
  );
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (invokedPath && import.meta.url === invokedPath) {
  run().catch((error) => {
    console.error(`git-pulse: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
