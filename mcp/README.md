# `@devdigest/mcp` — DevDigest as MCP tools

A local MCP server (TypeScript, stdio) that lets an agent such as Claude Code run
DevDigest reviews and read their results. Ask Claude Code “review PR #3 in
ulizko/dev-digest with Security Reviewer — any critical findings?” and it calls
`list_agents → run_agent_on_pr → get_findings`, answering with DevDigest's own
findings instead of guessing.

It is a thin client of the DevDigest API: it starts on its own, outside
`./scripts/dev.sh`, but needs the API running. Design:
[`specs/M5-mcp-server.md`](specs/M5-mcp-server.md).

## Tools

| Tool | Arguments | Returns |
|---|---|---|
| `list_agents` | — | `{agents: [{id, name, description, enabled}]}` |
| `run_agent_on_pr` | `repo`, `pr`, `agent` | runs the agent, waits (up to 30 min, with progress), then `{run_id, verdict, score, critical, warnings, next}` |
| `get_findings` | `repo`, `pr`, `run_id` | `{run_id, verdict, findings: [{severity, title, location, rationale, suggestion?}]}`, dismissed findings left out |
| `get_conventions` | `repo` | accepted conventions `{conventions: [{rule, path, lines?, sha?}]}` |
| `get_blast_radius` | `repo`, `pr` | what a PR's changed symbols reach: `{summary, degraded, reason?, symbols: [{symbol, file, callers: ["file:line (name)"], endpoints, crons}], omitted_symbols?}`, at most 25 symbols; reads the precomputed code index, no LLM |

`repo` is `owner/name` or just `name` when it is unique; `pr` is the GitHub PR
number; `agent` is a name (case-insensitive) or id from `list_agents`. Only
`run_agent_on_pr` changes anything: it spends LLM credits and adds a run.

Errors say what to do next, e.g. unknown repo → the imported repos, disabled
agent → enable it on the Agents page, PR without a diff → add a GitHub token in
Settings (the review is not started, so nothing is paid).

## Prerequisites

1. Node ≥22.18 (runs the `.ts` sources directly, no build).
2. The DevDigest API on `:3001`: `./scripts/dev.sh` (or `--no-client`).
3. The repo imported in DevDigest, a GitHub token and the agent's LLM provider
   key set in Settings, the agent enabled.

## Run

```bash
cd mcp && npm install
npm start          # stdio server; logs go to stderr
npm test           # stubbed fetch, no API needed
npm run inspect    # MCP Inspector UI
npx -y @modelcontextprotocol/inspector@2.19.0 --cli node src/index.ts --method tools/list
```

`npm link` (once, from `mcp/`) installs the `devdigest-mcp` command, so any MCP
client can start the server with `"command": "devdigest-mcp"`; `npm unlink -g
@devdigest/mcp` removes it. The project `.mcp.json` keeps `node <path>` so it
works without the link.

| Env | Default | Notes |
|---|---|---|
| `DEVDIGEST_API_URL` | `http://localhost:3001` | must be an http(s) URL, else the server exits at start |

## Claude Code

The repo root has a project-scoped [`.mcp.json`](../.mcp.json) that starts
`node ${CLAUDE_PROJECT_DIR}/mcp/src/index.ts`. Start `claude` in the repo root,
approve the `devdigest` server when asked, and check `/mcp`. The tools show up as
`mcp__devdigest__<tool>`.

How much context these tools and a read-only GitHub MCP take, with and without
toolsets and Tool Search: [`docs/context-budget.md`](docs/context-budget.md).
