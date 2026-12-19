#!/bin/sh
input=$(cat)
block() { echo "implementer: $1" >&2; exit 2; }

case $(printf '%s' "$input" | jq -r .tool_name) in
Bash)
  printf '%s' "$input" | jq -e '.tool_input.command | test("\\bgit(\\s+-[cC]\\s+\\S+)*\\s+(commit|push|reset|checkout|switch|restore|rebase|merge|stash|clean)\\b|\\bdocker[ -]compose\\s+down\\b")' >/dev/null
  case $? in
    0) block "git history/working-tree commands and docker compose down are reserved for the main session" ;;
    1) exit 0 ;;
    *) block "guard could not parse the command (is jq installed?)" ;;
  esac ;;
Edit|Write)
  path=$(printf '%s' "$input" | jq -r .tool_input.file_path)
  case $path in
    */.omc/*) block ".omc/ is local tool state" ;;
    */server/src/db/migrations/*) block "migrations come only from pnpm db:generate; change the Drizzle schema instead" ;;
  esac ;;
esac
exit 0
