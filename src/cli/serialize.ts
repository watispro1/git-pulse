import type { Commit } from '../git/types.js';
import type { Hotspot } from '../metrics/hotspots.js';

export interface HotspotJson {
  path: string;
  score: number;
  level: Hotspot['level'];
  commits: number;
  churn: number;
  insertions: number;
  deletions: number;
  authors: number;
  lines: number | null;
  lastTouched: string;
  breakdown: Hotspot['breakdown'];
}

export function hotspotJson(hotspot: Hotspot): HotspotJson {
  return {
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
  };
}

export interface CommitJson {
  hash: string;
  shortHash: string;
  author: string;
  email: string;
  date: string;
  subject: string;
  insertions: number;
  deletions: number;
  files: number;
}

export function commitJson(commit: Commit): CommitJson {
  return {
    hash: commit.hash,
    shortHash: commit.shortHash,
    author: commit.author,
    email: commit.email,
    date: commit.date.toISOString(),
    subject: commit.subject,
    insertions: commit.insertions,
    deletions: commit.deletions,
    files: commit.files.length,
  };
}
