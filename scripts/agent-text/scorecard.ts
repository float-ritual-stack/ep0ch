#!/usr/bin/env bun
// The scorecard: medians per task and condition, the pre-registered prune rule applied, and which agent text the
// replicates actually opened. Prints Markdown and writes <out>/scorecard.json.
//   bun scripts/agent-text/scorecard.ts <out dir>
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2]!;
const key = JSON.parse(readFileSync(join(out, "key.json"), "utf8")) as Record<string, { task: string; cond: string; rep: number; attempt: number }>;
type Row = { id: string; task: string; cond: string; rep: number; score: number; judge: number | null; probes: string; stress: string; redFirst: number; changelog: number; tsc: number; neighbours: number; leaked: boolean; cost: number; minutes: number; turns: number; opened: string[] };
const rows: Row[] = [];
for (const [id, k] of Object.entries(key)) {
  if ((k as { superseded?: boolean }).superseded) continue;
  const g = join(out, `${id}.grade.json`);
  if (!existsSync(g)) continue;
  const grade = JSON.parse(readFileSync(g, "utf8"));
  const audit = JSON.parse(readFileSync(join(out, `${id}.audit.json`), "utf8"));
  const meta = JSON.parse(readFileSync(join(out, `${id}.meta.json`), "utf8"));
  const j = existsSync(join(out, `${id}.judge.json`)) ? JSON.parse(readFileSync(join(out, `${id}.judge.json`), "utf8")) : null;
  rows.push({ id, ...k, ...grade, judge: j?.score ?? null, cost: audit.cost, turns: audit.turns, minutes: Math.round(meta.minutes), opened: audit.agentText });
}
const valid = rows.filter(r => !r.leaked);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : NaN; };
// PREREG.md: 3 replicates per task and condition. A missing or leaked one means no verdict, never a deletion by absence.
const REPS = Number(process.argv[3] ?? 3);
const tasks = [...new Set(Object.values(key).map(k => k.task))].sort();
const short = tasks.flatMap(t => ["A", "B", "C"].map(c => [t, c, valid.filter(r => r.task === t && r.cond === c).length] as const)).filter(([, , n]) => n < REPS);
if (short.length) {
  for (const [t, c, n] of short) console.error(`${t} ${c}: ${n} of ${REPS} valid runs`);
  console.error("no verdict: rerun the missing replicates first (run-all.ts skips the ones already graded)");
  process.exit(1);
}
const med: Record<string, Record<string, number>> = {}, jmed: Record<string, Record<string, number>> = {};
for (const t of tasks) for (const c of ["A", "B", "C"]) {
  const these = valid.filter(r => r.task === t && r.cond === c);
  (med[t] ??= {})[c] = median(these.map(r => r.score));
  (jmed[t] ??= {})[c] = median(these.map(r => r.judge).filter((x): x is number => x !== null));
}
/** PREREG.md rules 1 and 2: keep the larger set only if it beats the smaller by 2 on one task and loses by no more than 1 on any. */
const keeps = (big: string, small: string) => tasks.some(t => med[t]![big]! >= med[t]![small]! + 2) && tasks.every(t => med[t]![big]! >= med[t]![small]! - 1);
const verdict = { skills: keeps("A", "B") ? "keep" : "delete", docs: keeps("B", "C") ? "keep" : "delete" };
const openedBy: Record<string, string[]> = {};
for (const r of valid) for (const f of r.opened) (openedBy[f] ??= []).push(`${r.task}/${r.cond}${r.rep}`);

console.log(`| task | cond | scores (rep 1-3) | median | judge median | probes | stress | red-first | changelog | cost $ | min |`);
console.log(`|---|---|---|---|---|---|---|---|---|---|---|`);
for (const t of tasks) for (const c of ["A", "B", "C"]) {
  const these = valid.filter(r => r.task === t && r.cond === c).sort((a, b) => a.rep - b.rep);
  console.log(`| ${t} | ${c} | ${these.map(r => r.score).join(", ")} | **${med[t]![c]}** | ${jmed[t]![c]} | ${these.map(r => r.probes).join(" ")} | ${these.map(r => r.stress).join(" ")} | ${these.map(r => r.redFirst).join("")} | ${these.map(r => r.changelog).join("")} | ${these.map(r => r.cost.toFixed(2)).join(" ")} | ${these.map(r => r.minutes).join(" ")} |`);
}
console.log(`\nPrune rule: skills (A vs B) → **${verdict.skills}**; domain docs (B vs C) → **${verdict.docs}**`);
console.log(`Leaked runs excluded: ${rows.filter(r => r.leaked).length}`);
console.log(`\nAgent text opened (by run):`);
for (const [f, by] of Object.entries(openedBy).sort((a, b) => b[1].length - a[1].length)) console.log(`- ${f}: ${by.length} (${by.join(", ")})`);
writeFileSync(join(out, "scorecard.json"), JSON.stringify({ medians: med, judgeMedians: jmed, verdict, openedBy, rows }, null, 1));
