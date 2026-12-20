#!/bin/sh
jq -e '.tool_input.command | test("\\A(git (log|show|blame|grep|ls-files|diff)|rg|grep|ls)( [^;&|<>`\\n\\r]*)?\\z") and (test("\\$\\(|\\s(--output|--pre|-O|--open-files-in-pager|--ext-diff)")|not)' >/dev/null && exit 0
echo "Bash allows one rg/grep/ls or git log/show/blame/grep/ls-files/diff command, without pipes, redirects, ; && or \$(...)" >&2
exit 2
