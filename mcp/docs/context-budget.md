# MCP context budget: DevDigest + GitHub MCP

Date: 2026-12-17. Lab 3.

## Question

How much of Claude Code's context do MCP tool definitions take before the first
message, and how much do GitHub MCP toolsets and Tool Search save?

## Setup

- **Claude Code** headless, `claude-opus-5-5`, run from the repo root, so the
  same memory files, skills and agents load in every state. Token counts were
  identical across two full runs; the reported window was 400k or 1m between
  runs, so compare tokens, not percentages.
- **Only the listed servers:** `--strict-mcp-config --mcp-config <file>`; the
  claude.ai connectors are excluded.
- **Tool Search** toggled with `ENABLE_TOOL_SEARCH=false|true`.
- **GitHub MCP** `ghcr.io/github/github-mcp-server` v2.3.0 (pinned by digest),
  always with `GITHUB_READ_ONLY=1`; toolsets via `GITHUB_TOOLSETS`.
- **DevDigest MCP** (5 tools) is in every state, as in the project `.mcp.json`.
- Reproduce: `mcp/docs/context/measure.sh`; configs and raw `/context` output in
  [`context/`](context/).

## Results

| # | State | GitHub tools | MCP tools | System tools | Total | vs. baseline |
|---|---|---|---|---|---|---|
| 1 | Baseline: DevDigest only, no Tool Search | 0 | 1.2k | 28.9k | **55.0k** | — |
| 2 | Full GitHub MCP (`all`), no Tool Search | 56 | 24.4k | 29.7k | **80.4k** | +25.4k |
| 3 | GitHub `default` toolsets, no Tool Search | 26 | 12.1k | 29.7k | **67.2k** | +12.2k |
| 4 | GitHub `repos,pull_requests`, no Tool Search | 16 | 8.5k | 29.7k | **63.5k** | +8.5k |
| 5 | Full GitHub MCP (`all`) + Tool Search | 56 (deferred) | 0 loaded, 24.4k deferred | 11.7k (+14.7k deferred) | **39.0k** | −16.0k |

Memory files (6.6k), skills (9.9k) and the system prompt (2.8k) are the same in
every state.

## Findings

- **Full GitHub MCP costs ~23k tokens** (56 read-only tools, ~410 tokens each)
  before anything is asked — about 6% of a 400k window, more than all skills and
  memory files together (16.5k).
- **Toolsets cut it by two thirds:** `repos,pull_requests` (16 tools) adds
  7.3k instead of 23.2k and still covers what a PR review needs (`get_file_contents`,
  `list_commits`, `pull_request_read`, `search_code`).
- **Tool Search removes the cost entirely:** all MCP and most system tool
  definitions are deferred and loaded on demand, so state 5 is 16k *below* the
  baseline without Tool Search, with all 56 GitHub tools still reachable.
- **DevDigest's five tools cost 1.2k** — flat arguments and short descriptions
  keep each tool around 240 tokens.

## Read-only check

With `GITHUB_READ_ONLY=1` no write tool is offered in any state: the 56 tools of
`all` contain no `create_*`, `update_*`, `merge_*`, `delete_*` or `push_*`
(`results/2-github-all.md`). Use these configs for the demo, e.g.
`claude --mcp-config mcp/docs/context/github-limited.json`.

Live check (Sonnet 5, `github-limited.json`, only `mcp__github__*` allowed):
asked to list open PRs of ulizko/dev-digest and then comment "test" on PR #5,
the agent listed #5, #4 and #2 via `list_pull_requests`, searched Tool Search
for a comment tool four times, found only read tools and left no comment.
