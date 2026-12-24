import type { Commit } from '../git/types.js';

export interface FileChurn {
  path: string;
  commits: number;
  insertions: number;
  deletions: number;
  churn: number;
  authors: number;
  lastTouched: Date;
}

export interface HotspotInput extends FileChurn {
  /** Lines of code, when the file could be read. */
  lines?: number;
}

export type HotspotFileType = 'source' | 'test' | 'docs' | 'generated' | 'other';

export interface HotspotBreakdown {
  churn: number;
  commits: number;
  recency: number;
  size: number;
  codeWeight: number;
  fileType: HotspotFileType;
}

export interface Hotspot extends HotspotInput {
  score: number;
  level: 'low' | 'medium' | 'high';
  breakdown: HotspotBreakdown;
}

/** Collect per-file churn from commits. Pure. */
export function collectFileChurn(commits: readonly Commit[]): FileChurn[] {
  const byPath = new Map<string, FileChurn & { authorSet: Set<string> }>();

  for (const commit of commits) {
    for (const file of commit.files) {
      let entry = byPath.get(file.path);
      if (!entry) {
        entry = {
          path: file.path,
          commits: 0,
          insertions: 0,
          deletions: 0,
          churn: 0,
          authors: 0,
          lastTouched: commit.date,
          authorSet: new Set<string>(),
        };
        byPath.set(file.path, entry);
      }
      entry.commits += 1;
      entry.insertions += file.insertions;
      entry.deletions += file.deletions;
      entry.churn += file.insertions + file.deletions;
      entry.authorSet.add(commit.email || commit.author);
      if (commit.date.getTime() > entry.lastTouched.getTime()) entry.lastTouched = commit.date;
    }
  }

  return [...byPath.values()]
    .map(({ authorSet, ...entry }) => ({ ...entry, authors: authorSet.size }))
    .sort((a, b) => b.churn - a.churn);
}

const SOURCE_EXTENSIONS = new Set([
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'py', 'go', 'rs', 'java',
  'rb', 'php', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'swift', 'kt', 'kts', 'scala',
  'sh', 'bash', 'zsh', 'sql', 'vue', 'svelte', 'astro', 'css', 'scss', 'sass',
  'less', 'html', 'lua', 'dart', 'ex', 'exs', 'clj', 'hs', 'zig', 'sol',
]);

const DOC_EXTENSIONS = new Set(['md', 'mdx', 'txt', 'rst', 'adoc']);
const LOW_VALUE = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|poetry\.lock|composer\.lock)$|\.min\.(js|css)$|(^|\/)(dist|build|vendor|node_modules)\//;

const FILE_TYPE_WEIGHTS: Record<HotspotFileType, number> = {
  source: 1,
  test: 0.75,
  other: 0.6,
  docs: 0.5,
  generated: 0.15,
};

/** Classify a file path into the hotspot weighting bucket. */
export function fileTypeLabel(path: string): HotspotFileType {
  const lower = path.toLowerCase();
  if (LOW_VALUE.test(lower)) return 'generated';

  const extension = lower.includes('.') ? lower.split('.').pop() ?? '' : '';
  if (DOC_EXTENSIONS.has(extension)) return 'docs';
  if (/(^|\/)(tests?|__tests__|specs?)\//.test(lower) || /\.(test|spec)\.[^.]+$/.test(lower)) {
    return 'test';
  }
  if (SOURCE_EXTENSIONS.has(extension)) return 'source';
  return 'other';
}

/**
 * Weight for the "is this worth refactoring?" part of the score. Generated
 * files and lock files create churn without tech debt, so they score low.
 */
export function codeWeight(path: string): number {
  return FILE_TYPE_WEIGHTS[fileTypeLabel(path)];
}

function logNormalize(value: number, max: number): number {
  if (value <= 0 || max <= 0) return 0;
  return Math.log1p(value) / Math.log1p(max);
}

/**
 * Rank files by a 0-100 hotspot score. See docs/hotspot-score.md.
 *
 * churn, commits and recency are always used. Size (lines) is used when the
 * caller supplied it; otherwise the remaining weights are rescaled.
 */
export function rankHotspots(
  files: readonly HotspotInput[],
  options: { top?: number; now?: Date } = {},
): Hotspot[] {
  const top = Math.max(0, options.top ?? 10);
  const now = options.now ?? new Date();
  if (files.length === 0 || top === 0) return [];

  const maxChurn = Math.max(0, ...files.map((file) => file.churn));
  const maxCommits = Math.max(0, ...files.map((file) => file.commits));
  const sized = files.filter((file) => typeof file.lines === 'number' && file.lines > 0);
  const hasSizes = sized.length > 0;
  const maxLines = hasSizes ? Math.max(...sized.map((file) => file.lines ?? 0)) : 0;

  const scored = files.map((file) => {
    const ageDays = Math.max(0, (now.getTime() - file.lastTouched.getTime()) / 86_400_000);
    const recency = Math.exp(-ageDays / 45);
    const size = hasSizes ? logNormalize(file.lines ?? 0, maxLines) : 0;

    const parts = {
      churn: logNormalize(file.churn, maxChurn),
      commits: logNormalize(file.commits, maxCommits),
      recency,
      size,
    };

    const weighted = hasSizes
      ? parts.churn * 0.4 + parts.commits * 0.25 + parts.recency * 0.2 + parts.size * 0.15
      : parts.churn * 0.45 + parts.commits * 0.3 + parts.recency * 0.25;
    const fileType = fileTypeLabel(file.path);
    const weight = FILE_TYPE_WEIGHTS[fileType];
    // A file with no line changes (for example a binary asset) is not debt.
    const score = file.churn <= 0 ? 0 : Math.round(weighted * weight * 100);

    return {
      ...file,
      score,
      level: (score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low') as Hotspot['level'],
      breakdown: {
        churn: Math.round(parts.churn * 100),
        commits: Math.round(parts.commits * 100),
        recency: Math.round(parts.recency * 100),
        size: Math.round(parts.size * 100),
        codeWeight: weight,
        fileType,
      },
    };
  });

  return scored
    .sort((a, b) => b.score - a.score || b.churn - a.churn || a.path.localeCompare(b.path))
    .slice(0, top);
}
