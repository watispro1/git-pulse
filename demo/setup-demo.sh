#!/usr/bin/env bash
# Build a small repository with realistic history for demo/git-pulse.tape.
# The repository is ignored by git and can be recreated at any time.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEMO="$ROOT/demo/demo-repo"

rm -rf "$DEMO"
mkdir -p "$DEMO/src/cli" "$DEMO/tests" "$DEMO/docs"
cd "$DEMO"

git init -q -b main
git config user.name "Alteric Turner"
git config user.email "alteric@example.com"
git config commit.gpgsign false

printf '{\n  "name": "pulse-demo",\n  "version": "0.2.0",\n  "private": true\n}\n' > package.json
printf '# Pulse demo\n\nA small repository used to show git-pulse.\n' > README.md
printf '# Hotspot notes\n\nChurn plus size shows where debt builds.\n' > docs/hotspot-score.md
for n in $(seq 1 380); do echo "export const pulseLine$n = $n;"; done > src/core.ts
printf 'export function greet(name: string) {\n  return `hello ${name}`;\n}\n' > src/cli/index.ts
printf 'import { greet } from "../cli/index";\n\ntest("greet", () => { expect(greet("dev")).toContain("dev"); });\n' > tests/core.test.ts

git add -A
initial_date="$(date -d '-300 days 09:00:00' --iso-8601=seconds)"
GIT_AUTHOR_DATE="$initial_date" GIT_COMMITTER_DATE="$initial_date" git commit -q -m "chore: initial scaffold"

subjects=(
  "feat: add dashboard layout" "fix: handle empty repository" "feat(cli): add json output"
  "docs: update install notes" "refactor: split metrics from rendering" "feat: add 12 month heatmap"
  "fix: detached head label" "perf: cache git log reads" "feat: add changelog grouping"
  "fix(ai): fall back when ollama is down" "feat: add hotspot scoring" "test: cover rename parsing"
  "chore: release v0.2.0" "feat: add sparkline rhythm" "fix: narrow terminal layout"
  "docs: add provider setup"
)
authors=("Alteric Turner|alteric@example.com" "Sam Doe|sam@example.com" "Mia Chen|mia@example.com")

# Oldest commit first, so HEAD is the newest commit as in a real repository.
for i in $(seq 36 -1 0); do
  if [ "$i" -lt 3 ]; then days=0
  elif [ "$i" -lt 10 ]; then days=$((i - 2))
  else days=$((10 + (i - 10) * 11)); fi
  hour=$((8 + ((36 - i) % 9)))
  stamp="$(date -d "-$days days $hour:00:00" --iso-8601=seconds)"
  author="${authors[$((i % 3))]}"
  name="${author%%|*}"
  email="${author##*|}"

  case $((i % 6)) in
    0|1) printf 'export function pulse%s() { return %s; }\n' "$i" "$i" >> src/core.ts ;;
    2) printf 'export const flag%s = true;\n' "$i" >> src/cli/index.ts ;;
    3) printf -- '- demo note %s\n' "$i" >> docs/hotspot-score.md ;;
    4) printf 'test("case %s", () => { expect(%s).toBe(%s); });\n' "$i" "$i" "$i" >> tests/core.test.ts ;;
    5) printf 'Demo line %s.\n' "$i" >> README.md ;;
  esac

  git add -A
  GIT_AUTHOR_NAME="$name" GIT_AUTHOR_EMAIL="$email" \
    GIT_COMMITTER_NAME="$name" GIT_COMMITTER_EMAIL="$email" \
    GIT_AUTHOR_DATE="$stamp" GIT_COMMITTER_DATE="$stamp" \
    git commit -q -m "${subjects[$((i % 16))]}"

  if [ "$i" -eq 6 ]; then git tag v0.2.0; fi
done

echo "Demo repo ready: $DEMO ($(git rev-list --count HEAD) commits)"
