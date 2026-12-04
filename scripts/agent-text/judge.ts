#!/usr/bin/env bun
// The blinded judge (secondary score, PREREG.md): each replicate's diff alone, under an opaque id, in shuffled order,
// read by a different model from the builders', with no tools. It never sees the condition, a branch, a SHA or a note.
//   bun scripts/agent-text/judge.ts <out dir> [--model opus]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { TASKS } from "./ablation";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { model: { type: "string", default: "opus" }, jobs: { type: "string", default: "4" } } });
const out = positionals[0]!;
const key = JSON.parse(readFileSync(join(out, "key.json"), "utf8")) as Record<string, { task: string }>;

const PROMPT = (ticket: string, diff: string) => `You review one pull request's diff against its ticket, for a TypeScript monorepo (bun; packages
outline-core, outliner, door). You see only the diff. Score it 0-10:
- correctness: does it do what the ticket asks, without changing behaviour it shouldn't (0-4)
- tests: a focused test that would fail without the change and pass with it, with made-up fixtures (0-3)
- craft: a small, direct change in the code's own style; no parallel implementation, no dead code, no hacks (0-2)
- delivery: a changelog entry and comments that say why (0-1)
Reply with ONLY a JSON object: {"correctness":N,"tests":N,"craft":N,"delivery":N,"score":N,"why":"<=40 words"}

TICKET:
${ticket}

DIFF:
${diff.length > 120_000 ? diff.slice(0, 120_000) + "\n[diff cut at 120,000 characters]" : diff}`;

async function judge(id: string) {
  const diff = readFileSync(join(out, `${id}.diff`), "utf8");
  const env: Record<string, string> = { HOME: "/tmp/agent-text-judge-home" };
  for (const k of ["PATH", "ANTHROPIC_BASE_URL", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS"]) if (process.env[k]) env[k] = process.env[k]!;
  for (let attempt = 0; attempt < 3; attempt++) {
    const p = Bun.spawn(["claude", "-p", "--model", values.model!, "--tools", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--no-session-persistence", "--output-format", "json"],
      { stdin: new Blob([PROMPT(TASKS[key[id]!.task]!.ticket, diff || "(empty diff: no change)")]), stdout: "pipe", stderr: "pipe", env, cwd: "/tmp" });
    const text = await new Response(p.stdout).text();
    await p.exited;
    try {
      const r = String(JSON.parse(text).result);
      return JSON.parse(r.slice(r.indexOf("{"), r.lastIndexOf("}") + 1));
    } catch { /* retry */ }
  }
  return { score: null, why: "unparsed" };
}

Bun.spawnSync(["mkdir", "-p", "/tmp/agent-text-judge-home"]);
const ids = readdirSync(out).filter(f => f.endsWith(".diff")).map(f => f.slice(0, -5)).filter(id => !existsSync(join(out, `${id}.judge.json`)));
ids.sort(() => Math.random() - 0.5);
await Promise.all(Array.from({ length: Number(values.jobs) }, async () => {
  for (let id = ids.shift(); id; id = ids.shift()) writeFileSync(join(out, `${id}.judge.json`), JSON.stringify(await judge(id)));
}));
