### Agent text: rules a check can hold are checks, and an ablation decided the rest

- **`bun run check` runs `scripts/agent-rules.ts`:** made-up fixtures (no real home folder), links and `#anchors`
  that resolve, skill headers, migrations numbered within `SCHEMA_VERSION`, lockfile churn, a changelog entry when
  shipped code changes, agent definitions that preload only skills this repository ships, and a byte budget on
  `AGENTS.md` + `CLAUDE.md`. Its tests are agreement tests (`packages/door/test/agent-rules.test.ts`).
- **The mod refuses `bash -c` / `sh -c`** with the command to run instead (`guards.ts`, `shellStringRefusal`).
- **`AGENTS.md` is 6.7 KB, down from 26 KB:** only what no check can hold.
- **Deleted by the pre-registered ablation** (`scripts/agent-text/PREREG.md`, results in `RESULTS.md`): the vendored
  skill pack (`.agents/skills`, its `.claude/skills` links, `skills-lock.json`), and 16 builder docs no replicate
  opened and no code or test reads (`docs/agents/*`, the outliner's `CONTRIBUTING.md`, `ARCHITECTURE.md`,
  `IMPLEMENTATION_PLAN.md` and the rest of `packages/outliner/docs` but `scripts.md`, `extensions/` and
  `PROGRAMMABLE-NOTES.md`, and the door's `IMAGE-LINES.md`). They stay in git history.
- **Run on each machine:** nothing; `ep0ch install --apply` as usual. Claude Code users lose the vendored skills
  (`/tdd`, `/diagnosing-bugs`, …) from this checkout.
