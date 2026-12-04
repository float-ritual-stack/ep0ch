// Hidden stress test for the ablation's PIE-1802 task (copied into packages/door/test at grading only).
import { expect, test } from "bun:test";
import { fetchFailedWords, projectionLayout, type ResourceProjection } from "../src/projection";
import { wrap } from "../src/text";

const card = (over: Record<string, unknown>): ResourceProjection => ({
  anchor: { kind: "directive", line: 1, start: 0, end: 6 }, provider: "jira", label: "Jira", propertyKey: "jira",
  options: { unknown: [] }, status: "ready", fields: [], ...over,
}) as unknown as ResourceProjection;

/** No row ends with the key alone, and no row starts with its verb. */
function heldTogether(line: string, from: number, to: number) {
  for (let w = from; w <= to; w++) {
    const rows = wrap(line, w).map(r => r.trim());
    expect({ w, split: rows.filter((r, i) => /(^|\s)R$/.test(r) && /^(now|refresh)\b/.test(rows[i + 1] ?? "")) }).toEqual({ w, split: [] });
  }
}

test("R now holds through long failure reasons at every width from 12 to 120", () => {
  for (const fetchError of ["Jira answered 503", "Jira didn't answer", "Jira's answer couldn't be read", "Jira answered 502 while the board was being reindexed overnight by the vendor's maintenance window"])
    for (const fetchRetry of ["poll", "hourly"] as const) heldTogether(`  ${fetchFailedWords({ fetchError, fetchRetry })}`, 12, 120);
});

test("a never-fetched or unregistered card whose fetch failed heads with its title alone, and its reason names Jira", () => {
  for (const status of ["not-fetched", "not-registered"]) {
    const layout = projectionLayout(card({ status, key: "PC-7", fetchError: "Jira answered 500", fetchRetry: "poll", reason: "PC-7 is not registered yet." }));
    expect(layout.lines[0]).toBe("- Jira PC-7");
    const said = layout.lines.join(" ");
    expect(said).toContain("Jira answered 500");
    expect(said).not.toContain("provider");
  }
});

test("a card with no failure keeps its status in the head", () => {
  const layout = projectionLayout(card({ status: "not-registered", key: "PC-8", reason: "PC-8 is not registered yet." }));
  expect(layout.lines[0]).toContain("not registered");
});
