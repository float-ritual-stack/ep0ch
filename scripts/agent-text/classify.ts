#!/usr/bin/env bun
// Classifies every claim in the repository's agent-facing text into the three buckets of the agent-text audit:
// restates (the code or a type already says it), enforceable (a lint, type, guard or test could check it) and
// judgment (a call no check can make). One headless Claude run per chunk of a file, in a clean environment.
//   bun scripts/agent-text/classify.ts <file list> <out.jsonl> [--model haiku] [--jobs 8]
// Re-running skips chunks already in <out.jsonl>.
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { model: { type: "string", default: "haiku" }, jobs: { type: "string", default: "8" } } });
const [listFile, outFile] = positionals;
if (!listFile || !outFile) { console.error("usage: classify.ts <file list> <out.jsonl>"); process.exit(2); }

const CHUNK = 14_000;
type Chunk = { file: string; index: number; text: string };

/** Splits at headings, then at blank lines, so a chunk is whole sections of at most CHUNK bytes. */
export function chunks(file: string, text: string): Chunk[] {
  const parts = text.split(/\n(?=#{1,4} )/);
  const out: Chunk[] = [];
  let cur = "";
  const push = () => { if (cur.trim()) out.push({ file, index: out.length, text: cur }); cur = ""; };
  for (const part of parts) {
    if (cur.length + part.length > CHUNK) push();
    if (part.length > CHUNK) {
      for (const para of part.split(/\n\n/)) { if (cur.length + para.length > CHUNK) push(); cur += para + "\n\n"; }
    } else cur += part + "\n";
  }
  push();
  return out;
}

const PROMPT = `You audit agent-facing documentation in a TypeScript monorepo (bun workspaces: outline-core, outliner, door, claude-mod).
Split the text below into claims (a claim is one instruction, rule, fact or description; a bullet or a sentence group about one thing).
Classify each claim's bytes into exactly one bucket:
- "restates": describes what code, a type, a CLI's --help, a file layout or an API already expresses (signatures, flags, which file holds what, how a function behaves). An agent could read the code instead.
- "enforceable": a rule a linter, compiler check, typed API, guard hook or test could check mechanically (forbidden commands, naming, required files, link validity, version bumps, banned patterns in code or tests).
- "judgment": a design principle, trade-off, priority, taste or process call that no automated check can make.
- "history": narrative of what happened, dates, incidents, who said what, without a rule.
Reply with ONLY a JSON object, no prose, no code fence:
{"bytes":{"restates":N,"enforceable":N,"judgment":N,"history":N},"enforceable_rules":["<=15 words each, max 6"],"judgment_keep":["<=15 words each: the most important judgment calls, max 4"]}
The four byte counts must sum to roughly the chunk's length (CHUNKLEN bytes).
--- FILE: FILENAME (chunk INDEX) ---
`;

async function classify(c: Chunk): Promise<Record<string, unknown>> {
  const prompt = PROMPT.replace("CHUNKLEN", String(c.text.length)).replace("FILENAME", c.file).replace("INDEX", String(c.index)) + c.text;
  const env: Record<string, string> = {};
  for (const k of ["PATH", "ANTHROPIC_BASE_URL", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS"]) if (process.env[k]) env[k] = process.env[k]!;
  env.HOME = process.env.AGENT_TEXT_HOME ?? "/tmp/agent-text-home";
  for (let attempt = 0; attempt < 3; attempt++) {
    const p = Bun.spawn(["claude", "-p", "--model", values.model!, "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--no-session-persistence", "--tools", "", "--output-format", "json"], { stdin: new Blob([prompt]), stdout: "pipe", stderr: "pipe", env, cwd: env.HOME });
    const out = await new Response(p.stdout).text();
    await p.exited;
    try {
      const result = String(JSON.parse(out).result ?? "");
      const json = JSON.parse(result.slice(result.indexOf("{"), result.lastIndexOf("}") + 1));
      return { file: c.file, chunk: c.index, size: c.text.length, ...json };
    } catch { /* retry */ }
  }
  return { file: c.file, chunk: c.index, size: c.text.length, error: "unparsed" };
}

if (import.meta.main) {
  const done = new Set<string>();
  if (existsSync(outFile)) for (const line of readFileSync(outFile, "utf8").split("\n").filter(Boolean)) { const r = JSON.parse(line); if (!r.error) done.add(`${r.file}#${r.chunk}`); }
  const files = readFileSync(listFile, "utf8").split("\n").filter(Boolean);
  const queue = files.flatMap(f => chunks(f, readFileSync(f, "utf8"))).filter(c => !done.has(`${c.file}#${c.index}`));
  console.error(`${queue.length} chunks to classify`);
  let n = 0;
  await Promise.all(Array.from({ length: Number(values.jobs) }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      const r = await classify(c);
      appendFileSync(outFile, JSON.stringify(r) + "\n");
      if (++n % 20 === 0) console.error(`${n} done`);
    }
  }));
}
