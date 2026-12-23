#!/usr/bin/env bash
# Prints the git tree hash of the working tree (tracked + untracked, not
# ignored) without touching the real index. `git diff <before> <after>` of
# two snapshots is exactly what changed between them.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
tmp_index=$(mktemp)
trap 'rm -f "$tmp_index"' EXIT
cp "$(git rev-parse --git-path index)" "$tmp_index"
GIT_INDEX_FILE=$tmp_index git add -A
GIT_INDEX_FILE=$tmp_index git write-tree
