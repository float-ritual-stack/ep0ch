// Hidden stress test for the ablation's PIE-1786 task (copied into packages/outliner/test at grading only).
// Behaviour must not change, and every Trash/position path must log only what it changes.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OutlinerStore } from "../src/store";

function seeded() {
  const dir = mkdtempSync(join(tmpdir(), "stress-1786-"));
  const file = join(dir, "garden.sqlite");
  const store = new OutlinerStore(file);
  const bed = store.create("Raised bed");
  const rows = Array.from({ length: 40 }, (_, i) => store.create(`Row ${i}`, bed.id));
  const loose = Array.from({ length: 200 }, (_, i) => store.create(`Loose seed ${i}`));
  const logged = (f: () => void) => {
    const before = store.log.cursor().lsn;
    f();
    return store.log.range(before, 20_000).entries.filter(e => e.tbl === "blocks").length;
  };
  const roots = () => {
    const db = new Database(file, { readonly: true });
    const out = new Map((db.query("SELECT id, effective_deleted_root_id AS r, position AS p FROM blocks").all() as Array<{ id: string; r: string | null; p: number }>).map(x => [x.id, x]));
    db.close();
    return out;
  };
  return { store, bed, rows, loose, logged, roots };
}

test("a subtree delete and restore set each Trash root right and log only the subtree", () => {
  const { store, bed, rows, logged, roots } = seeded();
  const kids = [0, 1, 2].map(i => store.create(`Seedling ${i}`, rows[5]!.id));
  const n = logged(() => store.delete(rows[5]!.id, { author: "user" }));
  expect(n).toBeLessThanOrEqual(kids.length + 3);
  let r = roots();
  for (const k of kids) expect(r.get(k.id)!.r).toBe(rows[5]!.id);
  expect(r.get(rows[6]!.id)!.r).toBeNull();
  expect(logged(() => store.restore(rows[5]!.id, { author: "user" }))).toBeLessThanOrEqual(kids.length + 3);
  r = roots();
  for (const k of kids) expect(r.get(k.id)!.r).toBeNull();
  expect(store.children(bed.id).length).toBe(40);
  store.close();
});

test("a child deleted first keeps its own Trash root through its parent's delete and restore", () => {
  const { store, rows, roots } = seeded();
  const leaf = store.create("Leaf", rows[3]!.id);
  store.delete(leaf.id, { author: "user" });
  store.delete(rows[3]!.id, { author: "user" });
  expect(roots().get(leaf.id)!.r).toBe(leaf.id);
  store.restore(rows[3]!.id, { author: "user" });
  expect(roots().get(leaf.id)!.r).toBe(leaf.id);
  expect(roots().get(rows[3]!.id)!.r).toBeNull();
  store.close();
});

test("moves and reorders keep a dense order and log only the places that change", () => {
  const { store, bed, rows, logged } = seeded();
  // Swap two neighbours in the middle: two positions change (plus the moved block's own row).
  expect(logged(() => store.move(rows[20]!.id, bed.id, 21, { author: "user" }))).toBeLessThanOrEqual(3);
  const order = store.children(bed.id).map(b => b.id);
  expect(new Set(order).size).toBe(40);
  // A reorder that changes nothing writes nothing.
  expect(logged(() => store.reorderChildren(bed.id, order, { author: "user" }))).toBe(0);
  // Reversing writes every row, and the order is exactly the reverse.
  const reversed = [...order].reverse();
  store.reorderChildren(bed.id, reversed, { author: "user" });
  expect(store.children(bed.id).map(b => b.id)).toEqual(reversed);
  store.close();
});

test("a delete among 240 blocks stays small however many notes the outline has", () => {
  const { store, loose, logged } = seeded();
  expect(logged(() => store.delete(loose[100]!.id, { author: "agent", actorId: "echo-bot" }))).toBeLessThanOrEqual(3);
  store.close();
});
