# mcp/ — @devdigest/mcp

Tools, prerequisites, Inspector and Claude Code setup → read `README.md` when you need them.

## Commands (npm)
start (stdio server) · test (vitest, stubbed `fetch`, no API needed) · typecheck · inspect (MCP Inspector UI)

## Layout
src/index.ts env + stdio transport · src/server.ts the five tools · src/api.ts HTTP
client to the DevDigest API + repo/PR/agent lookup · test/ all tests · specs/ designs

## Conventions
- Thin client: every answer comes from the running API (`DEVDIGEST_API_URL`,
  default `http://localhost:3001`). No DB access, no review logic here.
- Runs as plain `node src/index.ts` (Node ≥22.18 strips types): relative imports
  end in `.ts`, type-only imports use `import type`, no enums or parameter properties.
- stdout is the JSON-RPC channel: log only with `console.error`.
- A tool fails by throwing an `Error` whose message says what to do next; the SDK
  turns it into `isError: true`. Never return raw HTTP errors or invented data.
- Tool text content starts with the data notice; keep `structuredContent` small
  (no prompts, no full traces).

## Gotchas
- `POST /pulls/:id/review` returns at once; `run_agent_on_pr` polls
  `/pulls/:id/runs`. A 100-file PR took 24 min, so the wait cap is 30 min.
- Do not cancel runs on client abort: the server's cancel is racy (see spec).
- Inspector CLI prints a second JSON line when a tool returns `isError`.

## Read when
- Adding or changing a tool → read `specs/M5-mcp-server.md`
- Before starting work here → read `INSIGHTS.md`
