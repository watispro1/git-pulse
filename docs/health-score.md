# How the repository health score works

`git-pulse health` computes a deterministic **0–100 Repository Health Score**
(with a letter grade **A–F**) locally from git history, working-tree status, and
local branch metadata. No AI and no network calls are involved.

Run `git-pulse health --explain` to inspect the exact dimension math and
deductions for your repository directly in the terminal.

## Dimensions

The overall score is the rounded sum of five weighted dimensions:

| Dimension | Weight | What it measures |
| --- | --- | --- |
| **Bus Factor** | `25%` | Contributor concentration (minimum authors covering 50% of commits) and knowledge silos. |
| **Commit Hygiene** | `20%` | Conventional Commit adoption, descriptive subjects, and low WIP/noise commits. |
| **Hotspot Balance** | `20%` | Concentration of high-risk churn hotspots. |
| **Activity Cadence** | `20%` | Recency of commits and 14-day commit activity. |
| **Repo Hygiene** | `15%` | Working-tree cleanliness plus stale and merged local branches. |

```text
weightedPoints = round(dimensionScore * weight) / 100
totalScore     = round(sum(dimensionScore * weight / 100))
```

## Letter grades

| Grade | Score |
| --- | --- |
| **A** | `85–100` |
| **B** | `70–84` |
| **C** | `55–69` |
| **D** | `40–54` |
| **F** | `0–39` |

Per-dimension status colors use `good` (`>= 75`), `warn` (`50–74`), and `risk`
(`< 50`).

## Dimension formulas

### 1. Bus Factor & Knowledge Silos (`25%`)

**Bus factor** is the minimum number of contributors whose commits add up to at
least 50% of the scanned history (`0` for an empty repo).

| Condition | Base score |
| --- | --- |
| Solo repository (`<= 1` author) | `62` (neutral baseline so solo repos are not unfairly crushed, while still reporting bus factor `1`) |
| Multi-author, bus factor `>= 4` | `98` |
| Multi-author, bus factor `3` | `88` |
| Multi-author, bus factor `2` | `76` |
| Multi-author, bus factor `1` | `48` |

**Knowledge silos** are hotspot files with:
- at least `3` commits,
- a hotspot score of at least `25`, and
- a single author accounting for `>= 80%` of commits touching that file.

For multi-author repositories, up to 5 silos are reported and each deducts `5`
points (capped at `-20`, floor `25`):

```text
busScore = max(25, baseScore - min(20, silos.length * 5))
```

### 2. Commit Hygiene (`20%`)

Evaluated on non-merge commits (falling back to all commits if every commit is a
merge):

- **Conventional ratio:** % of subjects matching `feat|fix|perf|docs|refactor|test|build|ci|chore|style|revert|security` with optional scope/breaking marker.
- **Descriptive ratio:** % of subjects with length `>= 12` characters.
- **WIP/noise ratio:** % of subjects starting with `wip`, `temp`, `fixup!`, `squash!`, `asdf`, `test`, `misc`, or dots.

```text
hygieneScore = clamp(0, 100, round(
  conventionalPct * 0.45
  + descriptivePct * 0.45
  + (1 - wipRatio) * 10
))
```

### 3. Hotspot Balance (`20%`)

Uses the top 20 hotspots computed from the top 60 churned files:

- If there are high-risk hotspots (`score >= 60`):
  `hotspotScore = max(30, 92 - highHotspots * 12 - max(0, maxHotspotScore - 75))`
- Else if `maxHotspotScore >= 40`: `82`
- Else: `95`

### 4. Activity Cadence (`20%`)

Based on the age of the most recent commit and commits in the last 14 days:

| Condition | Score |
| --- | --- |
| Last commit `<= 3d` ago and `>= 3` commits in last 14d | `95` |
| Last commit `<= 7d` ago and `>= 1` commit in last 14d | `84` |
| Last commit `<= 30d` ago | `68` |
| Last commit `31–90d` ago | `45` |
| Last commit `> 90d` ago | `25` |

### 5. Repo Hygiene (`15%`)

Starts at `100` (floor `20`) and deducts for local clutter:

- **Uncommitted changes** (`staged + unstaged + untracked`): `-min(25, ceil(dirtyCount * 2.5))`
- **Stale local branches** (non-current branches older than `--stale-days`, default `30`): `-min(30, staleCount * 6)`
- **Merged local branches** (non-current branches already merged into base): `-min(15, mergedCount * 4)`

## Worked example

For a solo repository with 1 conventional commit made today, clean working tree,
and no stale branches:

- Bus Factor: `62 × 25% = 15.5/25`
- Commit Hygiene: `100 × 20% = 20/20`
- Hotspot Balance: `95 × 20% = 19/20`
- Activity Cadence: `84 × 20% = 16.8/20`
- Repo Hygiene: `100 × 15% = 15/15`
- **Total:** `round(86.3) = 86` (**Grade A**)

## Limits

- **Scan window:** `health` scans the latest 300 commits by default. Use
  `--max-commits` to inspect more history.
- **Author identity:** Contributors are grouped by git email (falling back to
  author name when email is empty). One developer committing with two different
  emails counts as two authors and can inflate bus factor.
- **Merge commits:** Merge commits are excluded from Commit Hygiene so automated
  GitHub/GitLab merge messages do not penalize the ratio.
- **Non-conventional repos:** Repositories that do not use Conventional Commits
  will score lower on Commit Hygiene by design; treat the score as a convention
  signal, not a verdict on code quality.
- **Renamed files:** Knowledge silos are computed per path from `git log --numstat`,
  so a renamed file splits history between old and new paths.
- **Heuristic, not truth:** A high grade does not guarantee test coverage or
  architectural soundness, and a low cadence score on a stable, finished library
  is completely normal.

## Tests

The pure scoring code lives in `src/metrics/health.ts` and is covered by
`tests/health.test.ts`.
