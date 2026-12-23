#!/bin/sh
input=$(cat)
printf '%s' "$input" | "$(dirname "$0")/readonly-bash.sh" 2>/dev/null && exit 0
printf '%s' "$input" | jq -e '.tool_input.command | test("\\Acodex review (--uncommitted|--base [A-Za-z0-9][A-Za-z0-9._/-]*|--commit [0-9a-f]{7,40}) -c model=\"gpt-6\\.(2-sol|3-astra)\" < /dev/null( 2>/dev/null)?\\z") or test("\\Acodex exec --sandbox read-only --skip-git-repo-check -m gpt-6\\.(2-sol|3-astra) \"[^\"$`\\\\]+\" < /dev/null( 2>/dev/null)?\\z") or test("\\Acodex (--version|login status)\\z") or test("\\Asleep (1[0-6][0-9]|170|[1-9][0-9]?)\\z")' >/dev/null && exit 0
echo "Bash allows read-only commands (see readonly-bash.sh), 'codex --version', 'codex login status', 'sleep <1-170>', 'codex review --uncommitted|--base <ref>|--commit <sha> -c model=\"gpt-6.2-sol|gpt-6.3-astra\" < /dev/null [2>/dev/null]', or 'codex exec --sandbox read-only --skip-git-repo-check -m gpt-6.2-sol|gpt-6.3-astra \"<prompt without \$, backticks, quotes or backslashes>\" < /dev/null [2>/dev/null]'. No | in a search, even inside quotes: use rg -e A -e B. Open files with the Read tool, not cat." >&2
exit 2
