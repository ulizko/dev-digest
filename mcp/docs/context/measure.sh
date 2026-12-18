#!/usr/bin/env bash
# Records Claude Code's /context for each MCP setup into results/<state>.md,
# keeping the category and MCP tool tables (the rest lists local paths and plugins).
# Needs docker and a GitHub token (GITHUB_PERSONAL_ACCESS_TOKEN, else `gh auth token`).
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
dir=mcp/docs/context
mkdir -p "$dir/results"
export GITHUB_PERSONAL_ACCESS_TOKEN="${GITHUB_PERSONAL_ACCESS_TOKEN:-$(gh auth token)}"

measure() { # state config tool_search
  echo "measuring $1…" >&2
  ENABLE_TOOL_SEARCH="$3" claude -p --strict-mcp-config --mcp-config "$dir/$2" -- "/context" |
    sed '/^### Custom Agents/,$d' >"$dir/results/$1.md"
}

measure 1-baseline devdigest-only.json false
measure 2-github-all github-all.json false
measure 3-github-default github-default.json false
measure 4-github-limited github-limited.json false
measure 5-github-all-tool-search github-all.json true

grep -H -E '^\*\*Tokens:\*\*|^\| MCP tools' "$dir"/results/*.md
