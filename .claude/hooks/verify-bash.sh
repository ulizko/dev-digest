#!/bin/sh
input=$(cat)
printf '%s' "$input" | "$(dirname "$0")/readonly-bash.sh" 2>/dev/null && exit 0
printf '%s' "$input" | jq -e '.tool_input.command | (test("\\Acd (server|client) && (DOCKER_HOST=(\\$HOME/|[^\\s;&|<>`$])+ TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=[^\\s;&|<>`$]+ )?pnpm (typecheck|test|exec vitest run)( [^;&|<>`$\\n\\r]*)?\\z") or test("\\Acd (reviewer-core|mcp) && npm (test|run typecheck)( [^;&|<>`$\\n\\r]*)?\\z") or test("\\Adiff -r server/src/vendor/shared client/src/vendor/shared\\z") or test("\\A(DOCKER_HOST=(\\$HOME/|[^\\s;&|<>`$])+ TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=[^\\s;&|<>`$]+ )?\\./scripts/verify\\.sh( (server|client|reviewer-core|mcp))+( --it)?( --files( [^\\s;&|<>`$]+)+)?\\z")) and (test("\\s(-u|--update|--watch|--ui|--outputFile|--coverage)(\\s|=|\\z)")|not)' >/dev/null && exit 0
echo "Bash allows read-only commands (see readonly-bash.sh), 'cd server|client && pnpm typecheck|test|exec vitest run ...', 'cd reviewer-core|mcp && npm test|run typecheck', './scripts/verify.sh <server|client|reviewer-core|mcp>... [--it] [--files <test files>]', or diff -r of the shared contracts" >&2
exit 2
