<div align="center">

# git-pulse

**Your terminal's morning coffee for Git repositories.**

A fast, offline terminal dashboard, standup report and changelog draft for any local Git repo.
Zero config. No telemetry. AI is optional.

</div>

<p align="center">
  <img src="demo/git-pulse.gif" alt="git-pulse dashboard, standup and hotspots demo" width="100%">
</p>

`git-pulse` reads your local `.git` directory with plain git commands. It never contacts the network unless you ask for AI output and choose a cloud provider.

> The checked-in GIF is a real [VHS](https://github.com/charmbracelet/vhs) recording of the demo repository, made with [`demo/git-pulse.tape`](demo/git-pulse.tape); see [Demo GIF](#demo-gif) to record it again.

## Why git-pulse

- **Instant:** one command shows today, this week, your streak, working-tree status, health grade, commit mix, a 12-month heatmap, busy hours and the files that churn the most.
- **Useful in a meeting:** `standup` turns recent commits into review-ready bullets (`--author me`, `--format slack|markdown`, `--copy`, or `--ai`).
- **Actionable architecture signals:** `health` scores repository health (0–100, bus factor & knowledge silos), `coupling` detects files that repeatedly change together, `velocity` tracks weekly commit momentum, and `branches` flags stale/merged local branches.
- **Honest about debt:** `hotspots` ranks files by churn, size and recency with optional `--since` and `--path` filters.
- **Ready for review:** `review` summarizes your branch changes against `main`, `compare` shows commits between two refs, and `stats --author` focuses on one person.
- **Works anywhere:** pass `-C, --cwd <path>` on any command to inspect another repository without `cd`ing into it.
- **Easy to set up:** `doctor` checks your setup, `init` creates a config file, and `completions` adds shell completion.
- **Private by default:** local git only. No account, no telemetry, no data leaves the machine unless you pick a cloud AI provider.

## Requirements

- Node.js 20.12 or newer (20, 22 and 24 are supported)
- Git 2.23 or newer

## Install

Use it with no install:

```bash
npx @watispro1/gitpulse
```

Or install it globally:

```bash
npm install -g @watispro1/gitpulse
```

Both give you the `git-pulse` command. Or build it from source:

```bash
git clone https://github.com/watispro1/git-pulse.git
cd git-pulse
npm install
npm run build
npm link          # makes `git-pulse` available on your PATH
```

## Quick start

```bash
cd /path/to/your/repo
git-pulse
```

You can also run `npx @watispro1/gitpulse` from the repository. No config, no key, no network. This is the real output of the demo repository in a 100-column terminal; your numbers will differ:

```text
  ╭──────────────────────────────────────────────────────────────────────────────╮
  │  git-pulse · demo-repo                                                       │
  │  main · 38 commits · 36 active days                                          │
  ╰──────────────────────────────────────────────────────────────────────────────╯

  TODAY                                           THIS WEEK
  3 commits                                       9 commits
  +3 -0                                           +9 -0
  2 files · 3 authors                             5 files · 3 authors

  STREAK  8 days ● · active today    LAST COMMIT  10h ago

  LAST 7 DAYS  ▃▃▃▃▃▃█  9 commits

  ACTIVITY · last 12 months ─────────────────────────────────────────────────────────── 38 commits

     Jan Feb Mar  Apr May  Jun Jul Aug  Sep Oct Nov  Dec
     ··········░··········░··········░··········░·····░
Mon  ·············░··········░··········░··········░·░▓
     ······░·········░··········░··········░·········░
Wed  ········░··········░··········░··········░······░
    ············░··········░··········░··········░···░
Fri ···············░··········░··········░··········░░
    ·······░··········░··········░··········░········░
    Less · ░ ▒ ▓ █ More  · 38 commits

  COMMIT RHYTHM · last 30 days ──────────────────────────────────────────────────────── 12 commits
  ▁▁▁▁▁▁▁▁▃▁▁▁▁▁▁▁▁▁▁▃▁▁▃▃▃▃▃▃▃█
  2026-11-15 → 2026-12-14

  BUSIEST HOURS ─────────────────────────────────────────────────────────────────────── local time
  00 ▁▁▁▁▁▁▁▁██▇▇▇▇▇▇▇▁▁▁▁▁▁▁ 23    peak 08:00 · 5 commits

  HOTSPOTS · churn × size × recency ──────────────────────────────────────────────────────── top 5
  SCORE           FILE                                     COMMITS    CHURN   LINES      LAST
  ██████████ 100  src/core.ts                                   14      393     393    2h ago
  ██████░░░░ 60   src/cli/index.ts                               7        9       9    3h ago
  █████░░░░░ 45   tests/core.test.ts                             7        9       9    2d ago
  ███░░░░░░░ 30   docs/hotspot-score.md                          7        9       9    1d ago
  ███░░░░░░░ 29   README.md                                      7        9       9    3d ago

  TOP AUTHORS ──────────────────────────────────────────────────────────────────────────── 3 total
  AUTHOR                          COMMITS            CHANGED
  Alteric Turner                       14            +410 -0
  Sam Doe                              12             +12 -0
  Mia Chen                             12             +12 -0

  Local only · no telemetry · git-pulse
```

The heatmap uses one cell per day on narrow terminals and two on wide ones, so it never wraps.

## Commands

### `git-pulse`

Dashboard for the current repository. This is also the default when you run `git-pulse` with no command.

```bash
git-pulse
git-pulse --json                 # machine-readable dashboard
git-pulse --max-commits 10000    # scan more history
```

Default history reads are capped so the CLI stays fast on very large monorepos:

| Command | Default scan |
| --- | --- |
| `git-pulse` dashboard | 200 commits (plus a date-only query capped at 2,000 for the heatmap) |
| `git-pulse hotspots` | 200 commits |
| `git-pulse review` | 200 commits |
| `git-pulse health` | 300 commits |
| `git-pulse coupling` | 300 commits |
| `git-pulse standup` | 500 commits |
| `git-pulse changelog` | 500 commits |
| `git-pulse compare` | 500 commits |
| `git-pulse stats` | 500 commits |
| `git-pulse velocity` | 500 commits |

`--max-commits` overrides the heavy cap for one run. A note appears when a scan is truncated, and the header shows `latest N commits`. The heatmap query asks git for dates only, so it never loads full commit metadata for a year of history.

On a synthetic 5,000-commit, 200-file repository (Node 24, warm cache), the dashboard completed in about 164 ms, `standup` in 130 ms and `hotspots` in 126 ms. Timings depend on the machine and the repository.

### `git-pulse standup [--since 24h|7d|<date>] [--author <query|me>] [--format terminal|markdown|slack] [--ai] [--copy]`

Local bullets are deterministic: the same commits always give the same report. Filter to your own commits with `--author me` (uses your `git config` identity), or format directly for Slack/Markdown with `--format slack` or `--format markdown`. If no AI is configured, the report includes formatted, grouped commit subjects as a clean fallback.

```text
  STANDUP · last 7 days
  repo demo-repo · main

  • Shipped 9 commits across 5 files (+9 / -0).
  • Added 4 features and fixed 2 bugs.
  • Added: Add dashboard layout; Add json output; Add 12 month heatmap.
  • Changed: Split metrics from rendering.
  • Most activity in src: 4 commits (+4 / -0).
  • Top contributors: Alteric Turner (3), Sam Doe (3), Mia Chen (3).
  • Active on 7 of 7 days. On main.
  • Latest: "feat: add dashboard layout" by Alteric Turner.

  9 commits · 5 files · +9 -0
  Local report · deterministic, no AI
```

Add `--ai` to rewrite the bullets with your configured provider:

```bash
git-pulse standup --since 7d --ai
git-pulse standup --since 2026-11-01 --ai
```

Add `--copy` to copy the same report to the system clipboard with `clipboardy`:

```bash
git-pulse standup --since 7d --copy
git-pulse standup --since 7d --ai --copy
```

On Linux, the clipboard helper (`xclip` or `xsel`) must be installed. If it is missing or the session is headless, `git-pulse` prints a short notice and still prints the report. `--copy` never changes the exit code.

If the provider is missing, offline, or returns JSON that does not match the schema, you get a clear message and the local report instead of a crash.

### `git-pulse changelog [--since <tag|date>] [--ai] [--write]`

Without `--since`, the range starts at the newest tag. Only `feat`-style changes are grouped; merge commits and release noise are skipped.

```text
  CHANGELOG DRAFT · since v0.2.0
  repo demo-repo · main

# Changelog draft

> since v0.2.0 · 6 commits
> Generated by git-pulse (local, no AI)

## Added

- Add dashboard layout (`8af0802`)
- Add json output (`9427558`)
- Add 12 month heatmap (`0ec0320`)

## Changed

- Split metrics from rendering (`db7b311`)

## Fixed

- Handle empty repository (`fa63e8d`)

## Documentation

- Update install notes (`4d6ca17`)
```

```bash
git-pulse changelog --since v1.0.0
git-pulse changelog --since 2026-01-01 --ai
git-pulse changelog --ai --write       # saves CHANGELOG.draft.md in the repo root
```

`--ai` asks the model to merge related commits into semantic groups. The local grouping is still what you fall back to.

### `git-pulse hotspots [--top 10] [--since <when>] [--path <prefix>] [--explain]`

```text
  HOTSPOTS
  repo demo-repo · main

  RANKED BY CHURN × SIZE × RECENCY ──────────────────────────────── 6 files · 38 commits
  SCORE           FILE                                     COMMITS    CHURN   LINES      LAST
  ██████████ 100  src/core.ts                                   14      393     393    2h ago
  ██████░░░░ 60   src/cli/index.ts                               7        9       9    3h ago
  █████░░░░░ 45   tests/core.test.ts                             7        9       9    2d ago
  ███░░░░░░░ 30   docs/hotspot-score.md                          7        9        9    1d ago
  ███░░░░░░░ 29   README.md                                      7        9       9    3d ago

  Score: 40% churn, 25% commits, 20% recency, 15% size, weighted by file type. Run with --explain or see docs/hotspot-score.md.
```

No AI is used. Lock files, generated bundles and docs are weighted down. Filter by time window (`--since 30d`) or folder (`--path src/`), or pass `--explain` for the per-file signal breakdown and limits. The full formula is in [docs/hotspot-score.md](docs/hotspot-score.md).

### `git-pulse health [--stale-days 30] [--explain]`

Computes a transparent **0–100 Repository Health Score (Grade A–F)** across five weighted dimensions:

- **Bus Factor (25%):** minimum contributors covering 50% of commits, plus knowledge silos (high-churn files owned >= 80% by one author).
- **Commit Hygiene (20%):** Conventional Commit adoption, descriptive subjects and WIP noise ratio.
- **Hotspot Balance (20%):** high-risk churn concentration.
- **Activity Cadence (20%):** recent 14-day activity vs prior 14 days.
- **Repo Hygiene (15%):** working-tree cleanliness and stale/merged local branches.

Pass `--explain` to print per-dimension math, deductions and caveats. Full formula and thresholds are in [docs/health-score.md](docs/health-score.md).

```bash
git-pulse health
git-pulse health --explain
git-pulse health --stale-days 14 --json
```

### `git-pulse coupling [--top 10] [--min-commits 2] [--explain]`

Detects **temporal (change) coupling** — pairs of files that repeatedly change together in the same commits. Flags cross-directory hidden coupling and skips large bulk/formatting commits (> 40 files) so noise stays out. Pass `--explain` for per-pair commit counts, Jaccard overlap and limits, or read [docs/coupling.md](docs/coupling.md).

```bash
git-pulse coupling
git-pulse coupling --explain
git-pulse coupling --top 15 --min-commits 3 --json
```

### `git-pulse branches [--base <ref>] [--stale-days 30]`

Inspects local branches with status (`current`, `active`, `merged`, `stale`), ahead/behind counts relative to `main`/`master`, last commit age and author. Highlights branches already merged and safe to prune.

```bash
git-pulse branches
git-pulse branches --stale-days 14 --json
```

### `git-pulse velocity [--weeks 8]`

Tracks weekly commit cadence, lines added/removed, active contributors and momentum trend (`accelerating`, `steady`, or `cooling`) over the last 2–26 weeks.

```bash
git-pulse velocity
git-pulse velocity --weeks 12 --json
```

### `git-pulse review [--base <ref>]`

Summarizes the commits on your branch that are not on the base branch. The default base is `main`, then `master`. Pass `--base` to choose another ref.

```bash
git-pulse review                   # changes since main (or master)
git-pulse review --base develop    # changes since develop
git-pulse review --json
git-pulse review --max-commits 500
```

The report shows totals, review focus notes, changed files with churn and optional hotspot scores, authors, and commits. If the branch has no commits ahead of the base, it says so and exits `0`.

### `git-pulse compare <from> <to>`

Shows commits in `from..to`, with totals, changed files, authors and the commit list.

```bash
git-pulse compare v0.1.0 v0.1.1
git-pulse compare main feature/login --json
```

Both refs must exist. The command reads local history only and uses the same 500-commit cap as `changelog`.

### `git-pulse stats [--author <query>] [--since <when>]`

Shows totals, authors, repository areas and top touched files for the scanned history. `--author` matches a name or email address, ignoring case.

```bash
git-pulse stats
git-pulse stats --author "Ada"
git-pulse stats --author "ada@example.com" --since 30d
git-pulse stats --author "Ada" --json
```

If no commits match the filter, the report shows zero totals and says so. `--since` accepts the same values as `standup` (`24h`, `7d`, a date and so on).

### `git-pulse doctor`

Checks the local setup without network access or AI calls:

- Node.js version against the package requirement.
- Git availability.
- Whether the current directory is a Git repository, plus branch and working tree state.
- Config file presence and validity.
- Selected AI provider readiness and optional package availability.
- Clipboard helper availability on Linux.

```bash
git-pulse doctor
git-pulse doctor --json
```

Warnings do not fail the command. A failed critical check sets exit code `1`.

### `git-pulse init`

Creates a config file at the standard config path with mode `600`. In an interactive terminal it walks through provider, model and an optional hidden API key. In scripts, pass flags instead:

```bash
git-pulse init
git-pulse init --provider ollama --model llama3.2
git-pulse init --provider openai --model gpt-4o-mini
```

If a config file already exists, `init` keeps it and tells you to use `--force` to overwrite. API keys are never printed.

### `git-pulse completions <shell>`

Prints completion code for `bash`, `zsh`, `fish` or `powershell`.

```bash
# bash
eval "$(git-pulse completions bash)"

# zsh
eval "$(git-pulse completions zsh)"

# fish
git-pulse completions fish | source
```

### `git-pulse config`

```text
  CONFIGURATION

  path      /home/you/.config/git-pulse/config.json
  provider  ollama
  model     llama3.2
  base url  http://localhost:11434

  API KEYS
  openai      not set                 OPENAI_API_KEY
  anthropic   not set                 ANTHROPIC_API_KEY
  google      not set                 GOOGLE_GENERATIVE_AI_API_KEY

  Keys are never printed. Environment variables win over the config file.
```

```bash
git-pulse config                                  # show settings
git-pulse config setup                            # interactive provider walkthrough
git-pulse config set provider openai
git-pulse config set model gpt-4o-mini
git-pulse config set api-key                      # hidden prompt
git-pulse config set ollama-url http://box:11434
git-pulse config path
git-pulse config unset api-key
```

`config set provider` also resets the model to that provider's default. API keys are written with mode `600` and are never printed or logged. Keys passed as a command argument can end up in your shell history, so prefer the hidden prompt or an environment variable.

### `--json`

All reporting commands accept `--json` (before or after the command), including `review`, `compare`, `stats`, `doctor`, `init`, `completions` and `config`. Output is a single JSON document on stdout; warnings stay on stderr.

```bash
git-pulse hotspots --top 3 --json
```

```json
{
  "command": "hotspots",
  "repo": {
    "name": "my-repo",
    "branch": "main",
    "scannedCommits": 49,
    "maxCommits": 200,
    "truncated": false
  },
  "totals": { "commits": 49, "insertions": 420, "deletions": 88 },
  "hotspots": [
    { "path": "src/core.ts", "score": 100, "commits": 17, "churn": 436 }
  ]
}
```

## AI setup

AI is optional and only touches two commands: `standup --ai` and `changelog --ai`. Without `--ai`, no AI package is loaded and nothing leaves the machine.

### Ollama (local, default when chosen)

```bash
ollama serve
ollama pull llama3.2
git-pulse config set provider ollama
git-pulse standup --since 7d --ai
```

Point at a remote Ollama with `git-pulse config set ollama-url http://host:11434` or `OLLAMA_BASE_URL`.

### Cloud providers

| Provider | API key environment variable | Default model | First command |
| --- | --- | --- | --- |
| OpenAI | `OPENAI_API_KEY` | `gpt-4o-mini` | `git-pulse config set provider openai` |
| Anthropic | `ANTHROPIC_API_KEY` | `claude-sonnet-4-5` | `git-pulse config set provider anthropic` |
| Google Gemini | `GOOGLE_GENERATIVE_AI_API_KEY` | `gemini-2.5-flash` | `git-pulse config set provider google` |
| Ollama | none | `llama3.2` | `git-pulse config set provider ollama` |

Environment variables win over the config file. You can also switch for one run with `GIT_PULSE_PROVIDER` and `GIT_PULSE_MODEL`.

Failures are soft: if a key is missing, a package is absent, or Ollama is not running, `git-pulse` prints one clear notice and prints the local report. Exit code stays `0` for the fallback.

## Configuration

Config path:

- Linux/macOS: `$XDG_CONFIG_HOME/git-pulse/config.json`, or `~/.config/git-pulse/config.json`
- Windows: `%APPDATA%\git-pulse\config.json`
- Override for scripts: `GIT_PULSE_CONFIG=/path/to/config.json`

Format (all fields are optional — zero-config works out of the box):

```json
{
  "provider": "ollama",
  "model": "llama3.2",
  "ollamaBaseUrl": "http://localhost:11434",
  "defaultBranch": "develop",
  "ignorePaths": ["generated/", "*.snap", "package-lock.json"],
  "authorAliases": {
    "ada@work.com": ["ada@personal.com", "123+ada@users.noreply.github.com"]
  },
  "apiKeys": {
    "openai": "sk-...",
    "anthropic": "sk-ant-...",
    "google": "AIza..."
  }
}
```

Optional per-repo `.git-pulse.json` at the repository root can override `defaultBranch`, `ignorePaths` (merged with global), and `authorAliases` (merged with global). API keys and AI provider settings are strictly global-only and ignored if placed in `.git-pulse.json`.

```bash
git-pulse config set default-branch develop
git-pulse config set ignore-paths "generated/,*.snap"
git-pulse config set author-alias "ada@work.com=ada@personal.com"
```

Use environment variables and the hidden prompt instead of committing or pasting keys. The global file lives outside your repository and is created with mode `600`.

## Privacy

- No telemetry, analytics, accounts or update checks.
- Only local `git` commands run in normal use.
- With `--ai` and a cloud provider, commit subjects, authors and dates are sent to that provider. The same is true for the prompt. Nothing else is sent.
- With Ollama, the prompt stays on your machine or your own server.
- `--write` is the only command that writes inside your repository (`CHANGELOG.draft.md`).

## Edge cases

- Not a Git repository: clear error with exit code `1`.
- Empty repository: friendly empty state; other commands explain what is missing.
- One commit or no commits in the window: valid output, no division by zero.
- Detached HEAD: shown as `detached at <hash>`.
- Large repositories: bounded scans (200 for dashboard/hotspots/review, 500 for standup/changelog/compare/stats, 2,000 dates for the heatmap). A note appears when a heavy scan is truncated; `--max-commits` raises the heavy cap.
- No file changes in history: hotspot table says so instead of showing an empty table.

## Development

```bash
npm install
npm test          # vitest: metrics, git parsing, changelog, hotspots, config, real-git integration
npm run typecheck
npm run build     # tsup -> dist/index.js
node dist/index.js
```

Source layout:

- `src/cli` — command wiring (`commander`, `@clack/prompts`)
- `src/git` — repository reads with `simple-git` and a pure log/numstat parser
- `src/metrics` — pure stats: streaks, churn, hotspots, heatmap, changelog grouping
- `src/ai` — provider abstraction, prompts, graceful fallback
- `src/ui` — tables, sparklines, heatmap and dashboard rendering
- `src/config` — config file, key resolution, safe views

Pure logic has no rendering imports. Remove a table and its tests still pass.

The static landing page and docs site live in `site/`. Preview them locally with:

```bash
python3 -m http.server 4173 --directory site
# open http://localhost:4173/
```

## Coding standards

These rules apply to every change in this repository. They are part of code review, not suggestions.

1. **Strict TypeScript, no `any`.** External config files and LLM JSON outputs are validated with Zod. Use `unknown` at boundaries and narrow it. A schema failure must produce a typed error, not a crash.
2. **Graceful degradation.** AI is always optional. If there is no key and no local Ollama, `standup` and `changelog` fall back to formatted, grouped commit data and exit `0`. Never make the local report depend on a provider.
3. **Speed first.** Never read whole repository histories by default. Cap git log queries (for example `--since="7 days ago"` or `-n 200`). The dashboard and hotspots use 200 commits, standup and changelog use 500, and the heatmap uses a separate date-only query capped at 2,000. The CLI should finish in under 300ms on a very large monorepo.
4. **Friendly errors.** Catch Git failures, including running outside a `.git` directory, and show an actionable message. In an interactive terminal, errors and AI warnings go through `@clack/prompts`; JSON and piped output stay clean.
5. **Test the behaviour.** Add or update tests for new caps, fallback paths, validation and parsing. Keep `npm test`, `npm run typecheck` and `npm run build` green.

How the rules are enforced:

- `tests/standards.test.ts` scans source and tests for explicit `any`, checks the strict compiler flag, the capped defaults, the `bin` entry, the shebang and the workflow files.
- `tests/config.test.ts` covers per-field Zod fallbacks, unknown fields and broken files.
- `tests/ai-schemas.test.ts` covers valid JSON, fenced/prose JSON, wrong shapes and invalid section titles.
- `tests/clipboard.test.ts` covers clipboard success and a missing helper.
- `tests/metrics.test.ts` asserts the no-AI grouped commit fallback.

## Demo GIF

The checked-in recording is made with [Charmbracelet VHS](https://github.com/charmbracelet/vhs). VHS needs `ttyd`, `ffmpeg` and a Chromium browser.

```bash
npm install
npm run build
vhs demo/git-pulse.tape
```

The tape recreates `demo/demo-repo` through `demo/setup-demo.sh` and records the dashboard, a standup and the hotspots table. It writes `demo/git-pulse.gif` at 1200×1080. The demo repository is gitignored; the generated GIF is committed so the README works on GitHub and npm.

## Automation

- `.github/workflows/ci.yml` runs `npm ci`, typecheck, tests and build on Linux, Windows and macOS with Node 20, 22 and 24 for pushes to `main` and pull requests. `tests/performance.test.ts` builds a synthetic 4,000-commit repository and guards the 200-commit dashboard read and 2,000-date heatmap read against regressions.
- `.github/workflows/pr-summary.yml` runs the root composite Action on pull requests. It builds the local package, runs `git-pulse review --base <base SHA> --json`, and posts or updates a summary comment.
- `.github/workflows/publish.yml` publishes to npm when a GitHub release is published, or when started manually. Add an `NPM_TOKEN` repository secret with publish access. It uses npm provenance and does not run on ordinary pushes.

Use the action in another repository by adding a workflow like this:

```yaml
name: PR summary
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  summary:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: watispro1/git-pulse@v0.4.0
        with:
          base: ${{ github.event.pull_request.base.sha }}
```

The action inputs are `base` (default `main`), `comment` (default `true`) and `github-token` (defaults to the workflow token). The comment step skips fork pull requests when the token is read-only.

No publish or release is performed by the development workflow itself. The owner controls both.

## Contributing

Small, focused pull requests are welcome.

1. Fork and branch from `main`.
2. Read [Coding standards](#coding-standards) first.
3. Add or update a test for the change.
4. Run `npm test`, `npm run typecheck` and `npm run build`.
5. Keep output offline-first and add no telemetry.
6. Use clear commit subjects (`feat:`, `fix:`, `docs:` and so on); the changelog command uses them.

Open an issue for a new provider, a metric or a terminal portability problem. Screenshots of the dashboard in your terminal help a lot.

## Licence

MIT © 2026 Alteric Turner

GitHub: [watispro1/git-pulse](https://github.com/watispro1/git-pulse)
