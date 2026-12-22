# Cross-package specs

This folder holds only specs for features that touch more than one package
(`server/`, `client/`, `reviewer-core/`, `mcp/`, `e2e/`). A feature that
touches one package keeps its spec in that package: `<pkg>/specs/`, or
`e2e/docs/specs/` for e2e.

- **File:** `SPEC-NN-<slug>.md`. `NN` is global across all specs folders, so
  `SPEC-07` names one spec wherever it lives.
- **Written by:** the [`spec-creator`](../.claude/agents/spec-creator.md)
  agent; its prompt holds the template and the EARS rules.
- **Status:** `draft` (written by the agent) → `approved` (main session,
  after the user's yes) → `implemented` (after `plan-verifier`).
- **Before `approved`:** every AC is one testable thing with a clear
  trigger and response; no contradictions; behaviour, not an implementation
  detail; non-goals explicit; no `[NEEDS CLARIFICATION]` left.
  implementation-planner checks the same list and returns a "Spec gap"
  instead of a plan when one fails.
- **Next:** the
  [`implementation-planner`](../.claude/agents/implementation-planner.md)
  turns an approved spec into an Implementation Plan. The plan is never
  saved here; it goes to `.agent-reports/<spec-slug>/implementation-plan.md`
  (gitignored).
- **Supersedes:** a spec that replaces an earlier decision links that spec
  (a `SPEC-NN` or an older `M<n>-*.md`).
