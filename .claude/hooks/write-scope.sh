#!/bin/sh
scope=$1
block() { echo "$scope writer: $1" >&2; exit 2; }
path=$(jq -r '.tool_input.file_path // empty') || block "could not parse tool input (is jq installed?)"
rel=${path#"$CLAUDE_PROJECT_DIR"/}
{ [ -n "$path" ] && [ "$rel" != "$path" ]; } || block "only files inside the project: $path"
case $rel in *..*|.omc/*|*/node_modules/*|server/clones/*|.claude/*) block "path not allowed: $rel" ;; esac

case $scope in
tests)
  case $rel in
    server/test/*.ts|reviewer-core/test/*.ts|mcp/test/*.ts|client/src/*.test.ts|client/src/*.test.tsx) exit 0 ;;
  esac
  block "only test files (server|reviewer-core|mcp/test/**/*.ts, client/src/**/*.test.ts(x)); report source defects instead of fixing them: $rel" ;;
docs)
  case $rel in
    INSIGHTS.md|*/INSIGHTS.md) block "INSIGHTS.md is written only via the engineering-insights skill" ;;
    *CLAUDE.md) block "edit AGENTS.md, never CLAUDE.md" ;;
    */specs/*|docs/agent-prompts/*|docs/skills/*|docs/superpowers/*) block "not a documentation section: $rel" ;;
    README.md|*/README.md|AGENTS.md|*/AGENTS.md|TESTING.md|docs/architecture/*.md|docs/experiments/*.md|server/docs/*.md|client/docs/*.md|reviewer-core/docs/*.md|mcp/docs/*.md|e2e/docs/*.md) exit 0 ;;
  esac
  block "only README.md, AGENTS.md, TESTING.md, docs/architecture|experiments/*.md, <pkg>/docs/**/*.md: $rel" ;;
reports)
  case $rel in .agent-reports/*.md) exit 0 ;; esac
  block "only .agent-reports/<feature>/<agent>.md: $rel" ;;
esac
block "unknown scope '$scope'"
