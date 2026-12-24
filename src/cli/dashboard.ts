import { loadEffectiveConfig } from '../config/config.js';
import { DEFAULT_MAX_COMMITS, HEATMAP_MAX_COMMITS } from '../git/limits.js';
import { readCommitDates, readWorkingTreeStatus } from '../git/repository.js';
import { canonicalizeCommits } from '../metrics/author-identity.js';
import { classifySubject } from '../metrics/changelog.js';
import { buildHealthReport } from '../metrics/health.js';
import { buildHeatmap, type HeatmapDay } from '../metrics/heatmap.js';
import { collectFileChurn, rankHotspots } from '../metrics/hotspots.js';
import { shouldIgnorePath } from '../metrics/ignore.js';
import { computeStreak, dayKey, startOfDay } from '../metrics/streaks.js';
import {
  busiestHours,
  commitsBetween,
  commitTypeBreakdown,
  dailyCounts,
  summarize,
  topAuthors,
} from '../metrics/stats.js';
import { readFileSizes } from '../git/file-signals.js';
import { renderDashboard, renderEmptyDashboard } from '../ui/dashboard.js';
import { printJson, repoJson, requireRepo, resolveCwd, type RepoJson } from './common.js';

export interface DashboardOptions {
  json?: boolean;
  maxCommits?: number;
  cwd?: string;
}

export async function runDashboard(options: DashboardOptions): Promise<void> {
  const json = Boolean(options.json);
  const cwd = resolveCwd(options.cwd);
  const snapshot = await requireRepo(
    { cwd, maxCommits: options.maxCommits ?? DEFAULT_MAX_COMMITS.dashboard },
    { json },
  );
  const { config } = loadEffectiveConfig(snapshot.root);
  const commits = canonicalizeCommits(snapshot.commits, config.authorAliases);

  const now = new Date();
  const todayStart = startOfDay(now);
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);

  // The dashboard body uses a small commit slice. Run the date-only heatmap
  // query, working-tree status, and file sizes concurrently for low latency.
  const heatmapStart = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const churnCandidates = collectFileChurn(commits)
    .filter((file) => !shouldIgnorePath(file.path, config.ignorePaths))
    .slice(0, 60);
  const [heatmapDates, workingTree, sizes] = await Promise.all([
    readCommitDates({
      cwd: snapshot.root,
      since: heatmapStart,
      maxCommits: HEATMAP_MAX_COMMITS,
    }),
    readWorkingTreeStatus(snapshot.root),
    readFileSizes(
      snapshot.root,
      churnCandidates.map((file) => file.path),
    ),
  ]);
  const datedCommits = heatmapDates.map((date) => ({ date }));

  const todayCommits = commitsBetween(commits, todayStart, now);
  const weekCommits = commitsBetween(commits, weekStart, now);

  const streak = computeStreak(heatmapDates.map(dayKey), now);
  const totals = { ...summarize(commits), activeDays: streak.activeDays };
  const today = summarize(todayCommits);
  const week = summarize(weekCommits);
  const daily = dailyCounts(datedCommits, 30, now);
  const heatmap = buildHeatmap(datedCommits, { now, months: 12 });
  const authors = topAuthors(commits, 5);
  const hours = busiestHours(commits);
  const commitTypes = commitTypeBreakdown(commits, classifySubject);

  const hotspots = rankHotspots(
    churnCandidates.map((file) => ({ ...file, lines: sizes.get(file.path) })),
    { top: 5, now },
  );

  const health = buildHealthReport({
    commits,
    hotspots,
    workingTree,
    now,
  });
  const healthSummary = {
    score: health.score,
    grade: health.grade,
    busFactor: health.busFactor,
  };

  if (json) {
    const repo: RepoJson = repoJson(snapshot);
    printJson({
      command: 'dashboard',
      generatedAt: now.toISOString(),
      repo,
      workingTree,
      health: healthSummary,
      commitTypes,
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
        workingTree,
        commitTypes,
        healthSummary,
      },
      { width: process.stdout.columns ?? 120 },
    ),
  );
}
