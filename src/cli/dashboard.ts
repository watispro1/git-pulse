import { DEFAULT_MAX_COMMITS, HEATMAP_MAX_COMMITS } from '../git/limits.js';
import { readCommitDates } from '../git/repository.js';
import { buildHeatmap, type HeatmapDay } from '../metrics/heatmap.js';
import { collectFileChurn, rankHotspots } from '../metrics/hotspots.js';
import { computeStreak, dayKey, startOfDay } from '../metrics/streaks.js';
import {
  busiestHours,
  commitsBetween,
  dailyCounts,
  summarize,
  topAuthors,
} from '../metrics/stats.js';
import { readFileSizes } from '../git/file-signals.js';
import { renderDashboard, renderEmptyDashboard } from '../ui/dashboard.js';
import { printJson, repoJson, requireRepo, type RepoJson } from './common.js';

export interface DashboardOptions {
  json?: boolean;
  maxCommits?: number;
}

export async function runDashboard(options: DashboardOptions): Promise<void> {
  const json = Boolean(options.json);
  const snapshot = await requireRepo(
    { maxCommits: options.maxCommits ?? DEFAULT_MAX_COMMITS.dashboard },
    { json },
  );

  const now = new Date();
  const todayStart = startOfDay(now);
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);

  // The dashboard body uses a small commit slice. The heatmap asks only for
  // dates, with its own higher but still bounded cap.
  const heatmapStart = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const heatmapDates = await readCommitDates({
    cwd: snapshot.root,
    since: heatmapStart,
    maxCommits: HEATMAP_MAX_COMMITS,
  });
  const datedCommits = heatmapDates.map((date) => ({ date }));

  const todayCommits = commitsBetween(snapshot.commits, todayStart, now);
  const weekCommits = commitsBetween(snapshot.commits, weekStart, now);

  const streak = computeStreak(heatmapDates.map(dayKey), now);
  const totals = { ...summarize(snapshot.commits), activeDays: streak.activeDays };
  const today = summarize(todayCommits);
  const week = summarize(weekCommits);
  const daily = dailyCounts(datedCommits, 30, now);
  const heatmap = buildHeatmap(datedCommits, { now, months: 12 });
  const authors = topAuthors(snapshot.commits, 5);
  const hours = busiestHours(snapshot.commits);

  const churnCandidates = collectFileChurn(snapshot.commits).slice(0, 60);
  const sizes = await readFileSizes(
    snapshot.root,
    churnCandidates.map((file) => file.path),
  );
  const hotspots = rankHotspots(
    churnCandidates.map((file) => ({ ...file, lines: sizes.get(file.path) })),
    { top: 5, now },
  );

  if (json) {
    const repo: RepoJson = repoJson(snapshot);
    printJson({
      command: 'dashboard',
      generatedAt: now.toISOString(),
      repo,
      totals,
      today,
      week,
      streak,
      heatmap: {
        start: heatmap.start.toISOString(),
        end: heatmap.end.toISOString(),
        total: heatmap.total,
        max: heatmap.max,
        days: heatmap.weeks
          .flat()
          .filter((day): day is HeatmapDay => day !== null)
          .map((day) => ({ date: day.key, commits: day.count, level: day.level })),
      },
      rhythm: daily.map((day) => ({ date: day.key, commits: day.commits })),
      hours,
      authors,
      hotspots: hotspots.map((hotspot) => ({
        path: hotspot.path,
        score: hotspot.score,
        level: hotspot.level,
        commits: hotspot.commits,
        churn: hotspot.churn,
        insertions: hotspot.insertions,
        deletions: hotspot.deletions,
        authors: hotspot.authors,
        lines: hotspot.lines ?? null,
        lastTouched: hotspot.lastTouched.toISOString(),
        breakdown: hotspot.breakdown,
      })),
    });
    return;
  }

  if (!snapshot.head) {
    process.stdout.write(renderEmptyDashboard(snapshot, now));
    return;
  }

  process.stdout.write(
    renderDashboard(
      {
        repo: snapshot,
        now,
        totals,
        today,
        week,
        streak,
        heatmap,
        daily,
        authors,
        hours,
        hotspots,
      },
      { width: process.stdout.columns ?? 120 },
    ),
  );
}
