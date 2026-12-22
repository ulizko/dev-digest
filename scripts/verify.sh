#!/usr/bin/env bash
#
# One deterministic check run for agents and humans; prints one line per check.
#
#   ./scripts/verify.sh server client     # typecheck + unit tests + rules
#   ./scripts/verify.sh server --it       # also server *.it.test.ts (Docker)
#   ./scripts/verify.sh --rules           # architecture grep rules only
#
# A passing run is cached by the working-tree hash (tracked + untracked, not
# ignored): the same code and arguments print the saved result instead of
# re-running. Failures are never cached, so a re-run retries them.
# Cache and logs: .agent-reports/verify/ (gitignored).

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PKGS=()
FILES=()
IT=0
RULES_ONLY=0
IN_FILES=0
for arg in "$@"; do
  if [ $IN_FILES -eq 1 ]; then FILES+=("$arg"); continue; fi
  case $arg in
    server|client|reviewer-core|mcp) PKGS+=("$arg") ;;
    --it) IT=1 ;;
    --rules) RULES_ONLY=1 ;;
    --files) IN_FILES=1 ;;
    *) echo "unknown argument: $arg (packages: server client reviewer-core mcp; flags: --it --rules --files <test files>)" >&2; exit 2 ;;
  esac
done
usage="usage: $0 <server|client|reviewer-core|mcp>... [--it] | <one package> --files <test files relative to it> | --rules"
if [ ${#PKGS[@]} -eq 0 ] && [ $RULES_ONLY -eq 0 ]; then
  echo "$usage" >&2
  exit 2
fi
if [ $IN_FILES -eq 1 ] && { [ ${#PKGS[@]} -ne 1 ] || [ ${#FILES[@]} -eq 0 ]; }; then
  echo "$usage" >&2
  exit 2
fi
for f in ${FILES[@]+"${FILES[@]}"}; do
  case $f in -*|*..*|/*) echo "--files takes test paths inside the package: $f" >&2; exit 2 ;; esac
  [ -f "$ROOT/${PKGS[0]}/$f" ] || { echo "--files: no such file ${PKGS[0]}/$f" >&2; exit 2; }
done

LOGDIR="$ROOT/.agent-reports/verify"
FAILS=0
SKIPS=0
OUT=""

line() { OUT+="$1"$'\n'; printf '%s\n' "$1"; }

rule() {
  local name=$1 hits=$2
  if [ -z "$hits" ]; then
    line "PASS rule: $name"
  else
    FAILS=$((FAILS + 1))
    line "FAIL rule: $name"
    line "$(printf '%s\n' "$hits" | head -20 | sed 's/^/  /')"
  fi
}

rules() {
  rule "client imports @devdigest/shared as types only" "$(
    find client/src -path client/src/vendor/shared -prune -o \( -name '*.ts' -o -name '*.tsx' \) -print |
      xargs perl -0ne 'while(/import\s+(?!type\b)[^;]*?from\s+["\x27]\@devdigest\/shared["\x27]/g){print "$ARGV\n"}' | sort -u
  )"
  rule "client calls fetch() only in src/lib/api.ts" "$(
    grep -rnE '\bfetch\(' client/src --exclude='*.test.ts' --exclude='*.test.tsx' |
      grep -vE '^client/src/(lib/api\.ts|vendor/shared/)'
  )"
  rule "reviewer-core does not import server or client" "$(
    grep -rnE "from ['\"](\.\./)+(server|client)/|@devdigest/(api|web)" reviewer-core/src
  )"
  rule "'use client' modules read only NEXT_PUBLIC_ env vars" "$(
    grep -rlE "^['\"]use client['\"]" client/src | while read -r f; do
      grep -nHE 'process\.env\.[A-Z_]+' "$f" | grep -v NEXT_PUBLIC_
    done
  )"
  rule "server and client vendor/shared are identical" "$(diff -rq server/src/vendor/shared client/src/vendor/shared)"
}

if [ $RULES_ONLY -eq 1 ]; then
  rules
  [ $FAILS -eq 0 ]
  exit
fi

tmp_index=$(mktemp)
cp "$(git rev-parse --git-path index)" "$tmp_index"
GIT_INDEX_FILE=$tmp_index git add -A
tree=$(GIT_INDEX_FILE=$tmp_index git write-tree)
rm -f "$tmp_index"
key="$tree-$(printf '%s ' "${PKGS[@]}" "it=$IT" | shasum | cut -c1-12)"
cache="$LOGDIR/$key.txt"

if [ ${#FILES[@]} -eq 0 ] && [ -f "$cache" ]; then
  echo "cached: same tree $tree and arguments, not re-run"
  cat "$cache"
  exit 0
fi

mkdir -p "$LOGDIR"

check() {
  local name=$1 dir=$2; shift 2
  local log="$LOGDIR/$key.$(printf '%s' "$name" | tr ' /' '__').log"
  local t0=$SECONDS
  if (cd "$dir" && "$@") >"$log" 2>&1; then
    local summary
    summary=$(grep -E '^ +Tests +[0-9]' "$log" | tail -1 | sed -E 's/^ +//')
    if [[ $summary == *skipped* && $summary != *passed* ]]; then
      SKIPS=$((SKIPS + 1))
      line "SKIP $name ($((SECONDS - t0))s) · $summary — nothing ran (no Docker?); not cached"
    else
      line "PASS $name ($((SECONDS - t0))s)${summary:+ · $summary}"
    fi
  else
    FAILS=$((FAILS + 1))
    line "FAIL $name ($((SECONDS - t0))s) · log: ${log#"$ROOT"/}"
    line "$(grep -E 'error TS|FAIL|✗|×|AssertionError|Error:|No test files found' "$log" | head -15 | sed 's/^/  /')"
  fi
}

if [ ${#FILES[@]} -gt 0 ]; then
  pkg=${PKGS[0]}
  case $pkg in
    server|client) check "$pkg typecheck" "$pkg" pnpm typecheck
                   check "$pkg tests: ${FILES[*]}" "$pkg" pnpm exec vitest run "${FILES[@]}" ;;
    *) check "$pkg typecheck" "$pkg" npm run typecheck
       check "$pkg tests: ${FILES[*]}" "$pkg" npx vitest run "${FILES[@]}" ;;
  esac
  line "tree $tree · $FAILS failed · $SKIPS skipped · files only, run the full check last"
  [ $FAILS -eq 0 ]
  exit
fi

for pkg in "${PKGS[@]}"; do
  case $pkg in
    server)
      check "server typecheck" server pnpm typecheck
      check "server unit" server pnpm exec vitest run --exclude '**/*.it.test.ts'
      [ $IT -eq 1 ] && check "server integration" server pnpm exec vitest run .it.test
      ;;
    client)
      check "client typecheck" client pnpm typecheck
      check "client test" client pnpm exec vitest run
      ;;
    reviewer-core|mcp)
      check "$pkg typecheck" "$pkg" npm run typecheck
      check "$pkg test" "$pkg" npm test
      ;;
  esac
done
rules

line "tree $tree · $FAILS failed · $SKIPS skipped"
[ $FAILS -eq 0 ] || exit 1
[ $SKIPS -eq 0 ] && printf '%s' "$OUT" >"$cache"
exit 0
