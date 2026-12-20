/**
 * Hard caps for every git history read. The dashboard, hotspots and standups
 * must stay fast on very large monorepos, so the default scans are small.
 * Users can raise them with --max-commits.
 */
export const DEFAULT_MAX_COMMITS = {
  dashboard: 200,
  hotspots: 200,
  standup: 500,
  changelog: 500,
  health: 300,
  coupling: 300,
  velocity: 500,
} as const;

/** Lightweight date-only query used for the 12-month heatmap. */
export const HEATMAP_MAX_COMMITS = 2000;

export const DEFAULT_REPOSITORY_MAX_COMMITS = DEFAULT_MAX_COMMITS.dashboard;
