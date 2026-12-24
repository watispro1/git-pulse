# How temporal coupling works

Temporal (change) coupling finds pairs of files that repeatedly change together
in the same commits. When two files in different directories always have to be
edited together, they often share an implicit contract or hidden dependency.

`git-pulse coupling` computes this locally from git history. No AI and no AST
parsing are involved. Run `git-pulse coupling --explain` to see per-pair commit
counts, Jaccard overlap, and limits right in your terminal.

## Signals & formulas

For every scanned commit touching between `2` and `40` unique files:

- `coChanges`: number of commits that touched **both** `fileA` and `fileB`.
- `commitsA`: total analyzed commits that touched `fileA`.
- `commitsB`: total analyzed commits that touched `fileB`.

From those counts, `git-pulse` computes two complementary percentages:

```text
couplingPercent = round(100 * coChanges / min(commitsA, commitsB))
jaccardPercent  = round(100 * coChanges / (commitsA + commitsB - coChanges))
```

- **Coupling %** is asymmetric containment: *"When the less-frequently changed
  file changes, how often does the other file change too?"* Useful for spotting
  a small module that always drags along a core file (or a test file).
- **Jaccard %** is symmetric overlap: *"Out of all commits touching either file,
  what share touched both?"* Useful for distinguishing tight mutual coupling from
  a file that changes once in a while alongside a very busy file.

Pairs are filtered by `--min-commits` (default `2`) and sorted by `coChanges`,
then `couplingPercent`, then `jaccardPercent`.

## Cross-directory flag

Each pair is tagged `cross-dir` when `fileA` and `fileB` have different parent
directories, or `same-dir` when they live in the same folder. Cross-directory
coupling is highlighted because co-changes inside the same directory are often
expected, whereas co-changes across distant folders are more likely to be
hidden architectural coupling.

## Bulk-commit filter

Commits that touch more than **40 files** are skipped automatically and counted
in `skippedBulkCommits`. This prevents repo-wide formatting runs, dependency
sweeps, or mass renames from creating false coupling between unrelated files.

## Worked example

Suppose over 10 commits:
- `src/auth/login.ts` changed in `3` commits.
- `tests/auth.test.ts` changed in `2` commits.
- Both changed together in `2` commits.

```text
couplingPercent = round(100 * 2 / min(3, 2))      = 100%
jaccardPercent  = round(100 * 2 / (3 + 2 - 2))    = 67%
scope           = cross-dir (src/auth vs tests)
```

Every time `tests/auth.test.ts` changed, `src/auth/login.ts` also changed
(`100%` coupling), and 2 out of 3 total commits touching either file touched
both (`67%` Jaccard).

## Limits

- **Scan window:** `coupling` scans the latest 300 commits by default. Use
  `--max-commits` to inspect a longer history.
- **Renames:** Git's numstat output reports each path at commit time, so renamed
  files split their history across old and new paths.
- **Squash merges:** Large squash-merged PRs bundle multiple logical changes into
  one commit, which can artificially couple unrelated files if the commit touches
  `<= 40` files.
- **Small formatting commits:** Sweeps touching `<= 40` files are not filtered
  by the bulk-commit guard.
- **Not all coupling is bad:** Source + test pairs (`src/foo.ts` ↔ `tests/foo.test.ts`)
  or schema + migration pairs are expected to change together. Look for
  unexpected `cross-dir` pairs between unrelated domains.

## Tests

The pure coupling code lives in `src/metrics/coupling.ts` and is covered by
`tests/coupling.test.ts`.
