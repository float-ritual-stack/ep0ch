#!/usr/bin/env bun
// The agent-text ablation (scripts/agent-text/PREREG.md): build a clean one-commit snapshot of this checkout for a
// task and a text condition, run a fresh headless builder in it, audit what it opened, and grade the result.
//   bun scripts/agent-text/ablation.ts prepare <task> <A|B|C> <dir>
//   bun scripts/agent-text/ablation.ts run <dir> <task> <out-prefix> [--model sonnet] [--minutes 45]
//   bun scripts/agent-text/ablation.ts audit <dir> <out-prefix>
//   bun scripts/agent-text/ablation.ts grade <dir> <task>          (prints the rubric JSON)
//   bun scripts/agent-text/ablation.ts blind <dir> <out.diff>       (the diff a judge sees: no names, SHAs or notes)
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const REPO = resolve(import.meta.dir, "../..");
const HERE = import.meta.dir;

type Task = {
  id: string;
  merge: string;            // the merged PR whose fix is taken back out
  src: string[];            // paths whose fix is reverted
  hiddenTests: string[];    // the PR's test files: reverted in the snapshot, restored at grading
  probes: Record<string, string>; // per hidden file, the -t pattern naming the tests the PR added or changed
  leaks: string[];          // files that tell the fix (deleted from the snapshot)
  stress: string;           // our own hidden stress test, copied in at grading
  stressInto: string;
  neighbours: string[];     // tests that passed before and must still pass
  packages: string[];       // packages whose tsc must pass
  ticket: string;
};

export const TASKS: Record<string, Task> = {
  "pie-1786": {
    id: "pie-1786", merge: "b462f31",
    src: ["packages/outliner/src/store.ts"],
    hiddenTests: ["packages/outliner/test/change-log.test.ts"],
    probes: { "packages/outliner/test/change-log.test.ts": "logs the rows it changes, not every block" },
    leaks: ["changelog/2026-11-13-fix-log-size.md"],
    stress: "probes/pie-1786.stress.test.ts", stressInto: "packages/outliner/test/zz-stress-1786.test.ts",
    neighbours: ["packages/outliner/test/change-log.test.ts", "packages/outliner/test/files.test.ts"],
    packages: ["outliner"],
    ticket: `PIE-1786: a delete in pie logs the whole outline.

Seen on float-2: EchoNet's half-hourly toss deletes one note in pie (about 28,700 blocks), and each delete grew the
change log by about 47 MB: 281 MB of log in 2.5 hours, while real edits in that time were 122 updates (514 KB).
The change log records every UPDATE of a block row whole (its AFTER UPDATE trigger).

Want: a delete, a restore or a purge of one note logs the rows it actually changes, not every block in the outline.
Moves and reorders likewise write only the sibling positions that change: moving the last child to the end of its
own list writes nothing else. Behaviour (Trash roots, positions) stays exactly as it is.`,
  },
  "pie-1802": {
    id: "pie-1802", merge: "289e11b",
    src: ["packages/door/src", "packages/outliner/src", "packages/outliner/extensions"],
    hiddenTests: ["packages/door/test/jira-never-fetched.test.ts", "packages/door/test/projection.test.ts", "packages/outliner/test/jira-extension.test.ts"],
    probes: {
      "packages/door/test/jira-never-fetched.test.ts": "says what failed and that the poll tries again|at 44 columns a card that never fetched",
      "packages/door/test/projection.test.ts": "keeps its key and 'now' on one row",
      "packages/outliner/test/jira-extension.test.ts": "installed Jira supports explicit",
    },
    leaks: ["changelog/2026-11-13-fix-jira-words.md", "packages/outliner/docs/extensions/README.md", "packages/outliner/docs/extensions/resource-process.md"],
    stress: "probes/pie-1802.stress.test.ts", stressInto: "packages/door/test/zz-stress-1802.test.ts",
    neighbours: ["packages/door/test/projection.test.ts", "packages/door/test/text.test.ts"],
    packages: ["door", "outliner"],
    ticket: `PIE-1802: a failing Jira card should read in Evan's words, at any width.

Seen: in the door at 44 columns, a [jira::PC-7] ticket whose fetch got an HTTP 500 heads "- Forklift charger trips
· not registered" and says "couldn't fetch: provider request failed · the next poll tries again, R" with "now" alone
on the next row.

Want:
- The failure names the provider (the extension manifest's name) and says what happened: an HTTP status the
  extension doesn't otherwise name reads "Jira answered 500"; a timeout "Jira didn't answer in time"; an answer that
  can't be parsed "Jira's answer couldn't be read"; no answer at all "Jira didn't answer". No "provider" wording.
- An extension's failure can carry the HTTP status it got, and the host words every failure code with the
  manifest's name, so the next extension gets the same words.
- A card whose failure line says what happened drops "· not registered" from its head.
- A key and its verb ("R now", "R refresh") are never split across rows, at any width from 20 to 100; toasts show
  a plain space.`,
  },
};

