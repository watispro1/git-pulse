export interface CommitFileChange {
  path: string;
  insertions: number;
  deletions: number;
  binary: boolean;
}

export interface Commit {
  hash: string;
  shortHash: string;
  author: string;
  email: string;
  /** Author date. */
  date: Date;
  subject: string;
  body: string;
  files: CommitFileChange[];
  insertions: number;
  deletions: number;
}

export interface RepoSnapshot {
  root: string;
  branch: string | null;
  detached: boolean;
  head: string | null;
  commits: Commit[];
  /** Commits in this bounded scan, never the size of the whole history. */
  scannedCommits: number;
  /** True when the scan stopped at the commit limit. */
  truncated: boolean;
  maxCommits: number;
}

export type ProviderName = 'ollama' | 'openai' | 'anthropic' | 'google';
