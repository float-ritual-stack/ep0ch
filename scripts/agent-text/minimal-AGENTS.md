# Agent workflow

Bun workspaces: `packages/outline-core` (pure shared grammar, records, protocol), `packages/outliner` (the outline
host, its store and CLI), `packages/door` (the terminal client), `packages/claude-mod`.

- `bun run check` (types and the repository's checks), then focused `bun test <files>` in the package you touched
  and its neighbours. Judge a run by its exit code; a failing check's message says what to run.
- Tests start their own scratch hosts and temp folders; never touch `~/outlines` or a running door.
- Fixtures are made up. A bug gets a failing test first.