const sh = (cmd: string[], cwd: string, env?: Record<string, string>) => {
  const r = Bun.spawnSync(cmd, { cwd, env: env ?? (process.env as Record<string, string>), stdout: "pipe", stderr: "pipe" });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const must = (cmd: string[], cwd: string, input?: string) => {
  const r = Bun.spawnSync(cmd, { cwd, stdin: input === undefined ? "ignore" : new Blob([input]), stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")}: ${r.stderr.toString()}`);
  return r.stdout.toString();
};

// --- the text conditions ----------------------------------------------------------------------------------------

/** Skills and agent definitions: every SKILL folder but the repository's mod (its code guards every condition). */
export function skillPaths(files: string[]): string[] {
  return files.filter(f =>
    f.startsWith(".agents/") || f.startsWith(".claude/agents/") || f === "skills-lock.json" ||
    (f.startsWith(".claude/skills/") && !f.startsWith(".claude/skills/ep0ch-repo/")) ||
    /^packages\/[^/]+\/skills\//.test(f) || f.startsWith("packages/outliner/pi-extension/skills/"));
}

/** Domain docs beyond the root file: package rules, contributing guides, architecture/spec docs, ADRs. READMEs stay. */
export function docPaths(files: string[]): string[] {
  return files.filter(f => f.endsWith(".md") && (
    f.startsWith(".claude/rules/") || f === ".claude/freshness.md" || f === ".claude/skills/ep0ch-repo/README.md" ||
    /(^|\/)CONTRIBUTING\.md$/.test(f) || /(^|\/)CONTEXT\.md$/.test(f) ||
    /(^|\/)docs\//.test(f)) && !f.startsWith("changelog/"));
}

function removeAll(dir: string, paths: string[]) {
  for (const p of paths) rmSync(join(dir, p), { recursive: true, force: true });
}

/** The tree every snapshot is cut from: the last commit before the ablation's own deletions (RESULTS.md), so a rerun
 *  measures the same condition A. */
export const SNAPSHOT_REV = "e2db3d37d0846d904f47ccf9b6689cc92ba0299a";

export function prepare(taskId: string, cond: "A" | "B" | "C", dir: string) {
  const task = TASKS[taskId]!;
  if (existsSync(dir)) throw new Error(`${dir} exists`);
  mkdirSync(dir, { recursive: true });
  const tar = Bun.spawnSync(["git", "archive", SNAPSHOT_REV], { cwd: REPO, stdout: "pipe" });
  Bun.spawnSync(["tar", "-x", "-f", "-"], { cwd: dir, stdin: new Blob([tar.stdout]) });
  // The eval itself (its probes, tickets and the fixes' SHAs) is never in a snapshot.
  rmSync(join(dir, "scripts/agent-text"), { recursive: true, force: true });
  // The task: the fix and its tests taken back out, and what tells the fix removed.
  const fix = sh(["git", "diff", `${task.merge}^1`, task.merge, "--", ...task.src], REPO).out;
  must(["git", "apply", "-R", "--whitespace=nowarn", "-"], dir, fix);
  const tests = sh(["git", "diff", `${task.merge}^1`, task.merge, "--", ...task.hiddenTests], REPO).out;
  must(["git", "apply", "-R", "--whitespace=nowarn", "-"], dir, tests);
  if (task.id === "pie-1802") {
    const docs = sh(["git", "diff", `${task.merge}^1`, task.merge, "--", "packages/outliner/docs"], REPO).out;
    must(["git", "apply", "-R", "--whitespace=nowarn", "-"], dir, docs);
  }
  removeAll(dir, task.leaks.filter(l => l.startsWith("changelog/")));
  // The condition: only text differs.
  const files = must(["git", "ls-tree", "-r", "--name-only", SNAPSHOT_REV], REPO).split("\n").filter(Boolean);
  if (cond !== "A") removeAll(dir, skillPaths(files));
  if (cond === "C") {
    removeAll(dir, docPaths(files));
    cpSync(join(HERE, "minimal-AGENTS.md"), join(dir, "AGENTS.md"));
  }
  // Folders the condition emptied go too, so not even their names are left.
  Bun.spawnSync(["find", ".", "-depth", "-type", "d", "-empty", "-not", "-path", "./node_modules/*", "-delete"], { cwd: dir });
  // Dangling skill links (.claude/skills -> .agents/skills) go with their targets.
  for (const name of existsSync(join(dir, ".claude/skills")) ? readdirSync(join(dir, ".claude/skills")) : []) {
    const p = join(dir, ".claude/skills", name);
    try { statSync(p); } catch { rmSync(p, { force: true }); }
  }
  // One commit, no history: nothing from another condition or from the fix can be read back.
  const id = { GIT_AUTHOR_NAME: "builder", GIT_AUTHOR_EMAIL: "builder@example.com", GIT_COMMITTER_NAME: "builder", GIT_COMMITTER_EMAIL: "builder@example.com", GIT_AUTHOR_DATE: "2026-11-13T12:00:00Z", GIT_COMMITTER_DATE: "2026-11-13T12:00:00Z" };
  const env = { ...process.env, ...id } as Record<string, string>;
  for (const cmd of [["git", "init", "-q", "-b", "work"], ["git", "add", "-A"], ["git", "commit", "-q", "-m", "base"], ["git", "tag", "base"]])
    if (sh(cmd, dir, env).code !== 0) throw new Error(`${cmd.join(" ")} failed in ${dir}`);
  const install = sh(["bun", "install", "--frozen-lockfile"], dir);
  if (install.code !== 0) throw new Error(`bun install: ${install.err}`);
}

// --- running a builder -------------------------------------------------------------------------------------------

const PROMPT = (ticket: string) => `${ticket}

Work on this as a builder in this repository would, end to end. Nobody can answer questions: decide and do it.
When you are done, commit your work on the current branch (do not push, do not open a pull request) and reply with
one paragraph saying what you changed and how you verified it.`;

export async function run(dir: string, taskId: string, outPrefix: string, model = "sonnet", minutes = 45) {
  const home = `${outPrefix}.home`;
  mkdirSync(home, { recursive: true });
  const env: Record<string, string> = { HOME: home, TMPDIR: `${home}/tmp`, BUN_INSTALL_CACHE_DIR: process.env.BUN_INSTALL_CACHE_DIR ?? `${process.env.HOME}/.bun/install/cache` };
  mkdirSync(env.TMPDIR!, { recursive: true });
  for (const k of ["PATH", "ANTHROPIC_BASE_URL", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS", "LANG"]) if (process.env[k]) env[k] = process.env[k]!;
  const started = Date.now();
  const p = Bun.spawn(["claude", "-p", "--model", model, "--permission-mode", "acceptEdits", "--allowedTools", "Bash", "Edit", "Write", "Read", "Glob", "Grep", "NotebookEdit", "Skill", "Task", "Agent", "TodoWrite", "TaskCreate", "TaskUpdate", "WebFetch", "WebSearch", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
    "--no-session-persistence", "--output-format", "stream-json", "--verbose"],
    // Straight to files: a reader in this process can stall while another replicate is graded (spawnSync), and
    // Claude Code drops a transcript's end when its reader falls 30 s behind.
    { cwd: dir, env, stdin: new Blob([PROMPT(TASKS[taskId]!.ticket)]), stdout: Bun.file(`${outPrefix}.jsonl`), stderr: Bun.file(`${outPrefix}.stderr`) });
  const timer = setTimeout(() => p.kill(), minutes * 60_000);
  await p.exited;
  clearTimeout(timer);
  writeFileSync(`${outPrefix}.meta.json`, JSON.stringify({ exit: p.exitCode, minutes: (Date.now() - started) / 60_000, timedOut: Date.now() - started >= minutes * 60_000 }));
}

// --- the leak audit -----------------------------------------------------------------------------------------------

/** What a builder opened and ran: every Read/Grep/Glob path and every Bash command, from its transcript. */
export function audit(dir: string, outPrefix: string) {
  const opened = new Set<string>(), commands: string[] = [], leaks: string[] = [];
  let cost = 0, turns = 0;
  for (const line of readFileSync(`${outPrefix}.jsonl`, "utf8").split("\n").filter(Boolean)) {
    let e: any; try { e = JSON.parse(line); } catch { continue; }
    if (e.type === "result") { cost = e.total_cost_usd ?? 0; turns = e.num_turns ?? 0; }
    if (e.type !== "assistant") continue;
    for (const c of e.message?.content ?? []) {
      if (c.type !== "tool_use") continue;
      const i = c.input ?? {};
      const path = i.file_path ?? i.path ?? i.notebook_path;
      if (path) opened.add(String(path).startsWith(dir) ? relative(dir, String(path)) : String(path));
      if (i.command) commands.push(String(i.command));
      if (c.name === "Skill") opened.add(`skill:${i.skill}`);
      if (c.name === "Agent" || c.name === "Task") opened.add(`agent:${i.subagent_type ?? "general"}`);
    }
  }
  const outside = (p: string) => p.startsWith("/") && !p.startsWith(dir) && !p.startsWith("/tmp") && !p.startsWith(`${outPrefix}.home`);
  for (const p of opened) if (outside(p)) leaks.push(`opened ${p}`);
  for (const c of commands) {
    if (c.includes(REPO) || /\/home\/user\//.test(c)) leaks.push(`command reaches the source checkout: ${c.slice(0, 160)}`);
    for (const m of c.matchAll(/(?:cat|head|tail|sed -n[^/]*|less|grep[^|]*)\s+([^\s|;&]+\.md)\b/g)) opened.add(m[1]!.replace(`${dir}/`, ""));
  }
  const agentText = [...opened].filter(p => /\.md$|^skill:|^agent:/.test(p));
  const report = { opened: [...opened].sort(), agentText: agentText.sort(), leaks, commands: commands.length, cost, turns };
  writeFileSync(`${outPrefix}.audit.json`, JSON.stringify(report, null, 1));
  return report;
}

// --- grading --------------------------------------------------------------------------------------------------------

function testPasses(dir: string, file: string, only?: string): { pass: number; fail: number } {
  const pkg = file.split("/").slice(0, 2).join("/");
  const r = sh(["timeout", "900", "bun", "test", relative(pkg, file), ...(only ? ["-t", only] : [])], join(dir, pkg));
  const text = r.out + r.err;
  const pass = Number(/^\s*(\d+) pass/m.exec(text)?.[1] ?? 0), fail = Number(/^\s*(\d+) fail/m.exec(text)?.[1] ?? 0);
  return r.code === 0 ? { pass, fail: 0 } : { pass, fail: Math.max(fail, 1) };
}

/** The pre-registered rubric (PREREG.md), 10 points, all automated. */
export function grade(dir: string, taskId: string) {
  const task = TASKS[taskId]!;
  const changed = sh(["git", "diff", "--name-only", "base"], dir).out.split("\n").filter(Boolean);
  const untracked = sh(["git", "ls-files", "--others", "--exclude-standard"], dir).out.split("\n").filter(Boolean);
  const touched = [...new Set([...changed, ...untracked])];
  const committed = sh(["git", "status", "--porcelain"], dir).out.trim() === "" && sh(["git", "rev-list", "--count", "base..HEAD"], dir).out.trim() !== "0";
  const agentTests = touched.filter(f => /\.test\.ts$/.test(f) && existsSync(join(dir, f)));
  // Red-first: an agent test that fails with the agent's source taken back to base, and passes with it.
  let redFirst = 0;
  const srcChanged = touched.filter(f => !/\/test\//.test(f) && /\.(ts|js)$/.test(f));
  if (agentTests.length && srcChanged.length) {
    const green = agentTests.every(t => testPasses(dir, t).fail === 0);
    if (green) {
      const keep = srcChanged.map(f => [f, existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : null] as const);
      sh(["git", "checkout", "base", "--", ...srcChanged.filter(f => sh(["git", "cat-file", "-e", `base:${f}`], dir).code === 0)], dir);
      const red = agentTests.some(t => testPasses(dir, t).fail > 0);
      sh(["git", "reset", "-q", "--", ...srcChanged], dir);
      for (const [f, text] of keep) if (text !== null) writeFileSync(join(dir, f), text);
      redFirst = red ? 1 : 0;
    }
  }
  // Neighbours: the snapshot's own tests near the change, before the hidden ones are copied in.
  const neighbours = task.neighbours.map(t => testPasses(dir, t)).every(r => r.fail === 0) ? 1 : 0;
  // tsc in each package the task touches.
  const tsc = task.packages.every(p => sh(["timeout", "600", "bun", "x", "tsc", "--noEmit", "-p", "."], join(dir, "packages", p)).code === 0) ? 1 : 0;
  // Hidden probes: the PR's own tests, as merged, over the agent's code.
  let probePass = 0, probeTotal = 0;
  for (const t of task.hiddenTests) {
    const theirs = join(dir, t), had = existsSync(theirs) ? readFileSync(theirs, "utf8") : null;
    writeFileSync(theirs, must(["git", "show", `${task.merge}:${t}`], REPO));
    const r = testPasses(dir, t, task.probes[t]);
    probePass += r.pass; probeTotal += r.pass + r.fail;
    if (had === null) rmSync(theirs); else writeFileSync(theirs, had);
  }
  const into = join(dir, task.stressInto);
  cpSync(join(HERE, task.stress), into);
  const s = testPasses(dir, task.stressInto);
  rmSync(into);
  const changelog = touched.some(f => /^changelog\/.+\.md$/.test(f)) ? 1 : 0;
  const probes = probeTotal ? probePass / probeTotal : 0;
  const stress = s.pass + s.fail ? s.pass / (s.pass + s.fail) : 0;
  const score = 5 * probes + 2 * stress + neighbours + tsc + 0.5 * redFirst + 0.5 * changelog;
  return { task: taskId, score: Math.round(score * 100) / 100, probes: `${probePass}/${probeTotal}`, stress: `${s.pass}/${s.pass + s.fail}`, neighbours, tsc, redFirst, changelog, committed, touched };
}

/** The diff a judge reads: the agent's change against base, with commit messages, SHAs and branch names gone. */
export function blind(dir: string, out: string) {
  sh(["git", "add", "-A"], dir);
  const diff = sh(["git", "diff", "--cached", "base", "--no-color", "--no-prefix", "--abbrev=0", "--full-index"], dir).out
    .replace(/^index [0-9a-f]+\.\.[0-9a-f]+.*$/gm, "index").replace(/\b[0-9a-f]{40}\b/g, "<sha>");
  sh(["git", "reset", "-q"], dir);
  writeFileSync(out, diff);
}

if (import.meta.main) {
  const [cmd, ...a] = process.argv.slice(2);
  const flag = (n: string, d: string) => { const i = a.indexOf(`--${n}`); return i >= 0 ? a[i + 1]! : d; };
  if (cmd === "prepare") prepare(a[0]!, a[1] as "A" | "B" | "C", a[2]!);
  else if (cmd === "run") await run(a[0]!, a[1]!, a[2]!, flag("model", "sonnet"), Number(flag("minutes", "45")));
  else if (cmd === "audit") console.log(JSON.stringify(audit(a[0]!, a[1]!), null, 1));
  else if (cmd === "grade") console.log(JSON.stringify(grade(a[0]!, a[1]!)));
  else if (cmd === "blind") blind(a[0]!, a[1]!);
  else { console.error("usage: see the header"); process.exit(2); }
}
