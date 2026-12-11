#!/usr/bin/env bun
// The repository's written rules that a check can hold, held by a check instead of by prose (the agent-text audit):
// each rule is a function that returns findings, `bun scripts/agent-rules.ts` runs them all and exits non-zero on
// any, and `bun run check` runs it. A rule added here is a line deleted from AGENTS.md or a skill.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export type Finding = { rule: string; file: string; line?: number; say: string };
export type Repo = { root: string; files: string[]; read(path: string): string; changed?: string[] };

/** CommonMark fences: a fence closes only on the same character, at least as long, with nothing after it. */
export function fenceTracker(): (line: string) => boolean {
  let open: string | null = null;
  return line => {
    const m = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!open) { if (m && /^\s*([A-Za-z{][^`]*)?$/.test(m[2]!)) { open = m[1]!; return true; } return false; }
    if (m && m[1]![0] === open[0] && m[1]!.length >= open.length && !m[2]!.trim()) open = null;
    return true;
  };
}

const isAgentText = (f: string) => /\.md$/.test(f) && !/^(changelog\/|CHANGELOG)/.test(f) && !/\/(test|fixtures?)\//.test(f) && !/^site\//.test(f);

/** Fixtures are made up: the owner's real home folders never appear in tests, docs or skills. */
export function ownerPaths(repo: Repo): Finding[] {
  const allowed = (f: string) => f.startsWith("packages/outliner/macos/") || f === "scripts/test-budget.json" || f === "scripts/agent-rules.ts" || f.startsWith("changelog/") || f === "CHANGELOG.md";
  const out: Finding[] = [];
  for (const file of repo.files) {
    if (allowed(file) || !(/\/test\//.test(file) || /\.md$/.test(file) || /\/skills\//.test(file))) continue;
    repo.read(file).split("\n").forEach((text, i) => {
      if (/\/home\/evan\b|\/Users\/evan\b/.test(text)) out.push({ rule: "owner-paths", file, line: i + 1, say: "a real home folder in a fixture or doc: use a made-up one (/home/wren, /Users/wren)" });
    });
  }
  return out;
}

/** A relative link in agent-facing text leads to a file that exists, so what an agent is pointed at is there. */
export function docLinks(repo: Repo): Finding[] {
  const out: Finding[] = [];
  for (const file of repo.files.filter(isAgentText)) {
    const fenced = fenceTracker();
    repo.read(file).split("\n").forEach((text, i) => {
      if (fenced(text)) return;
      for (const m of text.replaceAll(/`[^`]*`/g, "").matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
        const [target = "", anchor] = m[1]!.split("#");
        if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("/")) continue;
        const path = target ? resolve(repo.root, dirname(file), decodeURIComponent(target)) : resolve(repo.root, file);
        if (!existsSync(path)) { out.push({ rule: "doc-links", file, line: i + 1, say: `links to ${target}, which doesn't exist` }); continue; }
        if (anchor && path.endsWith(".md") && !anchorsOf(readFileSync(path, "utf8")).has(anchor.toLowerCase()))
          out.push({ rule: "doc-links", file, line: i + 1, say: `links to ${m[1]}, but ${target || file} has no heading #${anchor}` });
      }
    });
  }
  return out;
}

/** GitHub's heading anchors: lower case, punctuation dropped, spaces to hyphens, repeats numbered; plus explicit ids. */
export function anchorsOf(markdown: string): Set<string> {
  const seen = new Map<string, number>();
  const out = new Set<string>();
  const fenced = fenceTracker();
  for (const line of markdown.split("\n")) {
    if (fenced(line)) continue;
    for (const id of line.matchAll(/(?:id|name)="([^"]+)"/g)) out.add(id[1]!.toLowerCase());
    const h = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!h) continue;
    const base = h[1]!.replace(/<[^>]+>/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.add(n ? `${base}-${n}` : base);
  }
  return out;
}

/** A skill names itself and says when to use it, within Claude Code's limit, so it can be found. */
export function skillHeaders(repo: Repo): Finding[] {
  const out: Finding[] = [];
  for (const file of repo.files.filter(f => /(^|\/)SKILL\.md$/.test(f))) {
    const head = /^---\n([\s\S]*?)\n---/.exec(repo.read(file));
    if (!head) { out.push({ rule: "skill-headers", file, line: 1, say: "no frontmatter: a skill starts with ---, name: and description:" }); continue; }
    const name = /^name:\s*(.+)$/m.exec(head[1]!)?.[1];
    const description = /^description:\s*([\s\S]+?)(?=\n[a-z_-]+:|$)/m.exec(head[1]!)?.[1]?.trim();
    if (!name) out.push({ rule: "skill-headers", file, line: 1, say: "frontmatter has no name:" });
    if (!description) out.push({ rule: "skill-headers", file, line: 1, say: "frontmatter has no description:" });
    else if (description.length > 1024) out.push({ rule: "skill-headers", file, line: 1, say: `description is ${description.length} characters; Claude Code reads 1024` });
  }
  return out;
}

