#!/usr/bin/env bun
// Runs every replicate of the pre-registered ablation: tasks x conditions x reps, in a shuffled order, a few at a
// time, each in an opaquely named snapshot. The condition of each run is written only to <out>/key.json.
//   bun scripts/agent-text/run-all.ts <out dir> [--reps 3] [--jobs 3] [--model sonnet]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { audit, blind, grade, prepare, run, TASKS } from "./ablation";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { reps: { type: "string", default: "3" }, jobs: { type: "string", default: "3" }, model: { type: "string", default: "sonnet" } } });
const out = resolve(positionals[0] ?? "/var/tmp/abl/out");
mkdirSync(out, { recursive: true });
const keyFile = join(out, "key.json");
const key: Record<string, { task: string; cond: string; rep: number; attempt: number; dir: string }> = existsSync(keyFile) ? JSON.parse(readFileSync(keyFile, "utf8")) : {};

const plan: { task: string; cond: "A" | "B" | "C"; rep: number }[] = [];
for (const task of Object.keys(TASKS)) for (const cond of ["A", "B", "C"] as const) for (let rep = 1; rep <= Number(values.reps); rep++) plan.push({ task, cond, rep });
for (let i = plan.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [plan[i], plan[j]] = [plan[j]!, plan[i]!]; }

const opaque = () => crypto.getRandomValues(new Uint8Array(6)).reduce((s, b) => s + b.toString(16).padStart(2, "0"), "");
const done = (p: (typeof plan)[number]) => Object.values(key).some(k => k.task === p.task && k.cond === p.cond && k.rep === p.rep && existsSync(join(out, `${Object.keys(key).find(id => key[id] === k)}.grade.json`)));

async function one(p: (typeof plan)[number], attempt = 1): Promise<void> {
  const id = opaque();
  const dir = `/var/tmp/abl/runs/${id}`;
  key[id] = { ...p, attempt, dir };
  writeFileSync(keyFile, JSON.stringify(key, null, 1));
  prepare(p.task, p.cond, dir);
  const prefix = join(out, id);
  await run(dir, p.task, prefix, values.model);
  const a = audit(dir, prefix);
  if (a.leaks.length && attempt === 1) { console.error(`${id} leaked (${a.leaks[0]}); rerunning`); return one(p, 2); }
  writeFileSync(`${prefix}.grade.json`, JSON.stringify({ ...grade(dir, p.task), leaked: a.leaks.length > 0 }));
  blind(dir, `${prefix}.diff`);
  console.error(`${new Date().toISOString()} ${id} done`);
}

const queue = plan.filter(p => !done(p));
console.error(`${queue.length} runs`);
await Promise.all(Array.from({ length: Number(values.jobs) }, async () => {
  for (let p = queue.shift(); p; p = queue.shift()) {
    try { await one(p); } catch (e) { console.error(`run failed: ${p.task} ${p.rep}: ${(e as Error).message.slice(0, 300)}`); }
  }
}));
