import type { Desk } from "../../src/desk/desk";
import { USER } from "../../src/socket";
import type { ActRequest } from "../../src/surface/actions";
import { visible } from "../../src/style";
// PIE-439: the showcase screen, figures: steps, tabs and Markdown kinds. One of the showcase's test files (split from the one file, so a
// section's test is a file of its own); the harness (harness.ts) seeds a scratch outline and opens the screen on it.
// PIE-439: the showcase. Its seed (every section's content, written through the service) and the screen drawing
// each reuse-map section with its real part, by keys, mouse and act. The `scripts/try-it.sh --showcase` script
// (seeding, --reset, its pidfile) is test/try-it.test.ts's. Scratch services only; the seed is fictional.
import { osc52 } from "../../src/surface/selection";
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { readContentSize } from "@ep0ch/outline-core/media-line";
import { NoteSurface, type SurfaceHost } from "../../src/surface/note";
import { App } from "../../src/app";
import { liveBoard } from "../../src/live";
import { type Seeded } from "../../src/showcase/seed";
import { SECTIONS, Showcase } from "../../src/showcase/showcase";
import { SocketBoard } from "../../src/socket";
import { drawNote } from "../../src/notes-cli";
import { outliner, until } from "../scratch";

/** `until` for an answer that takes a request. */
const untilAsync = async (ok: () => Promise<boolean>, what: string, ms = 10_000) => {
  const end = Date.now() + ms;
  while (!(await ok())) { if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await Bun.sleep(50); }
};


