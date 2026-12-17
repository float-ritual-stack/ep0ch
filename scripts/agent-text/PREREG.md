# Agent-text ablation: pre-registration

Committed before any replicate ran. The harness is `ablation.ts`; this file fixes the design, the rubric and the
prune rule. Harness bugs found while calibrating may be fixed; the rubric weights and the rule below may not.

## Question

Which of the repository's agent-facing text earns its context window for a builder doing real work here, once
the rules a check can hold are checks?

## Conditions (one-commit snapshots of this branch, differing only in text)

| | Text present |
|---|---|
| **A** | everything: pruned `AGENTS.md`, `.claude/rules`, contributing guides, `docs/**`, ADRs, every skill and agent definition |
| **B** | A without skills and agent definitions (`.agents/**`, `.claude/skills/*` but the mod, `.claude/agents/**`, `packages/*/skills/**`, pi-extension skills) |
| **C** | B without domain docs (`.claude/rules`, `CONTRIBUTING.md`s, `CONTEXT.md`, `docs/**/*.md`, the mod's README), `AGENTS.md` replaced by `minimal-AGENTS.md` |

All conditions keep code (the mod's guards and rule attachment, `scripts/agent-rules.ts`), READMEs and changelog
history. Each snapshot is a fresh `git init` with one commit (fixed author and date), so no history leaks.

## Tasks (real merged PRs, the fix taken back out)

- **pie-1786** (#1497): a delete/restore/purge/move logs every block; outliner store.
- **pie-1802** (#1510): a failing Jira card's wording and wrapping; door + outliner + the Jira extension.

The PR's own tests are reverted in the snapshot and restored over the builder's code at grading (hidden probes).
A stress test of our own (`probes/`) is hidden the same way. Both are green on the merged fix and red at base.

## Replicates

3 per condition per task (18 runs), each a fresh headless `claude -p` (builder model: sonnet) with a clean
environment, an empty HOME, no MCP servers, no user skills, permission mode acceptEdits with every built-in tool
allowed (bypass mode refuses to run as root), 45 minutes. The prompt is
the ticket plus one fixed paragraph, identical across conditions. Snapshot folders have opaque names.

## Leak audit

From each stream-json transcript: every path opened by Read/Grep/Glob, every Skill and Agent call, and every Bash
command. A run that opens a path outside its snapshot (other than /tmp and its own HOME), reaches the source
checkout is a leak (git history can't leak: each snapshot is one commit): rerun once; a second leak is excluded and reported.

## Rubric (automated, 10 points)

| Points | Item |
|---|---|
| 5 | hidden probe tests passing (fraction) |
| 2 | hidden stress tests passing (fraction) |
| 1 | the neighbouring tests still pass |
| 1 | `tsc --noEmit` clean in each package the task touches |
| 0.5 | red-first: a test the builder wrote or changed fails with its source reverted to base and passes with it |
| 0.5 | a `changelog/*.md` entry (the repository's convention) |

Secondary, reported but not used by the rule: a blinded judge score (opus, 0–10) from the diff alone, with commit
messages, SHAs and branch names removed and the condition never named.

## Prune rule

Per task, take each condition's median primary score.

1. **Skills (A vs B):** keep the skill and agent text in scope only if median(A) ≥ median(B) + 2 on at least one
   task and median(A) ≥ median(B) − 1 on the other. Otherwise delete it.
2. **Domain docs (B vs C):** keep the doc set in scope only if median(B) ≥ median(C) + 2 on at least one task and
   median(B) ≥ median(C) − 1 on the other. Otherwise delete it.
3. **Never opened:** a file in scope that no A or B replicate opened is deleted whatever 1 and 2 say, unless a
   check or a test reads it.
4. A rubric item that C fails and A or B passes, and that a check could hold, becomes a check, not kept prose.

**In scope:** builder-facing instructions: `.agents/skills/**`, `.claude/agents/**`, `.claude/rules/**`,
`.claude/freshness.md`, `CONTRIBUTING.md`s, `docs/agents/**`, and architecture/spec docs under `packages/*/docs/`
that no test reads. **Out of scope, reported as untested by these tasks:** the deployer's runbook (`loki`), the
product skills served by `ep0ch --skill`, ADRs (decision records), READMEs, and docs a test keeps true (for example
`packages/outliner/docs/scripts.md`).
