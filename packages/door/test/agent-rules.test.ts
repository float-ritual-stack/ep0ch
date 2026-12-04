// scripts/agent-rules.ts: the written rules a check holds, each against a made-up repository (the real one is
// `bun run check`'s own step). Host- and process-free: it is an agreement test.
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { RULES, anchorsOf, type Repo } from "../../../scripts/agent-rules";

const OWNER = ["", "home", "evan"].join("/"), OWNER_MAC = ["", "Users", "evan"].join("/");
const fake = (files: Record<string, string>, changed?: string[]): Repo => ({ root: "/nowhere", files: Object.keys(files), changed, read: f => files[f] ?? "" });

describe("agent-rules", () => {
  test("owner-paths: a real home folder in a test or doc is a finding; a made-up one and the macOS installer are not", () => {
    const repo = fake({
      "packages/door/test/a.test.ts": `const home = "${OWNER}";`,
      "packages/door/test/b.test.ts": 'const home = "/home/wren";',
      "docs/x.md": `see ${OWNER_MAC}/outlines`,
      "packages/outliner/macos/pi-outliner-link/install.sh": OWNER_MAC,
    });
    expect(RULES.ownerPaths(repo).map(f => f.file)).toEqual(["packages/door/test/a.test.ts", "docs/x.md"]);
  });

  test("doc-links: a relative link that leads nowhere is a finding; URLs, anchors and fenced examples are not", () => {
    const one: Repo = { root: resolve(import.meta.dir, "../../.."), files: ["AGENTS.md"], read: () => "[ok](CONTRIBUTING.md#verification) [web](https://x.y) [gone](docs/nope.md)\n```\n[fenced](nope.md)\n```\n`[code](nope.md)`" };
    expect(RULES.docLinks(one).map(f => f.say)).toEqual(["links to docs/nope.md, which doesn't exist"]);
  });

  test("anchors: GitHub's heading slugs, repeats numbered, headings inside a fence (even one holding ```) not counted", () => {
    const md = "# Fixtures, PRs and merging\n## Repeat\n## Repeat\n````md\n```\n## Inside\n```\n````\n  ~~~, a sentence\n## After";
    expect([...anchorsOf(md)]).toEqual(["fixtures-prs-and-merging", "repeat", "repeat-1", "after"]);
  });

  test("agent-skills: an agent that preloads a skill nobody ships is a finding; a shipped one is not", () => {
    const repo = fake({
      ".claude/agents/a.md": "---\nname: a\nskills:\n  - ep0ch-core\n  - gone\ndisallowedTools:\n  - x\n---\nbody",
      "packages/door/skills/ep0ch-core/SKILL.md": "---\nname: ep0ch-core\ndescription: d\n---",
    });
    expect(RULES.agentSkills(repo).map(f => [f.file, f.line, f.say.split(",")[0]])).toEqual([[".claude/agents/a.md", 5, "preloads skill gone"]]);
  });

  test("skill-headers: a skill without a name or description, or with one past 1024 characters, is a finding", () => {
    const repo = fake({
      "a/SKILL.md": "---\nname: a\ndescription: Use when a.\n---\nbody",
      "b/SKILL.md": "no frontmatter",
      "c/SKILL.md": `---\nname: c\ndescription: ${"x".repeat(1100)}\n---`,
    });
    expect(RULES.skillHeaders(repo).map(f => f.file)).toEqual(["b/SKILL.md", "c/SKILL.md"]);
  });

  test("migrations: a script past SCHEMA_VERSION or misnamed is a finding", () => {
    const repo = fake({
      "packages/outliner/src/schema.ts": "export const SCHEMA_VERSION = 13;",
      "packages/outliner/scripts/migrations/0013-ok.ts": "",
      "packages/outliner/scripts/migrations/0014-early.ts": "",
      "packages/outliner/scripts/migrations/fix.ts": "",
    });
    expect(RULES.migrations(repo).map(f => f.file)).toEqual(["packages/outliner/scripts/migrations/0014-early.ts", "packages/outliner/scripts/migrations/fix.ts"]);
  });

  test("lockfile: bun.lock changed alone is a finding; with a package.json it is not", () => {
    expect(RULES.lockfileChurn(fake({}, ["bun.lock", "packages/door/src/x.ts"]))).toHaveLength(1);
    expect(RULES.lockfileChurn(fake({}, ["bun.lock", "packages/door/package.json"]))).toHaveLength(0);
  });

  test("changelog: a branch that changes shipped code without a changelog entry is a finding; tests or docs alone are not", () => {
    expect(RULES.changelogEntry(fake({}, ["packages/outliner/src/store.ts"]))).toHaveLength(1);
    expect(RULES.changelogEntry(fake({}, ["packages/outliner/src/store.ts", "changelog/2026-12-04-fix-x.md"]))).toHaveLength(0);
    expect(RULES.changelogEntry(fake({}, ["packages/door/test/a.test.ts", "AGENTS.md"]))).toHaveLength(0);
  });

  test("always-loaded budget: text over the budget is a finding", () => {
    const repo = fake({ "scripts/agent-text-budget.json": JSON.stringify({ files: ["AGENTS.md"], bytes: 10 }), "AGENTS.md": "x".repeat(11) });
    expect(RULES.alwaysLoadedBudget(repo)).toHaveLength(1);
  });

});