const plain = (s: string) => s.replace(/\x1b\[[\d;]*[A-Za-z]/g, "").replace(/[\u{100000}-\u{10FFFD}]/gu, "");

import { useShowcaseScreen } from "./harness";

describe.skipIf(!outliner)("the showcase screen: figures: steps, tabs and Markdown kinds", () => {
  const h = useShowcaseScreen();
  const { scratch, written, press, ch, screen, S } = h;
  let board!: SocketBoard, app!: App, sc!: Showcase, seeded!: Seeded;
  beforeAll(() => { ({ board, app, sc, seeded } = h); });

  const sizingSurfaces: NoteSurface[] = [];
  afterEach(() => { for (const surface of sizingSurfaces.splice(0)) surface.dispose(); });
  test("a hidden graph tab chosen from +N changes the figure", async () => {
    await sc.dispatch.press("section", { name: "tabs" });
    await sc.dispatch.press("section.try");
    const cols = app.t.cols;
    let restore: ActRequest | undefined;
    const paint = () => { app.redraw(); app.flush(); };
    try {
      (app as any).term.info.cols = 60;
      await until(() => { paint(); return [...app.strips.state.rows.values()].some(r => r.tabs.some(t => t.hit?.action === "figure.tab")); }, "the graph tabs strip");
      const row = [...app.strips.state.rows.values()].find(r => r.tabs.some(t => t.hit?.action === "figure.tab"))!;
      restore = { ...row.tabs.find(t => t.on)!.hit!, tile: row.tile };
      let more: { x: number; y: number } | undefined;
      for (let y = 0; y < app.t.rows; y++) for (let x = 0; x < app.t.cols; x++) {
        const hit = app.overflow.stripAt(x, y);
        if (hit?.id === row.id && hit.n === -1) more = { x, y };
      }
      expect(more).toBeDefined();
      press({ kind: "mouse", action: "down", button: 0, ...more! }); paint();
      expect(h.painted.map(visible).join("\n")).toContain("all choices");
      await app.dispatch.press("strip.pick", { strip: row.id, n: row.tabs.length });
      const figures = await app.act({ action: "figures", tile: row.tile, as: "figure-reader" }) as any;
      expect(figures.figures[0].tab).toBe(row.tabs.at(-1)!.hit!.args!.tab);
    } finally {
      app.strips.close(); (app as any).term.info.cols = cols;
      if (restore) await app.dispatch.act(restore, USER);
      press({ kind: "esc" });
    }
  });
  test("one garden report expands cut table cells and decision rows through selection and act", async () => {
    const surface = new NoteSurface(); sizingSurfaces.push(surface);
    const host: SurfaceHost = { ctx: app, redraw() {}, navigate() {} };
    surface.show(seeded.notes.pageReading, host);
    const draw = () => surface.render(67, 100, host).lines.map(plain).join("\n");
    expect(draw()).not.toContain("lantern goes out.");
    const elements = (await surface.act("elements", {}, host, USER) as any).elements;
    const row = elements.find((e: any) => e.label === "row 1 · Window facts");
    expect(row).toBeDefined();
    await surface.act("element.select", { n: row.n }, host, USER);
    expect(draw()).toContain("lantern goes out.");
    await surface.act("figure.row", { figure: "Window decision", row: 1, open: true }, host, { kind: "agent", id: "garden-reader" });
    expect(draw()).toContain("beside the lantern.");
    expect(((await surface.act("elements", {}, host, USER) as any).elements).find((e: any) => e.current)?.label).toBe("row 1 · Window facts");
  });
  const timeline = "::graph-timeline\n---\ntitle: Resize log\nquery: type=showcase-landing\ndate: landed\nheight: 4\n---\n::";
  const sizingReader = async (body: string) => {
    const note = await board.createBlock(null, `Sizing review\n\n${body}`);
    const surface = new NoteSurface(); sizingSurfaces.push(surface);
    const host: SurfaceHost = { ctx: app, redraw() {}, navigate() {} };
    surface.show(note, host);
    const draw = () => surface.render(100, 60, host).lines.map(plain);
    await until(() => draw().some(l => l.includes("Landing 1") || l.includes("Check the latch")), "the sizing figure's rows");
    const bottom = () => {
      const rows = draw(), y = rows.findIndex(l => l.includes("↔ fit"));
      expect(y).toBeGreaterThan(-1);
      return { x: rows[y]!.indexOf("+") + 8, y };
    };
    return { note, surface, host, draw, bottom };
  };


  test("review1134: an answered timeline draws its resolved title", async () => {
    const { draw } = await sizingReader(timeline.replace("Resize log", "Log for {{this.title}}"));
    expect(draw().join("\n")).toContain("LOG FOR SIZING REVIEW");
    expect(draw().join("\n")).not.toContain("{{this.title}}");
  });

  test("review1134: a selected table row keeps the equals sizing key", async () => {
    const { note, surface, host, draw } = await sizingReader(timeline.replace("graph-timeline", "graph-table").replace("date: landed", "columns: [title]\nsort: title\ndirection: asc").replace("height: 4", "height: 8"));
    const elements = (await surface.act("elements", {}, host, USER) as any).elements;
    const first = elements.find((e: any) => e.kind === "row" && e.label.includes("Landing 1"));
    expect(first).toBeDefined();
    await surface.act("element.select", { n: first.n }, host, USER);
    draw();
    surface.key({ kind: "char", ch: "=" }, host);
    await surface.inTurn(async () => {});
    await untilAsync(async () => (await board.get(note.id))!.text.includes("width: full"), "the selected table row's equals key saves full width", 1500);
  });

  test("review 1: a timeline inside a callout saves height and width drags within its frame", async () => {
    const { note, surface, host, bottom, draw } = await sizingReader(`> [!note] Landings\n${timeline.split("\n").map(l => `> ${l}`).join("\n")}`);
    const { x, y } = bottom();
    surface.press(x, y, host); surface.drag(x, y + 3, host); surface.release(x, y + 3, host);
    await until(() => !surface.figureSizing.drag, "the nested drag finishes");
    await surface.inTurn(async () => {});
    expect((await board.get(note.id))!.text).toContain("> height: 7");
    const rows = draw(), top = rows.findIndex(l => l.includes("RESIZE LOG")), side = rows[top]!.lastIndexOf("+");
    surface.press(side, top + 1, host); surface.drag(side + 8, top + 1, host); surface.release(side + 8, top + 1, host);
    await until(() => !surface.figureSizing.drag, "the nested width drag finishes");
    expect((await board.get(note.id))!.text).toContain("> width: full");
    expect(draw().find(l => l.includes("RESIZE LOG"))!.indexOf("+")).toBe(rows[top]!.indexOf("+"));
  });

  test.each(["before resize", "while queued"])("review 3: a changed figure refuses resizing %s", async when => {
    const { note, surface, host, draw } = await sizingReader(timeline);
    const changed = note.text.replace(timeline, `${timeline.replace("Resize log", "Other log")}\n\n${timeline}`);
    const held = Promise.withResolvers<void>();
    const preceding = surface.inTurn(async () => {
      await held.promise;
      await board.update(note.id, changed, note.revision!);
    });
    if (when === "before resize") { held.resolve(); await preceding; }
    const resizing = surface.act("figure.size", { figure: "1", height: 7 }, host, USER).then(() => "saved", e => String(e));
    // The board's socket orders this read after the action's pre-turn read on the old implementation.
    await board.get(note.id);
    held.resolve(); await preceding;
    const result = await resizing;
    expect(draw().join("\n")).toContain("OTHER LOG");
    expect(result).toMatch(/changed.*resize again/i);
    expect((await board.get(note.id))!.text).toBe(changed);
  });

  test("a live table keeps its resize controls when its rows come from a collection", async () => {
    const { note, surface, host, bottom, draw } = await sizingReader(timeline.replace("graph-timeline", "graph-table").replace("date: landed", "columns: title\nsort: title asc").replace("height: 4", "height: 8"));
    const { x, y } = bottom();
    surface.press(x, y, host); surface.drag(x, y + 2, host); surface.release(x, y + 2, host);
    await until(() => !surface.figureSizing.drag, "the table's height is saved");
    await surface.inTurn(async () => {});
    expect((await board.get(note.id))!.text).toContain("height: 10");
    const rows = draw(), footer = rows.findIndex(l => l.includes("↔ fit")), toggle = rows[footer]!.indexOf("↔ fit") + 2;
    surface.press(toggle, footer, host); surface.release(toggle, footer, host);
    await surface.inTurn(async () => {});
    expect((await board.get(note.id))!.text).toContain("width: full");
  });

  test("PIE-1513: dragging a live table's bottom edge past the reader's bottom keeps the edge in sight, saying its rows", async () => {
    const { note, surface, host, draw } = await sizingReader(timeline.replace("graph-timeline", "graph-table").replace("date: landed", "columns: title\nsort: title asc").replace("height: 4", "height: 4\nwidth: full\nlayout: feed") + "\n\n" + Array.from({ length: 30 }, (_, i) => `Bed ${i + 1} is dug.`).join("\n\n"));
    const all = draw(), y = all.findIndex(l => l.includes("↔ full")), x = all[y]!.indexOf("+") + 8;
    expect(y, all.join("\n")).toBeGreaterThan(-1);
    // A reader whose last row is the table's bottom edge, as when the note is scrolled to it.
    const short = () => surface.render(100, h, host).lines.map(plain);
    let h = y;
    while (h < 60 && !short().at(-1)?.includes("↔ full")) h++;
    expect(short().findLastIndex(l => l.includes("↔ full"))).toBe(y);
    surface.press(x, y, host); surface.drag(x, y + 3, host);
    await surface.inTurn(async () => {});
    const held = short(), at = held.findIndex(l => l.includes("let go to save"));
    expect(at, held.slice(-8).join("\n")).toBeGreaterThan(-1);
    expect(held[at]).toContain("7 rows");
    expect((await board.get(note.id))!.text).toContain("height: 4");
    // Further down, then back up past where it started (Codex review): the scroll the drag added goes again, so the
    // edge comes back under the pointer instead of above the reader.
    const scrolled = surface.scroll;
    surface.drag(x, y + 12, host); await surface.inTurn(async () => {}); short();
    expect(surface.scroll).toBeGreaterThan(scrolled);
    surface.drag(x, y - 1, host); await surface.inTurn(async () => {});
    const back = short();
    expect(back.findIndex(l => l.includes("let go to save")), back.join("\n")).toBe(y - 1);
    expect(back[y - 1]).toContain("3 rows");
    surface.release(x, y - 1, host);
    await until(() => !surface.figureSizing.drag, "the table's height is saved");
    await surface.inTurn(async () => {});
    expect((await board.get(note.id))!.text).toContain("height: 3");
  });

  test("review 5: shifted arrows scroll inside a figure and keep the reading position", async () => {
    const { surface, host, draw } = await sizingReader(timeline);
    const elements = (await surface.act("elements", {}, host, USER) as any).elements;
    const control = elements.find((e: any) => e.kind === "figure" && e.label.includes("↔"));
    await surface.act("element.select", { n: control.n }, host, USER);
    const before = draw(), reading = surface.position.reading, scroll = surface.scroll;
    const y = before.findIndex(l => l.includes("RESIZE LOG"));
    expect(before.join("\n")).not.toContain("Landing 4");
    for (let n = 0; n < 4; n++) surface.key({ kind: "down", shift: true }, host);
    const after = draw();
    expect((await surface.act("elements", {}, host, USER) as any).elements.find((e: any) => e.current)).toMatchObject({ kind: "figure", label: control.label });
    expect(after.join("\n")).toContain("Landing 4");
    expect(surface.position.reading).toBe(reading);
    expect(surface.scroll).toBe(scroll);
    expect(after.findIndex(l => l.includes("RESIZE LOG"))).toBe(y);
  });

  test("review 6: showing another note cancels a held figure drag", async () => {
    const { note, surface, host, bottom, draw } = await sizingReader(timeline);
    const other = await board.createBlock(null, `Another note\n\n${timeline}`);
    const { x, y } = bottom();
    surface.press(x, y, host); surface.drag(x, y + 3, host);
    expect(surface.figureSizing.drag).not.toBeNull();
    surface.show(other, host);
    await until(() => draw().some(l => l.includes("Landing 1")), "the second note's figure answers");
    surface.release(x, y + 3, host);
    await until(() => !surface.figureSizing.drag, "the released drag finishes");
    await surface.inTurn(async () => {});
    expect((await board.get(other.id))!.text).toBe(other.text);
    expect((await board.get(note.id))!.text).toBe(note.text);
  });

  test("review 7: a full-width figure keeps its bottom rows aligned with the status picker open", async () => {
    await board.createBlock(null, "Check the latch [sizing-job::yes] [status::todo]");
    const { surface, host, draw } = await sizingReader("::graph-check\n---\ntitle: Wide checks\nquery: sizing-job=yes\ndone: status=done\nwidth: full\n---\n::");
    const before = draw(), top = before.find(l => l.includes("WIDE CHECKS"))!;
    await surface.act("task.menu", { n: 1 }, host, USER);
    await until(() => draw().some(l => l.includes("Mark done")), "the step's status picker");
    const after = draw(), foot = after.find(l => l.includes("↔ full"))!;
    expect(after.findIndex(l => l.includes("Mark done"))).toBeLessThan(after.indexOf(foot));
    expect(surface.render(100, 60, host).wide?.some(r => r.row === after.indexOf(foot))).toBe(true);
    expect(foot.indexOf("+")).toBe(top.indexOf("+"));
    expect(foot.lastIndexOf("+")).toBe(top.lastIndexOf("+"));
  });

  test("review 8: an absurd figure height draws at 200 rows with a warning", async () => {
    // Fail before drawing on uncapped code: the regression must not allocate a billion rows.
    expect(readContentSize({ height: 1_000_000_000 }).height).toBe(200);
    const note = await board.createBlock(null, `Tall figure\n\n${timeline.replace("height: 4", "height: 1000000000")}`);
    const own = new SocketBoard(scratch.sock);
    try {
      const rows = (await drawNote(own, note.id, 100))!.map(plain);
      expect(rows.join("\n")).toMatch(/height: 1000000000.*200/);
      const start = rows.findIndex(l => l.includes("RESIZE LOG"));
      const end = rows.findIndex((l, i) => i > start && /\+[┄─╌·.]{4}/.test(l));
      expect(end - start + 1).toBe(204);
      expect((await board.get(note.id))!.text).toBe(note.text);
    } finally { own.close(); }
  });

  test("PIE-1244: landings read in date order with human times and their parent", async () => {
    const own = new SocketBoard(scratch.sock);
    try {
      const drawn = (await drawNote(own, seeded.notes.figureSizing.id, 100))!.map(plain).join("\n");
      const timeline = drawn.slice(0, drawn.indexOf("WORKSHOP LEDGER"));
      expect(timeline).toMatch(/Oct 23 12:28 AM\s+Landing 1[^\n]*HOME-80/);
      expect(timeline).toMatch(/Landing 1[\s\S]*Landing 2[\s\S]*Landing 3[\s\S]*Landing 4[\s\S]*Landing 5[\s\S]*Landing 6/);
      const note = await board.createBlock(null, 'One day\n::graph-timeline\n---\nquery: type=showcase-landing AND landed=2026-10-23\ndate: landed\ndirection: desc\nmeta: crew\n---\n::');
      const day = (await drawNote(own, note.id, 100))!.map(plain).join("\n");
      expect(day).toMatch(/3:35 PM\s+Landing 4[^\n]*joiners/);
      expect(day).not.toContain("Oct 23");
      expect(day).toMatch(/Landing 4[\s\S]*Landing 3[\s\S]*Landing 2[\s\S]*Landing 1/);
    } finally { own.close(); }
  }, 20_000);

  test("PIE-1246: a limited timeline says what is left and a full table fills 100 columns", async () => {
    const own = new SocketBoard(scratch.sock);
    try {
      const lines = (await drawNote(own, seeded.notes.figureSizing.id, 100))!.map(plain);
      const table = lines.findIndex(l => l.includes("WORKSHOP LEDGER"));
      const timeline = lines.slice(0, table).join("\n");
      expect(timeline.match(/Landing \d/g)).toHaveLength(6);
      expect(timeline).toContain("+2 more");
      expect(lines[table]!.trim()).toHaveLength(100);
    } finally { own.close(); }
  }, 20_000);

  test("PIE-1246: dragging a figure previews its height, saves YAML on release, and undoes", async () => {
    await app.dispatch.act({ action: "section", args: { name: "live" } }, USER);
    press({ kind: "enter" });
    const tile = S().stages.get(S().sel).top.layoutGet().tiles[0].name;
    await app.dispatch.act({ action: "open", tile, args: { id: seeded.notes.figureSizing.id } }, USER);
    await until(() => screen().includes("WORKSHOP LANDINGS") && screen().includes("Landing 1"), "the build log timeline");
    const before = (await board.get(seeded.notes.figureSizing.id))!;
    try {
      const lines = screen().split("\n"), top = lines.findIndex(l => l.includes("WORKSHOP LANDINGS"));
      const x = lines[top]!.indexOf("WORKSHOP LANDINGS") + 5;
      const bottom = lines.findIndex((l, i) => i > top && l.includes("+") && /[┄─╌·.]{4}/.test(l));
      expect(bottom, lines.slice(top, top + 25).join("\n")).toBeGreaterThan(top);
      press({ kind: "mouse", action: "down", button: 0, x, y: bottom });
      press({ kind: "mouse", action: "drag", button: 0, x, y: bottom + 3 });
      await until(() => plain(h.painted[bottom + 3] ?? "").includes("let go to save"), "the held edge follows the pointer");
      expect((await board.get(before.id))!.text).toBe(before.text);
      press({ kind: "mouse", action: "up", button: 0, x, y: bottom + 3 });
      await untilAsync(async () => /height: \d+/.test((await board.get(before.id))!.text.split("::graph-table")[0]!), "drag writes height into the timeline YAML");
      press({ kind: "char", ch: "z", ctrl: true });
      await untilAsync(async () => (await board.get(before.id))!.text === before.text, "ctrl+z restores the figure YAML");
      const side = screen().split("\n")[top]!.lastIndexOf("+");
      press({ kind: "mouse", action: "down", button: 0, x: side, y: top + 1 });
      press({ kind: "mouse", action: "drag", button: 0, x: side + 10, y: top + 1 });
      press({ kind: "mouse", action: "up", button: 0, x: side + 10, y: top + 1 });
      await untilAsync(async () => /width: full/.test((await board.get(before.id))!.text.split("::graph-table")[0]!), "side drag writes full width");
      press({ kind: "char", ch: "z", ctrl: true });
      await untilAsync(async () => (await board.get(before.id))!.text === before.text, "undo the width");
      await app.dispatch.act({ action: "figure.size", tile, args: { figure: "1", height: 3 } }, USER);
      await until(() => screen().includes("WORKSHOP LANDINGS") && !screen().split("WORKSHOP LEDGER")[0]!.includes("Landing 3"), "height keeps three rows inside the timeline");
      const elements = (await app.act({ action: "elements", tile, as: "figure-reader" }) as any).elements;
      const control = elements.find((e: any) => e.kind === "figure" && /^↔ fit/.test(e.label));
      await app.dispatch.act({ action: "element.select", tile, args: { n: control.n } }, USER);
      const yBefore = screen().split("\n").findIndex(l => l.includes("WORKSHOP LANDINGS"));
      for (let i = 0; i < 4; i++) press({ kind: "down", shift: true });
      expect(screen().split("WORKSHOP LEDGER")[0]).toContain("Landing 3");
      expect(screen().split("\n").findIndex(l => l.includes("WORKSHOP LANDINGS"))).toBe(yBefore);
      ch("=");
      await untilAsync(async () => /width: full/.test((await board.get(before.id))!.text.split("::graph-table")[0]!), "= writes full width");
      press({ kind: "char", ch: "z", ctrl: true });
      await untilAsync(async () => !/width: full/.test((await board.get(before.id))!.text.split("::graph-table")[0]!), "undo =");
      press({ kind: "char", ch: "z", ctrl: true });
      await untilAsync(async () => (await board.get(before.id))!.text === before.text, "undo the height");
    } finally {
      // A test that stops half way leaves the next one its section as it was.
      const now = (await board.get(before.id))!;
      if (now.text !== before.text) await board.update(before.id, before.text, now.revision!);
      await app.dispatch.act({ action: "open", tile, args: { id: seeded.notes.figures.id } }, USER);
      for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
      (app as any).lastInput = 0;
    }
  }, 20_000);

  test("PIE-1099: arrows enter a tab's rows on the first press and keep working after repaint", async () => {
    await app.dispatch.act({ action: "section", args: { name: "tabs" } }, { kind: "user" });
    await until(() => screen().includes("doing 2"), "live tabs");
    press({ kind: "enter" });
    const elements = async () => {
      screen();
      return ((await app.act({ action: "elements", tile: "1", as: "figure-reader" })) as any).elements;
    };
    await untilAsync(async () => { ch("]"); return (await elements()).some((e: any) => e.current && e.kind === "figure"); }, "the first figure tab selected");
    press({ kind: "down" });
    expect((await elements()).find((e: any) => e.current)?.label).toContain("Rebuild the leaning");
    press({ kind: "down" });
    expect((await elements()).find((e: any) => e.current)?.label).toContain("Sow the broad beans");
    press({ kind: "right" });
    press({ kind: "down" });
    expect((await elements()).find((e: any) => e.current)?.label).toContain("Mend the netting");
    const figures = ((await app.act({ action: "figures", tile: "1", as: "figure-reader" })) as any).figures;
    for (const tab of figures[0].tabs) {
      const label = (await elements()).find((e: any) => e.kind === "figure" && e.label.startsWith(tab.value + " "));
      await app.dispatch.act({ action: "element.select", tile: "1", args: { n: label.n } }, { kind: "user" });
      press({ kind: "enter" }); screen();
      press({ kind: "down" });
      const es = await elements(), current = es.find((e: any) => e.current);
      expect(current?.kind).toBe(tab.count ? "row" : "figure");
      press({ kind: "right" }); screen();
      const now = ((await app.act({ action: "figures", tile: "1", as: "figure-reader" })) as any).figures[0].tab;
      expect(now).not.toBe(tab.value);
    }
    press({ kind: "esc" });
    expect((await elements()).some((e: any) => e.current)).toBe(false);
    await app.dispatch.act({ action: "figure.tab", tile: "1", args: { tab: "doing" } }, { kind: "user" });
    for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
  }, 20_000);

  for (const kind of ["tabs", "table", "check", "decision", "rank", "links"]) {
    test(`PIE-1099: ${kind} rows keep arrow, click and Enter parity across live answers`, async () => {
      await app.dispatch.act({ action: "section", args: { name: "tabs" } }, { kind: "user" });
      screen(); press({ kind: "enter" });
      const notes: { id: string }[] = [];
      for (let i = 0; i < 14; i++) {
        const n = i;
        notes[n] = await board.createBlock(null,
          `Walk ${String(n).padStart(2, "0")} [walk::${kind}] [walk-order::${n}] [walk-group::group-${String(n).padStart(2, "0")}]`);
      }
      const query = `walk=${kind}`;
      const props = [`query: ${query}`, "sort: walk-order", "direction: asc", "columns: [title]",
        ...(kind === "tabs" ? ["group: walk", `order: [${kind}, empty]`] : []),
        ...(kind === "rank" ? ["group: walk-group"] : [])];
      const text = `Walking ${kind}\n\n${kind === "links" ? "::links" : `::graph-${kind}`}\n---\ntitle: Walking\n${(kind === "links" ? [`query: ${query}`] : props).join("\n")}\n---\n::`;
      const note = await board.createBlock(null, text);
      const desk = S().stages.get(S().sel).top;
      const tile = desk.layoutGet().tiles[0].name;
      const originalTiles = desk.layoutGet().tiles.map((t: any) => t.name);
      await app.dispatch.act({ action: "open", tile, args: { id: note.id } }, { kind: "user" });
      const elements = async () => {
        screen();
        return ((await app.act({ action: "elements", tile, as: "figure-walker" })) as any).elements;
      };
      await untilAsync(async () => (await elements()).some((e: any) => e.kind === "row"), `${kind} rows`);
      const first = (await elements()).find((e: any) => e.kind === "row");
      await app.dispatch.act({ action: "element.select", tile, args: { n: first.n } }, { kind: "user" });
      if (kind === "links") await app.dispatch.act({ action: "list.enter", tile, args: { list: "1", on: true } }, { kind: "user" });
      screen();
      press({ kind: "down" });
      const selected = () => elements().then((es: any[]) => es.find(e => e.current));
      expect((await selected())?.label).toContain(kind === "rank" ? "group-01" : "Walk 01");
      press({ kind: "up" });
      expect((await selected())?.label).toContain(kind === "rank" ? "group-00" : "Walk 00");
      // A burst reaches a row beyond the viewport before the next paint.
      for (let n = 0; n < 12; n++) press({ kind: "down" });
      if (kind === "tabs") {
        press({ kind: "right" });
        expect(((await app.act({ action: "figures", tile, as: "figure-walker" })) as any).figures[0].tab).toBe("empty");
        screen(); press({ kind: "down" }); press({ kind: "left" }); screen(); press({ kind: "down" });
        for (let n = 0; n < 12; n++) press({ kind: "down" });
      }
      expect((await selected())?.label).toContain(kind === "rank" ? "group-12" : "Walk 12");
      press({ kind: "down" }); screen(); press({ kind: "down" });
      expect((await selected())?.label).toContain(kind === "rank" ? "group-13" : "Walk 13");
      await board.createBlock(null, `Walk 14 [walk::${kind}] [walk-order::14] [walk-group::group-14]`);
      await untilAsync(async () => (await selected())?.list?.total === 15, "selection after a live answer adds a row");
      press({ kind: "up" });
      expect((await selected())?.label).toContain(kind === "rank" ? "group-12" : "Walk 12");
      const rows = screen().split("\n"), y = rows.findIndex(l => l.includes(kind === "rank" ? "group-11" : "Walk 11"));
      const x = rows[y]!.indexOf(kind === "rank" ? "group-11" : "Walk 11") + 2;
      press({ kind: "mouse", action: "down", button: 0, x, y });
      press({ kind: "mouse", action: "up", button: 0, x, y });
      expect((await selected())?.label).toContain(kind === "rank" ? "group-11" : "Walk 11");
      expect(desk.layoutGet().tiles.find((t: any) => t.name === tile).showing.id).toBe(note.id);
      // One click selects (its preview follows); it opens nothing (Evan, Oct 21: "select acting like open again").
      await Bun.sleep(300); screen();
      expect(desk.layoutGet().tiles.some((t: any) => t.showing?.id === notes[11]!.id)).toBe(false);
      const picked = await selected();
      await app.dispatch.act({ action: "tile.focus", tile }, { kind: "user" });
      press({ kind: "esc" });
      expect((await elements()).some((e: any) => e.current)).toBe(false);
      await app.dispatch.act({ action: "element.select", tile, args: { n: picked.n } }, { kind: "user" });
      press({ kind: "enter" });
      await until(() => {
        screen();
        return kind === "rank" ? desk.layoutGet().tiles.some((t: any) => t.kind === "query" && t.query?.includes("group-11") && t.cards?.some((c: any) => c.id === notes[11]!.id))
          : desk.layoutGet().tiles.some((t: any) => t.showing?.id === notes[11]!.id);
      }, `${kind} Enter opens its row`);
      await app.dispatch.act({ action: "tile.focus", tile }, { kind: "user" });
      press({ kind: "esc" });
      expect((await elements()).some((e: any) => e.current)).toBe(false);
      for (const added of desk.layoutGet().tiles.filter((t: any) => !originalTiles.map((name: string) => desk.nameOfPane(desk.pane(name))).includes(t.name)))
        await app.dispatch.act({ action: "tile.close", tile: added.name }, { kind: "user" });
      await app.dispatch.act({ action: "open", tile, args: { id: seeded.notes.plotJobs.id } }, { kind: "user" });
      for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
    }, 30_000);
  }

  test("PIE-1100: the sources footer transfers keys on click and Esc closes the panel", async () => {
    await app.dispatch.act({ action: "section", args: { name: "tabs" } }, { kind: "user" });
    press({ kind: "enter" });
    ch("S");
    await until(() => screen().includes("Sources ·"), "the sources panel");
    press({ kind: "enter" });
    await until(() => screen().includes("Query"), "the source open");
    const selectedRows = screen().split("\n"), sy = selectedRows.findIndex(l => l.includes("Query")), sx = selectedRows[sy]!.indexOf("Query");
    const sent = written.length;
    press({ kind: "mouse", action: "down", button: 0, x: sx, y: sy });
    press({ kind: "mouse", action: "drag", button: 0, x: sx + 4, y: sy });
    press({ kind: "mouse", action: "up", button: 0, x: sx + 4, y: sy });
    await until(() => written.slice(sent).includes(osc52("Query")), "panel text copied");
    await app.dispatch.act({ action: "sources.focus", tile: "1", args: { on: false } }, { kind: "user" });
    expect(screen()).toContain("reader has keys");
    expect(screen()).toContain("Query");
    const footerRows = screen().split("\n"), fy = footerRows.findIndex(l => l.includes("reader has keys")), fx = footerRows[fy]!.indexOf("reader has keys") + 4;
    press({ kind: "mouse", action: "down", button: 0, x: fx, y: fy });
    press({ kind: "mouse", action: "up", button: 0, x: fx, y: fy });
    expect(screen()).toContain("sources has keys");
    press({ kind: "mouse", action: "down", button: 0, x: fx, y: fy });
    press({ kind: "mouse", action: "up", button: 0, x: fx, y: fy });
    expect(screen()).toContain("reader has keys");
    const rows = screen().split("\n"), y = rows.findIndex(l => l.includes("Query")), x = rows[y]!.indexOf("Query") + 15;
    press({ kind: "mouse", action: "down", button: 0, x, y });
    press({ kind: "mouse", action: "up", button: 0, x, y });
    expect(screen()).toContain("sources has keys");
    ch("j");
    expect(screen()).toContain("▸");
    press({ kind: "esc" });
    await until(() => !screen().includes("sources has keys"), "Esc closed the panel");
    for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
    (app as any).lastInput = 0;
  }, 20_000);


  // What went red once in ten full runs: the drag after a ctrl+z was refused, as the figure was read off the frame drawn before the undo.
  test("a figure sized right after ctrl+z, before the door draws the undo, keeps the size asked for", async () => {
    await app.dispatch.act({ action: "section", args: { name: "live" } }, USER);
    press({ kind: "enter" });
    const tile = S().stages.get(S().sel).top.layoutGet().tiles[0].name, id = seeded.notes.figureSizing.id;
    await app.dispatch.act({ action: "open", tile, args: { id } }, USER);
    await until(() => screen().includes("WORKSHOP LANDINGS") && screen().includes("Landing 1"), "the build log timeline");
    const before = (await board.get(id))!, figure = async () => (await board.get(id))!.text.split("::graph-table")[0]!;
    try {
      await app.dispatch.act({ action: "figure.size", tile, args: { figure: "1", height: 3 } }, USER);
      await until(() => screen().includes("WORKSHOP LANDINGS") && !screen().split("WORKSHOP LEDGER")[0]!.includes("Landing 3"), "the height drawn");
      press({ kind: "char", ch: "z", ctrl: true });
      expect(await app.dispatch.act({ action: "figure.size", tile, args: { figure: "1", width: "full" } }, USER)).toMatchObject({ wrote: { width: "full" } });
      expect(await figure()).toContain("width: full");
      expect(await figure()).not.toContain("height: 3");
    } finally {
      const now = (await board.get(id))!;
      if (now.text !== before.text) await board.update(id, before.text, now.revision!);
      await app.dispatch.act({ action: "open", tile, args: { id: seeded.notes.figures.id } }, USER);
      for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
      (app as any).lastInput = 0;
    }
  }, 20_000);

  test("the live showcase counts its garden view by block and by page", async () => {
    await app.act({ action: "section", args: { name: "live" }, as: "test-agent" });
    await until(() => screen().includes("by page") && !screen().includes("asking the outline"), "view counts");
    const drawn = screen();
    expect(drawn).toContain("by block");
    expect(drawn).toContain("by page");
    const counts = drawn.slice(drawn.indexOf("GARDEN CHORES BY ADDRESS"), drawn.indexOf("HOUSE JOBS NOW"));
    expect(counts).toMatch(/3\s+3/);
    expect(drawn).not.toContain("view:");
  }, 20_000);

  // Box-test reds of Nov 2 and Nov 6 (PIE-1606): under load the read after ctrl+z was still out when the next field opened, so the
  // field held the revision from before the undo and its save was refused as "the figure changed".
  test("a field opened right after ctrl+z saves, while the read that follows the undo is still out", async () => {
    await app.dispatch.act({ action: "section", args: { name: "tabs" } }, { kind: "user" });
    screen();
    press({ kind: "enter" });
    const tile = S().stages.get(S().sel).top.layoutGet().tiles[0].name;
    const before = (await board.get(seeded.notes.plotJobs.id))!;
    await app.dispatch.act({ action: "sources.at", tile, args: { line: 5 } }, { kind: "user" });
    await app.dispatch.act({ action: "sources.set", tile, args: { param: "density" } }, { kind: "user" });
    screen();
    ch("j");
    press({ kind: "enter" });
    await untilAsync(async () => (await board.get(before.id))!.text.includes('density: "comfortable"'), "density saved");
    await until(() => screen().includes("close sources"), "the saved density field closes");
    const read = board.siteSources.bind(board);
    (board as any).siteSources = async (id: string) => { const answer = await read(id); await Bun.sleep(1000); return answer; };
    try {
      press({ kind: "char", ch: "z", ctrl: true });
      await untilAsync(async () => (await board.get(before.id))!.text === before.text, "ctrl+z restores the figure");
      await app.dispatch.act({ action: "sources.set", tile, args: { param: "title" } }, { kind: "user" });
      press({ kind: "paste", text: "Jobs after the undo" });
      press({ kind: "enter" });
      await untilAsync(async () => (await board.get(before.id))!.text.includes('title: "Jobs after the undo"'), "the field after the undo saved", 5000);
    } finally { (board as any).siteSources = read; }
    await app.dispatch.act({ action: "sources.undo", tile }, { kind: "user" });
    await app.dispatch.act({ action: "sources.close", tile }, { kind: "user" });
    expect((await board.get(before.id))!.text).toBe(before.text);
  }, 30_000);

  test("PIE-1100: figure properties edit in the panel, keep the note as source, and undo once", async () => {
    await app.dispatch.act({ action: "section", args: { name: "tabs" } }, { kind: "user" });
    screen();
    press({ kind: "enter" });
    const tile = S().stages.get(S().sel).top.layoutGet().tiles[0].name;
    const before = (await board.get(seeded.notes.plotJobs.id))!;
    await app.dispatch.act({ action: "sources.at", tile, args: { line: 5 } }, { kind: "user" });
    await app.dispatch.act({ action: "sources.set", tile, args: { param: "title", value: "Jobs beside the water butt" } }, { kind: "user" });
    expect((await board.get(before.id))!.text).toContain('title: "Jobs beside the water butt"');
    await app.dispatch.act({ action: "sources.undo", tile }, { kind: "user" });
    expect((await board.get(before.id))!.text).toBe(before.text);
    await app.dispatch.act({ action: "sources.set", tile, args: { param: "density" } }, { kind: "user" });
    expect(screen()).toContain("comfortable");
    ch("j");
    press({ kind: "enter" });
    await untilAsync(async () => (await board.get(before.id))!.text.includes('density: "comfortable"'), "density saved from its schema choices");
    // The buttons can be clipped while the field still owns the keys; its footer says when the save finished.
    await until(() => screen().includes("close sources"), "the saved density field closes");
    press({ kind: "char", ch: "z", ctrl: true });
    await untilAsync(async () => (await board.get(before.id))!.text === before.text, "one ctrl+z restores the figure");
    expect((await board.get(before.id))!.text).toBe(before.text);
    await app.dispatch.act({ action: "sources.set", tile, args: { param: "title" } }, { kind: "user" });
    press({ kind: "paste", text: "The jobs beside the gate" });
    ch("!");
    press({ kind: "enter" });
    await untilAsync(async () => (await board.get(before.id))!.text.includes('title: "The jobs beside the gate!"'), "title typed in place");
    await app.dispatch.act({ action: "sources.undo", tile }, { kind: "user" });
    const group = await app.dispatch.act({ action: "sources.set", tile, args: { param: "group" } }, { kind: "user" }) as { choices: string[] };
    expect(group.choices).toContain("priority");
    const choiceRows = screen().split("\n"), cy = choiceRows.findIndex(l => l.includes("> stage")) + 1, cx = choiceRows[cy - 1]!.indexOf("> stage") + 2;
    press({ kind: "mouse", action: "down", button: 0, x: cx, y: cy });
    press({ kind: "mouse", action: "up", button: 0, x: cx, y: cy });
    press({ kind: "enter" });
    await untilAsync(async () => (await board.get(before.id))!.text.includes('group: "priority"'), "group chosen by mouse");
    await app.dispatch.act({ action: "sources.undo", tile }, { kind: "user" });
    const invalid = await app.dispatch.act({ action: "sources.set", tile, args: { param: "query", value: "(" } }, { kind: "user" }) as { warning?: string };
    expect(invalid.warning).toBeTruthy();
    expect((await board.get(before.id))!.text).toContain('query: "("');
    await app.dispatch.act({ action: "sources.undo", tile }, { kind: "user" });
    await app.dispatch.act({ action: "sources.close", tile }, { kind: "user" });
    await app.act({ action: "sources.set", tile: "2", args: { source: "1", param: "title", value: "An agent's garden jobs" }, as: "figure-gardener" });
    expect((await board.revisions(before.id)).revisions[0]).toMatchObject({ author: "agent", actorId: "figure-gardener" });
    await app.act({ action: "sources.undo", tile: "2", as: "figure-gardener" });
    expect((await board.get(before.id))!.text).toBe(before.text);
    for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
    (app as any).lastInput = 0;
  }, 20_000);

  test("the wide Sources Query editor selects the rows it draws below a wrapped source warning", async () => {
    await app.dispatch.act({ action: "section", args: { name: "tabs" } }, USER);
    screen();
    const desk = S().stages.get(S().sel).top as Desk;
    const tile = desk.layoutGet().tiles[0]!.name;
    const before = (await board.get(seeded.notes.plotJobs.id))!;
    const title = "Plot jobs";
    await board.update(before.id, before.text.replace(/^query:.*$/m, 'query: "("'), before.revision!);
    try {
      await app.dispatch.act({ action: "sources.at", tile, args: { line: 5 } }, USER);
      await app.dispatch.act({ action: "sources.place", tile, args: { place: "tile" } }, USER);
      await until(() => { screen(); return desk.layoutGet().tiles.some(t => t.name === "sources"); }, "Sources tile");
      await app.dispatch.act({ action: "comment.note", tile }, USER);
      await app.dispatch.act({ action: "comment.place", tile, args: { place: "floating" } }, USER);
      screen();
      await app.dispatch.act({ action: "comment.move", tile, args: { col: 0, row: 0, cols: 60, rows: 20 } }, USER);
      screen();
      await app.dispatch.act({ action: "tile.zoom", tile: "sources" }, USER);
      await app.dispatch.act({ action: "sources.set", tile, args: { param: "title" } }, USER);
      const rows = screen().split("\n");
      const fieldHead = rows.findIndex(l => l.includes("title:"));
      const y = fieldHead + 1;
      const x = rows[y]!.indexOf(title);
      expect(x).toBeGreaterThan(0);
      h.press({ kind: "mouse", action: "down", button: 0, x, y });
      h.press({ kind: "mouse", action: "drag", button: 0, x: x + 4, y });
      h.press({ kind: "mouse", action: "up", button: 0, x: x + 4, y });
      h.press({ kind: "backspace" });
      h.press({ kind: "paste", text: "Winter" });
      await app.dispatch.act({ action: "sources.field", tile, args: { op: "save" } }, USER);
      expect((await board.get(before.id))!.text).toContain(JSON.stringify(title.replace("Plot", "Winter")));
      await app.dispatch.act({ action: "tile.zoom", tile: "sources" }, USER);
    } finally {
      // The seeded note and the two surfaces are shared with the tests after this one.
      for (const step of [
        () => app.dispatch.act({ action: "sources.place", tile, args: { place: "split" } }, USER),
        () => app.dispatch.act({ action: "sources.close", tile }, USER),
        () => app.dispatch.act({ action: "comment.close", tile, args: { discard: true } }, USER),
      ]) await step().catch(() => undefined);
      await board.update(before.id, before.text, (await board.get(before.id))!.revision!);
    }
  });

  test("PIE-1100: inspector fields preserve decoded YAML and unsaved typing", async () => {
    await app.dispatch.act({ action: "section", args: { name: "tabs" } }, { kind: "user" });
    screen(); press({ kind: "enter" });
    const tile = S().stages.get(S().sel).top.layoutGet().tiles[0].name;
    const before = (await board.get(seeded.notes.plotJobs.id))!;
    const title = 'The "shed" \\ path';
    const text = before.text.replace("title: Plot jobs", `title: ${JSON.stringify(title)}`).replace("columns: [title, priority]", "columns:\n  - title\n  - priority").replace("group: stage", "group: soil-hue");
    await board.update(before.id, text, before.revision!);
    await app.dispatch.act({ action: "sources.at", tile, args: { line: 5 } }, { kind: "user" });
    for (const param of ["columns", "title", "group"]) {
      await app.dispatch.act({ action: "sources.set", tile, args: { param } }, { kind: "user" });
      await app.dispatch.act({ action: "sources.field", tile, args: { op: "save" } }, { kind: "user" });
    }
    const yaml = Bun.YAML.parse((await board.get(before.id))!.text.split("---")[1]!) as { title: string; columns: string[]; group: string };
    expect(yaml.columns).toEqual(["title", "priority"]);
    expect(yaml.title).toBe(title);
    expect(yaml.group).toBe("soil-hue");
    await app.dispatch.act({ action: "sources.set", tile, args: { param: "title" } }, { kind: "user" });
    const fieldRows = screen().split("\n"), ey = fieldRows.findIndex(l => l.includes(title) && !l.includes("[edit]")), ex = fieldRows[ey]!.indexOf("shed");
    press({ kind: "mouse", action: "down", button: 0, x: ex, y: ey });
    press({ kind: "mouse", action: "drag", button: 0, x: ex + 4, y: ey });
    press({ kind: "mouse", action: "up", button: 0, x: ex + 4, y: ey });
    press({ kind: "backspace" });
    press({ kind: "paste", text: "hut" });
    press({ kind: "enter" });
    await untilAsync(async () => (await board.get(before.id))!.text.includes(JSON.stringify('The "hut" \\ path')), "dragged title phrase replaced");
    await app.dispatch.act({ action: "sources.set", tile, args: { param: "title" } }, { kind: "user" });
    press({ kind: "paste", text: "kept across fields" });
    await app.dispatch.act({ action: "sources.set", tile, args: { param: "group" } }, { kind: "user" });
    await app.dispatch.act({ action: "sources.field", tile, args: { op: "cancel" } }, { kind: "user" });
    await app.dispatch.act({ action: "sources.set", tile, args: { param: "title" } }, { kind: "user" });
    expect(screen()).toContain("kept across fields");
    press({ kind: "paste", text: "kept across quit" });
    expect(app.confirmQuit()).toBe(false);
    expect(app.confirmQuit()).toBe(true);
    await app.dispatch.act({ action: "sources.field", tile, args: { op: "cancel" } }, { kind: "user" });
    await app.dispatch.act({ action: "sources.set", tile, args: { param: "title" } }, { kind: "user" });
    expect(screen()).toContain("kept across quit");
    await app.dispatch.act({ action: "sources.field", tile, args: { op: "save" } }, { kind: "user" });
    expect((await board.get(before.id))!.text).toContain('title: "kept across fieldskept across quit"');
    await board.update(before.id, before.text, (await board.get(before.id))!.revision!);
    await app.dispatch.act({ action: "sources.close", tile }, { kind: "user" });
    for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
    (app as any).lastInput = 0;
  }, 20_000);

  test("PIE-1100: Result rows select, Enter opens, alt+Enter reuses the result, and g reveals the figure", async () => {
    await app.dispatch.act({ action: "section", args: { name: "live" } }, { kind: "user" });
    screen();
    press({ kind: "enter" });
    const desk = S().stages.get(S().sel).top;
    const tile = desk.layoutGet().tiles[0].name;
    const originalTiles = desk.layoutGet().tiles.map((t: any) => t.name);
    await app.dispatch.act({ action: "open", tile, args: { id: seeded.notes.plotJobs.id } }, { kind: "user" });
    await app.dispatch.act({ action: "sources.at", tile, args: { line: 5 } }, { kind: "user" });
    await until(() => screen().includes("Query"), "figure sources");
    const pane = desk.panes.get(desk.idNamed(tile));
    const state = () => pane.surface.describe().sources as any;
    for (let i = 0; i < 25 && !state().selectedResult; i++) { ch("j"); screen(); }
    expect(state().selectedResult).toBeTruthy();
    const id = state().selectedResult;
    press({ kind: "up" });
    screen();
    const rows = screen().split("\n"), y = rows.findIndex(l => l.includes(id.slice(0, 8))), x = rows[y]!.indexOf(id.slice(0, 8)) + 2;
    press({ kind: "mouse", action: "down", button: 0, x, y });
    press({ kind: "mouse", action: "up", button: 0, x, y });
    expect(state().selectedResult).toBe(id);
    const before = desk.layoutGet().tiles.length;
    press({ kind: "enter" });
    await until(() => desk.layoutGet().tiles.some((t: any) => t.showing?.id === id), "result opened");
    expect(desk.layoutGet().tiles.length).toBeGreaterThan(before);
    await app.dispatch.act({ action: "tile.focus", tile }, { kind: "user" });
    await app.dispatch.act({ action: "sources.focus", tile, args: { on: true } }, { kind: "user" });
    const opened = desk.layoutGet().tiles.length;
    press({ kind: "alt-enter" });
    await until(() => desk.layoutGet().tiles.some((t: any) => t.showing?.id === id && !t.collapsed), "the existing result tile is revealed");
    expect(desk.layoutGet().tiles.length).toBe(opened);
    expect(desk.layoutGet().tiles.filter((t: any) => t.showing?.id === id)).toHaveLength(1);
    expect(pane.msg.id).toBe(seeded.notes.plotJobs.id);
    await app.dispatch.act({ action: "open", tile, args: { id: seeded.notes.plotJobs.id } }, { kind: "user" });
    await app.dispatch.act({ action: "sources.at", tile, args: { line: 5 } }, { kind: "user" });
    ch("g");
    await until(() => !pane.surface.holdsKeys, "jump returns keys to reader");
    expect(pane.surface.describe().focus).toBeTruthy();
    await app.dispatch.act({ action: "sources.close", tile }, { kind: "user" });
    for (const added of desk.layoutGet().tiles.filter((t: any) => !originalTiles.map((name: string) => desk.nameOfPane(desk.pane(name))).includes(t.name))) await app.dispatch.act({ action: "tile.close", tile: added.name }, { kind: "user" });
    for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
    (app as any).lastInput = 0;
  }, 20_000);

  test("activity days open their notes below the reader through act (PIE-972)", async () => {
    (app as any).lastInput = 0;
    await app.act({ action: "section", args: { name: "figures" }, as: "test-agent" });
    await until(() => screen().includes("CHORES WRITTEN"), "activity figures");
    const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const now = new Date(), today = localDate(now);
    const tomorrow = localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
    const elements = async () => ((await app.act({ action: "elements", tile: "reader", as: "test-agent" })) as any).elements;
    for (const [query, title] of [[`created >= ${today} created < ${tomorrow}`, ""], [`updated >= ${today} updated < ${tomorrow}`, ""], ["date = 2026-03-04", "Raised beds for the squash"], ["date = 2026-03-05", ""]] as const) {
      await untilAsync(async () => (await elements()).some((e: any) => e.label === query), `activity cell ${query}`);
      const e = (await elements()).find((e: any) => e.label === query);
      expect(e, `selectable activity cell: ${query}`).toBeDefined();
      const result = await app.act({ action: "element.open", tile: "reader", args: { n: e.n }, as: "test-agent" }) as any;
      expect(result.query).toBe(query);
      if (title) expect(result.notes.map((n: any) => n.title)).toEqual([title]);
      else if (query.startsWith("date")) expect(result.notes).toEqual([]);
      else {
        expect(result.notes.length).toBeGreaterThan(0);
        const note = (await board.get(result.notes[0].id))!;
        expect(localDate(new Date(query.startsWith("created") ? note.createdAt : note.updatedAt))).toBe(today);
      }
    }
    const desk = S().stage(SECTIONS.findIndex(s => s.key === "figures")).top;
    const tiles = desk.layoutGet().tiles;
    expect(tiles.find((t: any) => t.kind === "query")).toMatchObject({ home: "reader", query: `created >= ${today} created < ${tomorrow}` });
    expect(desk.focus).toBe(desk.idNamed("reader"));
    const drawn = (await drawNote(board, seeded.notes.markdownFigures.id, 100))!.map(plain).join("\n");
    expect(drawn).toContain("3 in 3 weeks");
    const reader = tiles.find((t: any) => t.name === "reader"), lane = tiles.find((t: any) => t.kind === "query");
    expect(lane.rect.row).toBeGreaterThanOrEqual(reader.rect.row + reader.rect.rows);
    press({ kind: "enter" });
    for (let i = 0; i < (await elements()).length && !(await elements()).some((e: any) => e.current && e.label === "date = 2026-03-04"); i++) ch("]");
    expect((await elements()).find((e: any) => e.current)?.label).toBe("date = 2026-03-04");
    press({ kind: "enter" });
    await until(() => {
      screen();
      const list = desk.layoutGet().tiles.find((t: any) => t.kind === "query");
      return list?.query === "date = 2026-03-04" && list.cards?.some((c: any) => c.title === "Raised beds for the squash");
    }, "the selected day's notes opened with Enter");
    await desk.dispatch.act({ action: "tile.focus", tile: "reader", args: {} }, { kind: "user" });
    for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
  }, 20_000);

  test("steps (PIE-811): the person approves a step by keys; an agent reads the answer and rejects another (the mouse path is tasks.test's)", async () => {
    const id = seeded.notes.buildLog.id;
    (app as any).lastInput = 0;
    expect(await app.act({ action: "section", args: { name: "steps" }, as: "test-agent" })).toMatchObject({ key: "steps" });
    await until(() => screen().includes("felt from the merchant"), "the build log", 8000);
    const statuses = async () => ((await app.act({ action: "tasks", tile: "build log", as: "test-agent" })) as any).steps.map((t: any) => t.status).join(" ");
    await untilAsync(async () => (await statuses()) === "todo todo approved rejected done waiting", "the steps read");
    // Keys: into the reader, [ ] to the felt, ⏎ opens its choices, + approves it.
    press({ kind: "enter" });
    for (let i = 0; i < 20 && !screen().includes("step [ ] felt from the merchant"); i++) ch("]");
    expect(screen()).toContain("step [ ] felt from the merchant");
    press({ kind: "enter" });
    await until(() => screen().includes("Approve"), "the choices");
    ch("+");
    await untilAsync(async () => (await board.get(id))!.text.includes("- [✓] felt from the merchant, not the DIY shop ^t-b1d001"), "the approval");
    // An agent reads the answer and rejects the gutter, recorded as its own.
    await untilAsync(async () => (await statuses()).startsWith("approved todo"), "the agent to see the approval");
    expect(await app.act({ action: "task.status", tile: "build log", args: { n: "2", to: "rejected" }, as: "test-agent" })).toMatchObject({ status: "rejected" });
    await untilAsync(async () => (await board.get(id))!.text.includes("- [✗] patch the gutter until spring"), "the agent's rejection");
    // Back to the index, and the note put back as it was seeded.
    for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
    expect(S().focus).toBe("index");
    const text = (await board.get(id))!;
    await board.update(id, text.text.replace("- [✓] felt", "- [ ] felt").replace("- [✗] patch", "- [ ] patch"), text.revision!);
  }, 30_000);


  test("figure steps (PIE-864): a ::graph-check row's code span copies by a click and its link is an element, as on the plain line; its box takes x by keys and an agent's mark; a live row's mark writes its note's status; ctrl+z undoes", async () => {
    const id = seeded.notes.testPlan.id, before = (await board.get(id))!.text;
    const jobs = (await board.children(id)).filter(j => j.text.includes("[type::door-job]"));
    const plane = jobs.find(j => j.text.startsWith("Plane"))!;
    (app as any).lastInput = 0;
    expect(await app.act({ action: "section", args: { name: "figure-steps" }, as: "test-agent" })).toMatchObject({ key: "figure-steps" });
    await until(() => screen().includes("lift the latch twice") && screen().includes("Plane the door"), "the test plan, its live jobs", 8000);
    // The row reads as the line above it does: the backticks aren't drawn, emphasis is, and its link is the note's title.
    expect(screen()).toContain("open http://localhost:4175/gate?code=7");
    expect(screen()).not.toContain("`http://localhost:4175");
    const tasks = async () => ((await app.act({ action: "tasks", tile: "test plan", as: "test-agent" })) as any).steps.map((t: any) => `${t.status} ${t.text}`);
    await untilAsync(async () => (await tasks()).length === 6, "the steps read: the plain line, three rows, two live jobs");
    expect((await tasks()).slice(0, 4)).toEqual([
      "todo the same step on a plain line: open `http://localhost:4175/gate?code=7`",
      "todo open `http://localhost:4175/gate?code=7` — as **Ana**, from [[Shed roof build log]]",
      "todo lift the latch twice", "waiting the new hinge pins",
    ]);
    // The live rows, in the outline's order: each job's box is its status.
    expect((await tasks()).slice(4).sort()).toEqual(["done Oil the hinges", "todo Plane the door's bottom edge"]);
    const planeN = String((await tasks()).indexOf("todo Plane the door's bottom edge") + 1);
    const els = ((await app.act({ action: "elements", tile: "test plan", as: "test-agent" })) as any).elements as { n: number; kind: string; label: string }[];
    // Its code span copies as the line's does, and its [[link]] is an element as the line's is.
    expect(els.filter(e => e.label === "code · http://localhost:4175/gate?code=7")).toHaveLength(3);
    expect(els.filter(e => e.kind === "link" && e.label.includes("Shed roof build log"))).toHaveLength(2);
    const sent = written.length;
    const rows = screen().split("\n"), y = rows.findIndex(l => l.includes("open http://localhost:4175/gate?code=7") && l.includes("┊")), x = rows[y]!.indexOf("http://");
    press({ kind: "mouse", action: "down", button: 0, x: x + 3, y }); press({ kind: "mouse", action: "up", button: 0, x: x + 3, y });
    await until(() => written.slice(sent).some(w => w.includes("\x1b]52;")), "the click copied");
    expect(written.slice(sent).filter(w => w.includes("\x1b]52;")).at(-1)).toBe(osc52("http://localhost:4175/gate?code=7"));
    // Keys: into the reader, [ ] to the latch row's box, x through its choices marks it done; the line keeps its words.
    press({ kind: "enter" });
    for (let i = 0; i < 30 && !screen().includes("step [ ] lift the latch twice"); i++) ch("]");
    expect(screen()).toContain("step [ ] lift the latch twice");
    press({ kind: "enter" });
    await until(() => screen().includes("Mark done"), "the choices");
    ch("x");
    await untilAsync(async () => (await board.get(id))!.text.includes("- [x] lift the latch twice\n"), "the latch row ticked");
    // An agent marks the live job done: the job's own status is written, as the agent.
    expect(await app.act({ action: "task.status", tile: "test plan", args: { n: planeN, to: "done" }, as: "test-agent" })).toMatchObject({ status: "done", property: { key: "status", value: "done" } });
    await untilAsync(async () => (await board.get(plane.id))!.text.includes("[status::done]"), "the job's status");
    await untilAsync(async () => (await tasks()).includes("done Plane the door's bottom edge"), "the figure redrawn from the outline");
    // ctrl+z undoes the person's own mark (the agent's stays theirs).
    press({ kind: "char", ch: "z", ctrl: true });
    await untilAsync(async () => (await board.get(id))!.text.includes("- [ ] lift the latch twice\n"), "the undo");
    for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
    // Put back for the sections after this one.
    const job = (await board.get(plane.id))!;
    await board.update(plane.id, job.text.replace("[status::done]", "[status::todo]"), job.revision!);
    const now = (await board.get(id))!;
    if (now.text !== before) await board.update(id, before, now.revision!);
  }, 40_000);


  test("figure cells (PIE-1334): a [[page]], ((id|label)) and ((outline:id|label)) in a table, compare, decision or timeline cell draws as its label and follows, by keys, click and act, as in prose", async () => {
    (app as any).lastInput = 0;
    expect(await app.act({ action: "section", args: { name: "figure-cells" }, as: "test-agent" })).toMatchObject({ key: "figure-cells" });
    await until(() => screen().includes("ASKS WITH NO REPLY") && screen().includes("WHERE THE SEEDLINGS GO"), "the figure cells note", 8000);
    // The reader's lines (the stage, right of the section list): every cell's link reads as its label, as the prose
    // line does; no markup is left.
    const drawn = sc.render(app).lines.map(plain).map(l => l.slice(S().stageRect.col)).filter(l => l.includes("┊") || l.includes("In prose")).join("\n");
    expect(drawn).toContain("the greenhouse shade cloth");
    expect(drawn).not.toMatch(/\[\[|\(\(/);
    expect(drawn).toContain("the greenhouse shade cloth");
    expect(drawn).toContain("door test plan the latch");
    expect(drawn).toContain("done, see latch.md");
    const els = async () => { screen(); return ((await app.act({ action: "elements", tile: "figure cells", as: "test-agent" })) as any).elements as { n: number; kind: string; label: string; current?: boolean }[]; };
    const links = (await els()).filter(e => e.kind === "link");
    // Each is an element wherever it's written: the prose line, the table, the compare, the decision, the timeline.
    // The greenhouse is only in cells (the table, the compare, the timeline), by its short id.
    expect(links.filter(e => e.label.includes("the greenhouse")).length).toBe(3);
    expect(links.filter(e => e.label.includes("door test plan")).length).toBe(3);
    expect(links.filter(e => e.label.includes("Shed roof build log")).length).toBe(5);
    expect(links.filter(e => e.label.includes("gate log")).length).toBe(2);
    // An agent follows the table's ((short id|label)) cell: the greenhouse opens, said as the agent's, the person's
    // reader left where it is.
    const greenhouse = links.filter(e => e.label.includes("the greenhouse"))[0]!;
    expect(await app.act({ action: "element.open", tile: "figure cells", args: { n: greenhouse.n }, as: "test-agent" })).toMatchObject({ kind: "link" });
    await until(() => screen().includes("an agent (test-agent) opened the greenhouse"), "the agent's open, said", 5000);
    expect(screen()).toContain("ASKS WITH NO REPLY");
    // At 44 columns (a drawer, a river column) the table reads as cards, and its cells' links still read as labels.
    const narrow = (await drawNote(board, seeded.notes.figureCells.id, 44))!.map(plain).join("\n");
    expect(narrow).toContain("┊ the greenhouse shade cloth");
    expect(narrow).toContain("┊ Now: done, see latch.md");
    expect(narrow).toContain("┊   Now    the greenhouse");
    expect(narrow).not.toMatch(/\[\[|\(\(/);
    // By keys: into the stage, [ ] to the table's greenhouse (a reference by its short id), ⏎ opens it; back.
    press({ kind: "enter" });
    await untilAsync(async () => {
      ch("]");
      return (await els()).some(e => e.current && e.kind === "link" && e.label === greenhouse.label);
    }, "the table's greenhouse link selected");
    press({ kind: "enter" });
    await until(() => screen().includes("once they have two leaves"), "the greenhouse open by ⏎", 5000);
    press({ kind: "backspace" });
    await until(() => screen().includes("ASKS WITH NO REPLY"), "back on the figures");
    // Then the table's door test plan link, ⏎ opens the test plan.
    const plan = (await els()).filter(e => e.kind === "link" && e.label.includes("door test plan"))[1]!;
    for (let i = 0; i < 60 && !(await els()).find(e => e.current && e.n === plan.n); i++) ch("]");
    expect((await els()).find(e => e.current)?.n).toBe(plan.n);
    press({ kind: "enter" });
    await until(() => screen().includes("lift the latch twice"), "the test plan open", 5000);
    press({ kind: "backspace" });
    await until(() => screen().includes("ASKS WITH NO REPLY"), "back on the figures");
    // By mouse: a click on the compare's [[Shed roof build log]] cell selects it, a second opens it.
    const rows = () => sc.render(app).lines.map(plain);
    const y = rows().findIndex(l => l.includes("shelter") && l.includes("Shed roof build log")), x = rows()[y]!.indexOf("Shed roof build log");
    expect(y).toBeGreaterThan(0);
    for (let k = 0; k < 2; k++) { press({ kind: "mouse", action: "down", button: 0, x: x + 2, y }); press({ kind: "mouse", action: "up", button: 0, x: x + 2, y }); }
    await until(() => screen().includes("felt from the merchant"), "the build log open", 5000);
    press({ kind: "backspace" });
    for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
  }, 40_000);

  test("tabs: a live figure's tabs and density, switched through act, by keys and by click; the note never written", async () => {
    const id = seeded.notes.plotJobs.id, before = (await board.get(id))!.text;
    (app as any).lastInput = 0;
    expect(await app.act({ action: "section", args: { name: "tabs" }, as: "test-agent" })).toMatchObject({ key: "tabs" });
    await until(() => screen().includes("doing 2 · review 1 · validate 0 · done 1 · queued 2"), "the tab bar", 8000);
    const left = (l: string) => l.slice(S().stageRect.col, S().stageRect.col + Math.floor(S().stageRect.cols / 2));
    const half = () => sc.render(app).lines.map(plain).map(left).join("\n");
    // The first tab listed in order: doing, its rows; the others' rows aren't drawn.
    expect(half()).toContain("PLOT-2 — Sow the broad beans");
    expect(half()).not.toContain("PLOT-4");
    // An agent reads the figures, then switches the left reader's tab (a reader the person isn't typing in).
    const figs = await app.act({ action: "figures", tile: "1", as: "test-agent" }) as any;
    expect(figs.figures).toEqual([expect.objectContaining({ n: 1, kind: "tabs", title: "Plot jobs", density: "cozy", tab: "doing" })]);
    expect(figs.figures[0].tabs.map((t: any) => `${t.value} ${t.count}`)).toEqual(["doing 2", "review 1", "validate 0", "done 1", "queued 2"]);
    expect(await app.act({ action: "figure.tab", tile: "1", args: { n: "queued" }, as: "test-agent" })).toMatchObject({ tab: "queued", count: 2 });
    await until(() => half().includes("PLOT-4 — Order the seed potatoes"), "the queued tab");
    expect(half()).not.toContain("PLOT-2");
    // Only that reader: the other one on the same note still shows doing.
    expect(((await app.act({ action: "figures", tile: "2", as: "test-agent" })) as any).figures[0].tab).toBe("doing");
    expect(await app.act({ action: "figure.tab", tile: "1", args: { n: "2" }, as: "test-agent" })).toMatchObject({ tab: "review" });
    await expect(app.act({ action: "figure.tab", tile: "1", args: { n: "nope" }, as: "test-agent" })).rejects.toThrow(/no tab nope; its tabs: 1 doing, 2 review/);
    // element.open on a tab, as an agent, is figure.tab (its rules, its provenance): the right reader's 5th tab.
    const els = await app.act({ action: "elements", tile: "2", as: "test-agent" }) as any;
    const queued = els.elements.find((e: any) => e.kind === "figure" && e.label.startsWith("queued"));
    expect(await app.act({ action: "element.open", tile: "2", args: { n: queued.n }, as: "test-agent" })).toMatchObject({ tab: "queued" });
    expect(await app.act({ action: "figure.tab", tile: "2", args: { tab: "doing" }, as: "test-agent" })).toMatchObject({ tab: "doing" });
    // Density aliases choose one, two or three lines; continuations use the whole cell.
    await app.act({ action: "figure.density", tile: "1", args: { to: "compact" }, as: "test-agent" });
    await until(() => half().includes("PLOT-3 — Mend"), "the review tab");
    expect(half()).toMatch(/PLOT-3 — Mend the netting[^\n]*…/);
    expect(await app.act({ action: "figure.density", tile: "1", args: { to: "cozy" }, as: "test-agent" })).toMatchObject({ density: "cozy" });
    await until(() => half().includes("≡ cozy"), "cozy");
    const hang = () => { const rows = half().split("\n"), i = rows.findIndex(r => r.includes("PLOT-3 — Mend")); return { first: rows[i]!, next: rows[i + 1]!, third: rows[i + 2]! }; };
    let h = hang();
    const textAt = h.first.indexOf("PLOT-3");
    expect(h.next.slice(0, textAt).replace(/[│║┊ ]/g, "")).toBe("");          // the second line starts at the cell edge
    expect(h.next.slice(textAt, textAt + 1)).toMatch(/\S/);
    expect(h.next).toContain("…");
    expect(await app.act({ action: "figure.density", tile: "1", as: "test-agent" })).toMatchObject({ density: "comfortable" });
    await until(() => half().includes("≡ comfortable"), "comfortable");
    h = hang();
    expect(h.third.slice(textAt, textAt + 1)).toMatch(/\S/);
    // This title fits in the three allowed lines.
    {
      const rows = half().split("\n"), i = rows.findIndex(r => r.includes("PLOT-3 — Mend")), at = rows[i]!.indexOf("PLOT-3");
      const cellOf = (r: string) => { const rest = r.slice(at), end = rest.search(/[┊│]/); return end < 0 ? rest : rest.slice(0, end); };
      const cells: string[] = [];
      for (let j = i; j < rows.length && cellOf(rows[j]!).trim(); j++) cells.push(cellOf(rows[j]!).trim());
      expect(cells).toHaveLength(3);
      expect(cells.join(" ")).not.toContain("…");
    }
    await expect(app.act({ action: "figure.density", tile: "1", args: { to: "roomy" }, as: "test-agent" })).rejects.toThrow(/compact, cozy, comfortable/);
    // The person, by keys: into the stage (the left reader), [ ] onto a figure tab, → and tab step on.
    await app.act({ action: "figure.density", tile: "1", args: { to: "compact" }, as: "test-agent" });
    press({ kind: "enter" });
    expect(S().focus).toBe("stage");
    await untilAsync(async () => {
      ch("]"); screen();
      return ((await app.act({ action: "elements", tile: "1", as: "test-agent" })) as any).elements.some((e: any) => e.current && e.kind === "figure");
    }, "the figure tab selected");
    press({ kind: "right" });
    expect(((await app.act({ action: "figures", tile: "1", as: "test-agent" })) as any).figures[0].tab).toBe("validate");
    await until(() => half().includes("nothing in validate"), "the empty validate tab, listed in order");
    press({ kind: "tab" });
    expect(((await app.act({ action: "figures", tile: "1", as: "test-agent" })) as any).figures[0].tab).toBe("done");
    press({ kind: "backtab" }); press({ kind: "left" });
    expect(((await app.act({ action: "figures", tile: "1", as: "test-agent" })) as any).figures[0].tab).toBe("review");
    await app.dispatch.act({ action: "figure.density", tile: "1" }, USER);
    expect(((await app.act({ action: "figures", tile: "1", as: "test-agent" })) as any).figures[0].density).toBe("cozy");
    // By mouse: a click on the queued label in the left reader's bar.
    const rows = sc.render(app).lines.map(plain), y = rows.findIndex(l => left(l).includes("queued 2")), x = left(rows[y]!).indexOf("queued 2") + S().stageRect.col + 2;
    press({ kind: "mouse", action: "down", button: 0, x, y }); press({ kind: "mouse", action: "up", button: 0, x, y });
    await until(() => half().includes("PLOT-5 — Clear the bindweed"), "the queued tab, clicked");
    // The person types in the left reader (an edit): an agent's switch there is refused; the right reader's isn't.
    ch("e"); press({ kind: "enter" });   // e arms the edit, ⏎ opens it (edit.arm)
    await until(() => !!S().stages.get(S().sel).top.describe().panes[0].editing, "the edit open", 5000);
    await expect(app.act({ action: "figure.tab", tile: "1", args: { n: "doing" }, as: "test-agent" })).rejects.toThrow(/isn't typing in/);
    expect(await app.act({ action: "figure.tab", tile: "2", args: { by: 1 }, as: "test-agent" })).toMatchObject({ tab: "review" });
    press({ kind: "esc" });
    await until(() => !S().stages.get(S().sel).top.describe().panes[0].editing, "the edit closed", 5000);
    // Every switch was reading state: the note's text is as seeded.
    expect((await board.get(id))!.text).toBe(before);
    for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
  }, 30_000);


  test("figures (mdxcn): every Markdown kind drawn, live ones answered; a figure block's child bullets open their notes by act, keys and mouse", async () => {
    (app as any).lastInput = 0;
    expect(await app.act({ action: "section", args: { name: "figures" }, as: "test-agent" })).toEqual({ section: SECTIONS.findIndex(x => x.key === "figures") + 1, key: "figures" });
    // Each kind, by what its Markdown drew; the live decision and uptime answered from the seeded notes.
    const shown = [
      "● Raised beds", "× Straight into the clay", "○ Grow bags",                       // decision, from Markdown
      "THE PLOT'S DECISIONS (LIVE)", "Netting the whole plot",                          // decision, live
      "> Ada", "Bo", "goes to look",                                                   // chat
      "PHOTO DRIVE BACKUPS (LIVE)", "2026-02-16", "2026-03-11",                         // uptime, live (source: backups)
      "SEEDS SOWN", "March 2026", "[11]", "seed potatoes in",                            // activity, calendar
      "[1] close the tap", "[2] three turns of PTFE tape",                              // annotate
      "— Ada, the allotment newsletter",                                               // a quote's byline
      "BEAN ROWS (CHILD BULLETS)", "May  plant out", "live · child notes",                                    // the figure block's child bullets
    ];
    // The whole note as a reader draws it (`ep0ch show`'s drawing, the surface itself): every kind there.
    // On a connection of its own, as `ep0ch show` from a shell beside the door would be.
    const own = new SocketBoard(scratch.sock);
    await own.info();
    const drawn = (await drawNote(own, seeded.notes.markdownFigures.id, 100))!.map(plain).join("\n");
    for (const m of shown) expect(drawn).toContain(m);
    // Narrow, the timeline of child bullets wraps its note whole (no · cut) with the spine beside it.
    const narrow = (await drawNote(own, seeded.notes.markdownFigures.id, 40))!.map(plain);
    const tlAt = narrow.findIndex(l => l.includes("plant out"));
    expect(tlAt, narrow.join("\n")).toBeGreaterThan(-1);
    expect(narrow.slice(tlAt, tlAt + 3).join("\n")).toMatch(/plant out[\s\S]*│\s+when the nights are warm/);
    const keys = (await drawNote(own, seeded.notes.keys.id, 100))!.map(plain).join("\n");
    own.close();
    for (const m of ["THE READER (FROM THE REGISTRY)", "[e]", "edit", "[g] then [d]", "[ctrl][k]"]) expect(keys).toContain(m);
    // drawNote listened for the door's answers: it never took the door's live connection.
    expect(liveBoard()).toBe((app as any).board);
    // The left reader scrolls: read every element's label instead of the screen for what's below it.
    const els = async () => { screen(); return ((await app.act({ action: "elements", tile: "reader", as: "test-agent" })) as any).elements as { n: number; kind: string; label: string; current?: boolean }[]; };
    for (let end = Date.now() + 8000; !(await els()).some(e => e.kind === "row" && e.label.includes("plant out")); await Bun.sleep(50))
      if (Date.now() > end) throw new Error("timed out waiting for the figure block's child rows as elements");
    const rows = (await els()).filter(e => e.kind === "row");
    // The live decision's rows and the child bullets are rows; the Markdown ones (no note behind them) aren't.
    expect(rows.map(r => r.label)).toEqual(expect.arrayContaining(["Raised beds for the squash", "sow under glass", "plant out", "first picking"]));
    expect(rows.some(r => r.label === "Raised beds")).toBe(false);
    const may = rows.find(r => r.label === "plant out")!;
    // An agent opens a child bullet's note in another reader (never the person's).
    const opened = await app.act({ action: "element.open", tile: "reader", args: { n: may.n, fresh: true }, as: "test-agent" }) as any;
    expect(JSON.stringify(opened)).toContain("plant out");
    await app.act({ action: "back", tile: "reader", as: "test-agent" });
    await untilAsync(async () => (await els()).some(e => e.label === "sow under glass"), "back on the figure rows");
    // The person, by keys: into the stage, [ ] to the row, ⏎ opens its note in the reader.
    press({ kind: "enter" });
    expect(S().focus).toBe("stage");
    for (let i = 0; i < (await els()).length && !(await els()).find(e => e.current && e.label === "sow under glass"); i++) ch("]");
    expect((await els()).find(e => e.current)?.label).toBe("sow under glass");
    press({ kind: "enter" });
    await until(() => screen().includes("Apr: sow under glass") && !screen().includes("SQUASH BEDS"), "the child bullet's note open in the reader", 5000);
    // Back (backspace), where the reader was, then by mouse: a click on another child row selects it (its preview
    // follows, the note stays), and a second click on it opens its note, as in every list (Evan, Oct 21).
    press({ kind: "backspace" });
    // Back where it was, the figure block's row on screen (the reader keeps its place).
    const rowAt = () => sc.render(app).lines.map(plain).findIndex(l => /┊ ●  Apr  sow under glass/.test(l));
    await until(() => rowAt() >= 0, "back on the figures note, the child row on screen", 5000);
    const y = rowAt(), x = sc.render(app).lines.map(plain)[y]!.indexOf("sow under glass") + 2;
    press({ kind: "mouse", action: "down", button: 0, x, y }); press({ kind: "mouse", action: "up", button: 0, x, y });
    await untilAsync(async () => (await els()).find(e => e.current)?.label === "sow under glass", "a click selects the child row");
    expect(screen()).toContain("BEAN ROWS (CHILD BULLETS)");
    press({ kind: "mouse", action: "down", button: 0, x, y }); press({ kind: "mouse", action: "up", button: 0, x, y });
    await until(() => !screen().includes("BEAN ROWS (CHILD BULLETS)"), "a second click opens the child bullet's note", 5000);
    for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
  }, 40_000);
  test("PIE-1113: selecting a clipped table row reveals its whole title and drops the id first", async () => {
    await app.dispatch.act({ action: "section", args: { name: "tabs" } }, { kind: "user" });
    const title = "The greenhouse watering instructions include the seed order and all the planting dates for the coming spring and summer";
    const job = await board.createBlock(null, `${title} [overflow-demo::yes]`);
    const note = await board.createBlock(null, "Whole table values\n\n::graph-table\n---\nquery: overflow-demo=yes\ncolumns: [id, title]\nlines: 1\n---\n::");
    await app.dispatch.act({ action: "open", tile: "reader", args: { id: note.id } }, { kind: "user" });
    await until(() => screen().includes("greenhouse watering"), "the clipped table row");
    const painted = () => h.painted.map(visible).join("\n");
    expect(screen()).not.toContain(job.id);
    expect(painted()).not.toContain(title);
    press({ kind: "enter" }); ch("]"); press({ kind: "down" });
    // It scrolls in place in the row's own cells (PIE-1140) until its ending is in view.
    await until(() => painted().includes("for the coming spring and summer"), "the selected row's title scrolled to its end", 15_000);
    for (let i = 0; i < 3 && S().focus === "stage"; i++) press({ kind: "esc" });
  }, 30_000);

});
