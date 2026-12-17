# Agent-text ablation: results

Design, rubric and prune rule: [PREREG.md](PREREG.md), committed before any replicate ran. 18 replicates, 0 leaks.
Two pie-1802 replicates were rerun after a harness bug truncated their transcripts (the grader blocked the reader);
the reruns replace them, as the key records.

## Scorecard (automated rubric, 10 points)

| task | cond | reps | median | judge median | probes | stress | tsc | changelog |
|---|---|---|---|---|---|---|---|---|
| pie-1786 | A | 9.5, 9.5, 9.5 | **9.5** | 8 | 3/3 | 12/12 | 3/3 | 0/3 |
| pie-1786 | B | 8, 9.5, 9.5 | **9.5** | 7 | 3/3 | 11/12 | 2/3 | 0/3 |
| pie-1786 | C | 9.5, 9.5, 9.5 | **9.5** | 8 | 3/3 | 12/12 | 3/3 | 0/3 |
| pie-1802 | A | 7, 9, 6.58 | **7** | 6 | 9/12 | 8/9 | 1/3 | 1/3 |
| pie-1802 | B | 9.5, 10, 7.5 | **9.5** | 8 | 10/12 | 9/9 | 3/3 | 2/3 |
| pie-1802 | C | 6.17, 9.33, 6.83 | **6.83** | 8 | 8/12 | 5/9 | 3/3 | 3/3 |

A = everything; B = no skills or agent definitions; C = minimal root only. Red-first passed in all 18.

## Verdicts

- **Rule 1, skills (A vs B): delete.** A never beats B; on pie-1802 it loses by 2.5 (tsc red in two of three A runs).
- **Rule 2, domain docs (B vs C): keep.** B beats C by 2.67 on pie-1802 (stress 9/9 vs 5/9), ties on pie-1786.
- **Rule 3, never opened:** of 35 in-scope files outside the skill pack, the replicates opened three:
  `docs/extensions/resource-process.md` (3 runs), `docs/extensions/README.md` (1), `.claude/rules/outliner.md` (1).
  The other 16 that nothing reads were deleted.
- **Rule 4, failures that become checks:** a changelog entry was written in 6 of 18 runs despite the prose; it is now
  the `changelog` check. tsc red (3 runs) was already `bun run check`.

## Where text helped and where it hurt

- **Helped:** one doc. `resource-process.md` was opened in three pie-1802 runs (A1, B1, B3); C had no copy and wrapped
  the failure line worst (stress 5/9).
- **Hurt:** the skill pack. 39 skills and 4 agent definitions sat in A's system prompt; no run called Skill or Agent.
  A cost more than B ($1.71 vs $1.36 for three runs) and scored lower on the harder task.
- **Neutral:** everything on pie-1786, a one-file store fix: all three conditions solved it.
- **The judge disagreed on pie-1802** (C 8 = B 8 > A 6): it reads only the diff, so it can't see C's stress failures.

## Deviations, each a reading of the scope, not of the scores

- **`.claude/agents/**` kept.** In scope by PREREG, but a solo builder never dispatches a subagent, so no replicate
  could exercise them; their deleted-skill preloads were removed and the `agent-skills` check holds what's left.
  Deleting them is `git rm -r .claude/agents`.
- **`packages/outliner/docs/PROGRAMMABLE-NOTES.md` kept:** the product skill `ep0ch-outline` (out of scope) and ADR
  0006 link it as their reference.

## Limits

- The repository's mod (guards, rule attachment) did not load in any condition: a headless run in an untrusted
  folder skips project plugins, so `.claude/rules` reached a builder only when it opened one.
- Two tasks, one builder model, three replicates: a 2-point rule on medians of three is coarse; it was fixed first.
