# Agent workflow

What no check can hold. Everything a check can hold is a check: `bun run check` runs `scripts/agent-rules.ts`
(made-up fixtures, links that resolve, skill headers, migrations, lockfile churn, this file's size budget) and the
agreement tests; the repository's mod (`.claude/skills/ep0ch-repo/hooks/guards.ts`) refuses `pkill`/`killall`,
`git stash`, `gh pr merge -d`, `bun test --parallel` on float-2, a whole suite outside `scripts/agent-env`, a
`PROTOCOL` merge that isn't main's plus one, `bash -c`/`sh -c`, and an agent's edit of `scripts/test-budget.json`,
each with the command to run instead. Package rules are `.claude/rules/<package>.md`, attached when you touch the
package; another tool reads that file first. Verification and review: [CONTRIBUTING.md](CONTRIBUTING.md).

## Before you build

- **Infrastructure: read the hub first** (`ep0ch show --ws pie 50fe932d-4314-4c1b-88c9-13e79a41ef83`) before
  anything about machines, services, domains, tunnels, DNS, TLS, backups or public access. Reuse what runs; update
  the hub in the same step.
- **Name the shared parts** the change uses, in the glossary's words (block, tile, container, screen;
  [UI-GRAMMAR](packages/door/docs/UI-GRAMMAR.md#before-adding-a-feature)). "Pane" means Herdr's or tmux's box.
- **No MVP.** Every idea here has been prototyped many times (pie's [[prototypes-before-ep0ch]],
  `0be35f1c-2b63-4d40-8b0f-c60c1655a423`). Design the end state and build the whole experience.
- **The experience is the unit:** a brief, a branch, a PR and a close are one sentence ("Evan opens X and can do
  Y") with every ticket it needs. A lone ticket is for a bug in something shipped.
- **Is it the next `neat`?** Try every behaviour first as a script or extension on existing parts
  ([ADR 0008](docs/adr/0008-extension-first.md)). Where a step fails, fix core red-first; never bend the script
  around a bug. Core gains primitives, not behaviours.
- **nvim and Google Docs tests** before any guard, prompt or filter: no confirmation aimed at Evan or his own
  agents without a reason nvim would accept; no agent flags or filters client names or work notes in his outlines.
  The repo is the one line: fixtures, tests, docs and commits stay made up.
- **No hardening for theoretical failures.** Name the concrete failure, its likelihood here (one person, his
  agents, his machines) and the cost; if theoretical, skip it in one line. Validate once, at the owning boundary.
- **Extend a shared part, never write a parallel one.** A second place that *decides* the same question is a
  hydra: fold it into the one owner. A missing primitive is work in the same PR, named where the next change finds
  it, with how a person finds it (completion, chip, hint row, menu entry). A screen change carries a wiretext Sketch.
- **Parts describe themselves;** inspectors read the description (`ActionDef`, component schema), never a label
  list written again.
- A user-visible feature gets a kitchen-sink demo; anything on the extensions screen is installed, used and
  uninstalled on a scratch outline before it's done.

## The workboard

Issues are PIE-n items in pie. Before planning, changing roadmap state or reporting delivery, read **How this
workboard works** (`ep0ch show --ws pie d5b3e557-a166-4c50-baad-7a0ed8db8fe6`); working in pie, reorient from
`63132a65-e443-422f-85a7-10e5a64b9869`. A request is a chirp first, and nothing waits on Evan's go.

## How the parts fit

- **Two clients, one outline:** Tree/Detail/Preview in Herdr is the sysop console, the door is the board; a service
  capability added for one stays usable by the other. Small clients go through the service, parse with outline-core
  and draw with an existing renderer; none reimplements resolution, search, backlinks, views, drafts or wire types.
- **Blockdown, not Markdown.** The grammars are outline-core's.
- **Agents act, nodes mail, readers read** ([ADR 0005](docs/adr/0005-agents-act-nodes-mail.md)): MCP access gates
  agents only; EchoNet never writes another outline's blocks; publish decides what outsiders see, never what the
  owner sees.
- **Mouse and agents are first-class:** every action works by mouse, keys and `act`; an agent's action never takes
  focus, selection or keys, and is always attributed. A read says nothing.
- **Capture beats interpretation:** the raw text is saved first, then resolved; unresolved parts warn inline with a
  did-you-mean, never refuse the save. Every place a person types shares one editor.
- **Properties are open:** nothing hard-codes which keys filter, group or sort; use the query grammar and the
  service's facets. A query naming an unwritten key says so with the nearest keys.

## Outlines, schema, protocol

- Which outline opens: `--ws`, then `EP0CH_WS`, then the nearest `.ep0ch`; nothing guesses; a read never creates
  ([outlines-by-name](.claude/rules/outlines-by-name.md)).
- One schema version, no old-shape detection at runtime; a schema change bumps `SCHEMA_VERSION` with a one-off
  `packages/outliner/scripts/migrations/<NNNN>-<what>.ts`. Big changes may be a fresh database plus import.
- `PROTOCOL` guards wire types and write placement; `GRAMMAR` parse/draw. Set `PROTOCOL` to main's plus one at the
  final rebase, never earlier; the PR says what to run on each machine.

## Real outlines, machines, processes

- Tests run only against scratch hosts they start (`packages/door/test/scratch.ts`, `test/scratch-outline.ts`).
  Anything that starts a door or names a machine runs under `scripts/agent-env <name> -- …` (fake ssh for machines).
- Never attach to or type into a Herdr pane you didn't make. Never kill what you didn't start.
- `~/projects/ep0ch` on float-2 is the live checkout: work in your own worktree (`~/wt/ep0ch-wt-<topic>`); it moves
  only through `ep0ch install --apply`, when the person or the deployer asks.
- One test gate: `bun run check` plus the test files you touched and their neighbours, focused. Whole suites run on
  loki's batch and nightly. Judge a run by its exit code.
- Scratch files go in a private `mktemp -d`; clean up with `scripts/scratch-clean`, never `rm -rf`.

## PRs

- One PR per experience, naming every ticket; a builder opens it and hands loki the number and sha; loki merges
  with `gh pr merge <n> --merge`.
- One review per PR: CodeRabbit, else one Codex pass asking each finding's concrete failure; docs-only PRs carry
  `[skip review]`. Never tag a bot.
- A ticket closed for performance, infrastructure, cost, an incident or architecture gets `[notable::<kind>]`.
- Builders: `scripts/builder`, [Records](docs/agents/records.md). Bugs: the `diagnosing-bugs` skill, red first.
