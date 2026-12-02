---
name: pr-self-review
description: Use when the user runs /pr-self-review or asks for a self-review of uncommitted changes before calling the work done, committing or opening a PR in DevDigest.
disable-model-invocation: true
---

# PR self-review — second pass over the uncommitted diff

A read-only dispatcher: it collects the uncommitted diff, routes each changed path to the skills that own that surface, and reports findings. It never edits, formats, stages or commits anything; fixes are the user's call, made after the report.

## 1. Collect the diff

Run from the repo root:

```bash
git status --porcelain                      # what changed, incl. untracked (??)
git diff HEAD --stat                        # size per file (staged + unstaged)
git diff HEAD -- <path>                     # hunks to review, per bucket
```

Untracked files have no diff: read them whole. Nothing changed → report "nothing to review" and stop.

## 2. Route paths to skills

Match each changed path to every row that applies. Load the listed skills (Skill tool, or read `.claude/skills/<name>/SKILL.md`) and the package's `INSIGHTS.md`.

| Changed path | Skills |
|---|---|
| `client/src/**/*.tsx`, `client/src/lib/**`, `client/messages/**` | `ui-architecture`, `react-best-practices` |
| `client/src/app/**` (`page.tsx`, `layout.tsx`, `"use client"`) | + `next-best-practices` |
| `client/**/*.test.tsx` | `react-testing-library` |
| `server/src/modules/**`, `server/src/platform/**`, `server/src/adapters/**` | `onion-architecture`, `fastify-best-practices` |
| `server/src/db/**`, `server/src/modules/**/repository*.ts` | `drizzle-orm-patterns`, `postgresql-table-design` (schema only) |
| `reviewer-core/src/**` | `onion-architecture` (domain purity) |
| `*/src/vendor/shared/**` | `zod`; run `diff -r server/src/vendor/shared client/src/vendor/shared` — must be empty |
| Modified (not added) file in `server/src/db/migrations/` | blocker: applied migrations are never edited (root AGENTS.md) |
| `*.md`, lockfiles, `e2e/**` | no skill; check against the package's AGENTS.md only |

## 3. Review

- Review only added and changed lines. Code the diff did not touch is out of scope, even when it breaks a rule (the architecture skills list known legacy).
- Check each hunk against the loaded skills' rules and review checklists and the package AGENTS.md "Do not touch".
- Also ask what is missing: a new route without a test, a new port method without its mock, a new string without a `messages/en` key.
- Diff spans client and server and is over ~400 changed lines → review each bucket in its own subagent, in parallel, with this table row and the diff for that bucket only.

## 4. Report

One line per finding, most severe first:

```
<severity> <file>:<line> [<skill> | bug] <what is wrong> → <smallest fix>
```

Use `[bug]` for a defect no skill rule covers (wrong port call, contract mismatch, unhandled undefined).

- `blocker` — breaks a must-not rule, a "Do not touch" rule, or is a bug.
- `warning` — likely to cost later (missing test, wrong place, drift).
- `nit` — naming or style.

End with one verdict line: `READY` (no blockers) or `NOT READY — <n> blocker(s)`. Then stop and wait; do not start fixing.
