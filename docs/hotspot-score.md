# How the hotspot score works

A hotspot is a file that changes often and changes a lot. That combination is a
useful proxy for technical debt: every touch is a chance to break something, and
large diffs are harder to review.

`git-pulse` computes the score locally from git history. No AI is involved.

## Signals

For every file in the scanned range:

| Signal | Source | Why |
| --- | --- | --- |
| **Churn** | `insertions + deletions` across all commits that touch the file | Total edit volume. |
| **Commits** | Number of commits that touch the file | How often people must reason about it. |
| **Recency** | Age of the last commit that touches the file | Old churn matters less than churn from this month. |
| **Size** | Current line count from the working tree | A 900-line file with the same churn is harder to change than a 30-line file. Line count is a rough complexity proxy. |

Missing size data does not fail the command. Binary files, files over 2 MB and
files that disappeared are scored without the size signal.

## Formula

Each raw signal is scaled between 0 and 1 before weighting. Churn, commits and
size use a log scale so one enormous file does not flatten everything else:

```text
churnNorm   = ln(1 + churn)   / ln(1 + maxChurn)
commitsNorm = ln(1 + commits) / ln(1 + maxCommits)
sizeNorm    = ln(1 + lines)   / ln(1 + maxLines)
recency     = exp(-ageDays / 45)
```

`recency` is `1.0` for a file touched today and about `0.37` after 45 days.

When size data exists:

```text
weighted = 0.40 * churnNorm
         + 0.25 * commitsNorm
         + 0.20 * recency
         + 0.15 * sizeNorm
```

When no candidate has size data, the other weights are rescaled:

```text
weighted = 0.45 * churnNorm + 0.30 * commitsNorm + 0.25 * recency
```

The final score also uses a file-type weight:

```text
score = round(100 * weighted * codeWeight)
```

`codeWeight` adjusts for what kind of file it is:

| File type | Weight | Examples |
| --- | --- | --- |
| Source code | `1.00` | `.ts`, `.py`, `.go`, `.rs`, `.java`, `.vue`, `.css` |
| Tests | `0.75` | `tests/`, `__tests__/`, `*.test.ts`, `*.spec.ts` |
| Docs | `0.50` | `.md`, `.txt`, `.rst` |
| Other | `0.60` | assets, data files, unknown extensions |
| Generated / lock files | `0.15` | `package-lock.json`, `pnpm-lock.yaml`, `dist/`, `vendor/`, `*.min.js` |

A file with zero churn (for example a binary asset touched in an empty diff)
gets a score of `0`.

Scores are capped at `0..100` and grouped for colour:

- **High:** 60 and above
- **Medium:** 30 to 59
- **Low:** below 30

## Worked example

From the demo repository:

```text
src/core.ts     17 commits, 436 churn, 436 lines, touched 6 hours ago
src/cli/index.ts 9 commits,  11 churn,  11 lines, touched 8 hours ago
```

`src/core.ts` dominates every signal: churn and commits are the maximum in the
set, size is the maximum, and it was touched today. It scores 100.

`src/cli/index.ts` has the same recency as the other small files, but only 11
lines of churn. It scores 62: medium-high, but far below the core file.

A 5,000-line lock file with huge churn is multiplied by `0.15`, so it cannot
hide the source files that cause the churn.

## Limits

- The command scans the latest 200 commits by default. Use `--max-commits` for
  more history.
- The dashboard uses the same 200-commit heavy scan. Its heatmap runs a separate
  date-only query capped at 2,000 commits, so a year of activity stays cheap.
- `hotspots` reads line counts for the 100 highest-churn files; the dashboard
  reads the top 60. Files outside that set are scored without the size signal.
- Renames are folded into the new path. Git's numstat output does not keep a
  rename history, so old and new paths can be separate rows in older ranges.
- Merge commits are ignored because `git log --numstat` does not report file
  changes for them unless merge diffs are requested.
- Author counts per file are grouped by git email (falling back to author name),
  so one person using multiple emails counts as multiple authors.
- The score is a heuristic, not a code-quality measure. It cannot see logic
  complexity, test coverage or runtime risk. Use it to decide where to look,
  not as proof that a file is bad. Run `git-pulse hotspots --explain` to inspect
  each file's normalized signal breakdown in the terminal.

## Tests

The pure scoring code lives in `src/metrics/hotspots.ts` and is covered by
`tests/hotspots.test.ts`: normalisation, weight order, recency ties, size
signals, generated-file down-weighting, zero churn, `--explain` output and the
`--top` limit.
