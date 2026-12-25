// A figure sized while its note has changed and no frame has drawn the change (figure-actions.ts, figureIn): the same figure
// takes the size, in a reader and in a river column's digest; another that took its place never does.
import { expect, test } from "bun:test";
import { NoteSurface, type SurfaceHost } from "../src/surface/note";
import { USER } from "../src/socket";

const id = "61111111-2222-4333-8444-555555555555";
const table = (row: string) => `::graph-table\ncolumns: [bed, crop]\nrows:\n  - [${row}, leeks]\n::`;
const note = (revision: number, ...parts: string[]) => ({ id, text: ["Beds", ...parts].join("\n\n"), parentId: null, childIds: [], createdAt: 0, updatedAt: 0, author: "you", revision, properties: [] }) as any;

/** A surface that has drawn `was`, on a service that holds `now`; `sent` is what a size writes. */
function drawn(was: any, now: any, draw: (s: NoteSurface, m: any, h: SurfaceHost) => void) {
  const sent: any[] = [];
  const board = { ancestors: async () => [], comments: async () => [], get: async () => now, request: async (name: string, p: any) => { if (name !== "draft.patch") throw new Error(`${name}: not on this board`); sent.push(p); return { outcome: "applied" }; } };
  const host = { ctx: { board, flash() {}, redraw() {}, t: { cols: 120, rows: 40, cellW: 9, cellH: 16, kitty: false }, graphics: false }, redraw() {}, navigate() {} } as any as SurfaceHost;
  const surface = new NoteSurface();
  surface.show(was, host);
  draw(surface, was, host);
  return { sent, size: () => surface.act("figure.size", { figure: "1", width: "full" }, host, USER) };
}
const reader = (s: NoteSurface, _m: any, h: SurfaceHost) => { s.render(100, 40, h); };
const column = (s: NoteSurface, m: any, h: SurfaceHost) => { s.digest(m, 100, h); };

for (const [where, draw] of [["a reader", reader], ["a river column", column]] as const) {
  test(`${where}: the same figure, at the note's new revision, takes the size`, async () => {
    const at = drawn(note(1, "Before.", table("north")), note(2, "After, at more length.", table("north")), draw);
    await at.size();
    expect(at.sent).toHaveLength(1);
    expect(at.sent[0]).toMatchObject({ blockId: id, revision: 2 });
  });

  test(`${where}: a figure that moved into the number of one just deleted isn't sized for it`, async () => {
    const at = drawn(note(1, table("north"), table("south")), note(2, table("south")), draw);
    await expect(at.size()).rejects.toThrow("the figure's note changed");
    expect(at.sent).toEqual([]);
  });

  test(`${where}: a figure put in above, like it in kind and title, isn't sized for it`, async () => {
    const at = drawn(note(1, table("north")), note(2, table("new"), table("north")), draw);
    await expect(at.size()).rejects.toThrow("the figure's note changed");
    expect(at.sent).toEqual([]);
  });
}