/** One schema version: each one-off migration is <NNNN>-<what>.ts and takes the database to a version that exists. */
export function migrations(repo: Repo): Finding[] {
  const schema = repo.read("packages/outliner/src/schema.ts");
  const version = Number(/export const SCHEMA_VERSION = (\d+);/.exec(schema)?.[1]);
  const out: Finding[] = [];
  for (const file of repo.files.filter(f => f.startsWith("packages/outliner/scripts/migrations/") && f.endsWith(".ts"))) {
    const m = /\/(\d{4})-[a-z0-9-]+\.ts$/.exec(file);
    if (!m) out.push({ rule: "migrations", file, say: "a migration is named <NNNN>-<what>.ts" });
    else if (Number(m[1]) > version) out.push({ rule: "migrations", file, say: `takes the database to ${Number(m[1])}, past SCHEMA_VERSION ${version}` });
  }
  return out;
}

/** bun.lock changes only with a dependency change: a branch that touches it touches a package.json too. */
export function lockfileChurn(repo: Repo): Finding[] {
  const changed = repo.changed ?? [];
  if (changed.includes("bun.lock") && !changed.some(f => f.endsWith("package.json")))
    return [{ rule: "lockfile", file: "bun.lock", say: "bun.lock changed with no package.json change: check it out from origin/main" }];
  return [];
}

/** A branch that changes what ships carries its changelog entry, `changelog/<date>-<branch>.md` (12 of 18 builders in
 * the agent-text ablation shipped without one, whatever the docs said). */
export function changelogEntry(repo: Repo): Finding[] {
  const changed = repo.changed ?? [];
  const ships = changed.filter(f => /^packages\/[^/]+\/(src|extensions|hooks)\//.test(f) && !/\/test\//.test(f));
  if (!ships.length || changed.some(f => /^changelog\/.+\.md$/.test(f))) return [];
  return [{ rule: "changelog", file: ships[0]!, say: `${ships.length} shipped file(s) changed and no changelog/<date>-<branch>.md: add one (### title, then what changed and what to run)` }];
}

/** The text every session loads stays inside its budget: what a check can hold goes in a check, not here. */
export function alwaysLoadedBudget(repo: Repo): Finding[] {
  const budgetFile = "scripts/agent-text-budget.json";
  if (!repo.files.includes(budgetFile)) return [];
  const budget = JSON.parse(repo.read(budgetFile)) as { files: string[]; bytes: number };
  const bytes = budget.files.flatMap(g => repo.files.filter(f => new Bun.Glob(g).match(f))).reduce((n, f) => n + Buffer.byteLength(repo.read(f)), 0);
  return bytes > budget.bytes ? [{ rule: "always-loaded-budget", file: budgetFile, say: `always-loaded text is ${bytes} bytes, over the budget of ${budget.bytes}: turn a rule into a check instead of adding prose` }] : [];
}

/** An agent definition's `skills:` preload names a skill this repository ships; a deleted one would load nothing. */
export function agentSkills(repo: Repo): Finding[] {
  const skills = new Set(repo.files.map(f => /(?:^\.claude\/skills|^packages\/[^/]+\/(?:pi-extension\/)?skills)\/([^/]+)\/SKILL\.md$/.exec(f)?.[1]).filter(Boolean));
  const out: Finding[] = [];
  for (const file of repo.files.filter(f => /^\.claude\/agents\/[^/]+\.md$/.test(f))) {
    const head = /^---\n([\s\S]*?)\n---/.exec(repo.read(file))?.[1] ?? "";
    const list = /^skills:\n((?:\s+- .+\n?)+)/m.exec(head)?.[1] ?? "";
    for (const name of list.split("\n").map(l => l.replace(/^\s+- /, "").trim()).filter(Boolean))
      if (!skills.has(name)) out.push({ rule: "agent-skills", file, line: 1 + head.split("\n").findIndex(l => l.trim() === `- ${name}`) + 1, say: `preloads skill ${name}, which no SKILL.md here is named: drop it or ship the skill` });
  }
  return out;
}

export const RULES = { ownerPaths, docLinks, skillHeaders, agentSkills, migrations, lockfileChurn, changelogEntry, alwaysLoadedBudget };

export function repoAt(root: string): Repo {
  const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: root }).stdout.toString().split("\n").filter(Boolean);
  // Untracked (not ignored) files count too: a new changelog entry, test or doc is checked before it is staged.
  const untracked = git("ls-files", "--others", "--exclude-standard");
  const files = [...git("ls-files"), ...untracked].filter(f => existsSync(join(root, f)) && statSync(join(root, f)).isFile());
  const base = git("merge-base", "HEAD", "origin/main")[0];
  const changed = base ? [...git("diff", "--name-only", base), ...untracked] : undefined;
  return { root, files, changed, read: f => readFileSync(join(root, f), "utf8") };
}

if (import.meta.main) {
  const repo = repoAt(resolve(import.meta.dir, ".."));
  const findings = Object.values(RULES).flatMap(rule => rule(repo));
  for (const f of findings) console.error(`${f.file}${f.line ? `:${f.line}` : ""}  [${f.rule}] ${f.say}`);
  if (findings.length) { console.error(`\nagent-rules: ${findings.length} finding(s)`); process.exit(1); }
  console.log("agent-rules: ok");
}
