# mcp/ insights

Append-only — written via the engineering-insights skill.

## What Works

- 2026-12-16 — To run the live Claude Code scenario without the interactive approval of the project `.mcp.json` server, pass it explicitly: `claude -p --mcp-config .mcp.json --strict-mcp-config --allowedTools "mcp__devdigest__*" --output-format stream-json --verbose -- "<prompt>"`; the stream shows every tool call in order. `--allowedTools` takes one comma-separated value and needs `--` before the prompt, or it swallows the prompt as a tool name (`mcp/README.md:52`)

## What Doesn't Work

## Codebase Patterns

## Tool & Library Notes

- 2026-12-16 — SDK 1.32.2 `McpServer` turns any error thrown by a tool handler into `{isError: true, content: [message]}` and skips `outputSchema` validation for error results, so tools just throw an `Error` whose message names the next step; don't build error results by hand or add error fields to output schemas (`mcp/src/server.ts:79`)

- 2026-12-17 — `/context` runs headless: `claude -p --strict-mcp-config --mcp-config <file> -- "/context"` prints the full context table, so MCP budgets can be measured by script instead of by hand; `ENABLE_TOOL_SEARCH=false` loads every tool up front (Tool Search is on by default and hides MCP cost), and the reported window flips between 400k and 1m across runs — compare tokens, not percentages (`mcp/docs/context/measure.sh:14`)

## Recurring Errors & Fixes

## Session Notes

### 2026-12-16
- M5 shipped (`specs/M5-mcp-server.md`): five tools over the API, `.mcp.json` at the root, live scenario on ulizko/dev-digest PR #3 answered `approve`, 0 findings from Security Reviewer (`mcp/src/server.ts:96`).

## Open Questions
- 2026-12-16 — Not verified whether Claude Code sends a `progressToken` with tool calls: in the headless stream-json run the only `tool_progress` events were Claude Code's own 30 s heartbeats (`"heartbeat": true`), none carrying our "Review still running" message. If no token is sent, the 30-min wait relies on Claude Code's per-call limit alone; check in an interactive session before raising the cap (`mcp/src/server.ts:65`)
