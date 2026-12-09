// PIE-1257: a link pressed in a program running in a terminal tile (Claude Code's reference press, the `door_open`
// tool) opens where that tile's open wire points. The program's half is real: the tile's program writes the EP0CH_TILE
// and EP0CH_TILE_ID the door gave it, the mod's own `doorTileOf` picks the tile it names, and the outliner's
// `door-open` (what the mod runs) asks the door's control socket. Only Claude Code's onPress can't be synthesized from
// the door's side (it forwards SGR bytes; the program turns a press into that call), so the test makes the call.
// Scratch host, fictional notes, a `cat` behind a three-line script.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "../src/app";
import { controlClient, startControl } from "../src/control";
import { Desk } from "../src/desk/desk";
import { PtyPane } from "../src/desk/pty";
import { Mirror } from "../src/mirror";
import { SocketBoard } from "../src/socket";
import { outliner, Scratch, until } from "./scratch";
import { tileMark, tmuxPassthrough } from "@ep0ch/outline-core/program-status";

const OUTLINER_CLI = join(import.meta.dir, "../../outliner/src/cli.ts");
const mod = (file: string) => import(join(import.meta.dir, "../../claude-mod/hooks", file));
const USER = { kind: "user" } as const;
const AS = "pty-link-1257";

describe.skipIf(!outliner)("a link pressed in a terminal tile opens where the tile's open wire points (PIE-1257)", () => {
  const scratch = new Scratch();
  let board: SocketBoard;
  let state = "";
  const saved: Record<string, string | undefined> = {};
  beforeAll(async () => { board = new SocketBoard(await scratch.start()); await board.info(); }, 30_000);
  afterAll(async () => { board?.close(); await scratch.dispose(); });
  beforeEach(() => {
    for (const k of ["EP0CH_STATE", "EP0CH_DAILY_AGENT", "EP0CH_DAILY_CWD", "ENVOUT", "FAKE_SSH_HOME", "FAKE_SSH_OUTLINES", "FAKE_SSH_BIN"]) saved[k] = process.env[k];
    state = mkdtempSync(join(tmpdir(), "ep0ch-ptylink-"));
    process.env.EP0CH_STATE = state;
    delete process.env.EP0CH_DAILY_CWD;
  });
  afterEach(() => { for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v; rmSync(state, { recursive: true, force: true }); });

  /** A program that tells the test the tile variables the door gave it, then stays up. */
  function program(name: string): { cmd: string[]; seen: () => { EP0CH_TILE: string; EP0CH_TILE_ID: string } } {
    const dir = join(state, "bin"), out = join(state, `${name}.env`);
    mkdirSync(dir, { recursive: true });
    const path = join(dir, name);
    writeFileSync(path, `#!/bin/sh\nprintf '%s|%s' "$EP0CH_TILE" "$EP0CH_TILE_ID" > ${out}\nexec cat\n`);
    chmodSync(path, 0o755);
    return { cmd: [path], seen: () => { const [EP0CH_TILE = "", EP0CH_TILE_ID = ""] = readFileSync(out, "utf8").split("|"); return { EP0CH_TILE, EP0CH_TILE_ID }; } };
  }

  async function door(tile: { name: string; cmd: string[] } | null, layout = "desk") {
    const term: any = { info: { cols: 140, rows: 40, cellW: 9, cellH: 16, kitty: false }, write() {}, paint() {}, paintRow() {}, invalidate() {}, onKey() {}, onResize() {}, stop() {}, resume() {} };
    const app = new App(term, board, Date.now(), () => {});
    const desk = new Desk(undefined, { layout });
    app.push(desk);
    const control = await startControl({ app, mirror: new Mirror(140, 40), info: () => ({ cols: 140, rows: 40, cellW: 9, cellH: 16, kitty: false }) }, join(state, "door.sock"));
    if (tile) {
      await desk.dispatch.act({ action: "tile.open", args: { kind: "pty", cmd: tile.cmd.join(" "), name: tile.name }, ...(layout === "desk" ? { tile: "reader" } : {}) }, USER);
      (app as any).paint();
      await until(() => (desk.pane(tile.name) as PtyPane | undefined)?.running === true, `${tile.name} runs`);
    }
    return { app, desk, control, close() { control.close(); app.quit(); } };
  }

  /**
   * What the Claude mod does on a press, from the program's side: the tile its variables name, `door-open` with the
   * mod's own arguments (`doorOpenArgs`: the person's press is marked, PIE-1824). `pressed: false`: the model's own
   * open from that tile (the `door_open` tool), which is an agent's.
   */
  let pressedNow = true;
  async function press(control: string, id: string, vars: { EP0CH_TILE: string; EP0CH_TILE_ID: string }, pressed = pressedNow) {
    const { doorTileOf, doorOpenArgs } = await mod("where.ts");
    const from = doorTileOf(vars);
    const p = Bun.spawn(["bun", OUTLINER_CLI, ...doorOpenArgs({ target: id, control, actor: AS, from, pressed })], { stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", EP0CH_OUTLINES: scratch.env.EP0CH_OUTLINES ?? "" } });
    const [stdout, stderr, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    return { from, code, stdout, stderr, answer: code === 0 ? JSON.parse(stdout) as { tile?: string; name?: string; reader?: string } : null };
  }
  const shown = (d: Desk) => Object.fromEntries(d.layoutGet().tiles.filter((t: any) => t.showing).map((t: any) => [t.name, t.showing.id]));
  const names = (d: Desk) => d.layoutGet().tiles.map((t: any) => t.name);

  // Each shape twice: the person's press in the program (the mod's reference press, `--pressed`), and the model's own open
  // from that tile (the `door_open` tool), which is an agent's. Both land where the tile's opens land, and neither takes the keys.
  for (const pressed of [true, false]) describe(pressed ? "the person's press (--pressed)" : "the model's own open (door_open)", () => {
    beforeAll(() => { pressedNow = pressed; });
    afterAll(() => { pressedNow = true; });
    test("a terminal on the screen wired to a reader of the screen", async () => {
      const prog = program("kettle");
      const d = await door({ name: "kettle", cmd: prog.cmd });
      try {
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the program saw its variables");
        const note = await board.createBlock(null, "A letter from the potting shed");
        await d.desk.dispatch.act({ action: "tile.open", args: { kind: "detail", name: "det" }, tile: "reader" }, USER);
        await d.desk.dispatch.act({ action: "tile.link", tile: "kettle", args: { to: "det" } }, USER);
        const before = { names: names(d.desk), shown: shown(d.desk), focus: d.desk.layoutGet().focus };
        const r = await press(d.control.path, note.id, prog.seen());
        expect({ code: r.code, stderr: r.stderr }).toEqual({ code: 0, stderr: "" });
        expect(r.answer).toMatchObject({ name: "det" });
        expect(shown(d.desk)).toEqual({ ...before.shown, det: note.id });
        expect(names(d.desk)).toEqual(before.names);
        expect(d.desk.layoutGet().focus).toBe(before.focus);
      } finally { d.close(); }
    });

    test("a terminal in the drawer wired to a reader of the drawer", async () => {
      const prog = program("kettle");
      const d = await door({ name: "kettle", cmd: prog.cmd });
      try {
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the program saw its variables");
        const note = await board.createBlock(null, "A letter from the greenhouse");
        await d.desk.dispatch.act({ action: "tile.drawer", tile: "kettle" }, USER);
        const drawer = d.app.drawer.desk!;
        await drawer.dispatch.act({ action: "tile.open", args: { kind: "detail", name: "det" } }, USER);
        await drawer.dispatch.act({ action: "tile.link", tile: "kettle", args: { to: "det" } }, USER);
        await drawer.dispatch.act({ action: "tile.focus", tile: "kettle" }, USER);
        const before = { screen: shown(d.desk), drawer: names(drawer), screenNames: names(d.desk) };
        const r = await press(d.control.path, note.id, prog.seen());
        expect({ code: r.code, stderr: r.stderr }).toEqual({ code: 0, stderr: "" });
        expect(r.answer).toMatchObject({ name: "det" });
        expect(shown(drawer)).toEqual({ det: note.id });
        expect(shown(d.desk)).toEqual(before.screen);
        expect(names(drawer)).toEqual(before.drawer);
        expect(names(d.desk)).toEqual(before.screenNames);
      } finally { d.close(); }
    });

    test("the drawer's own terminal (its program's name is not its tile's) wired to a reader of the drawer", async () => {
      const prog = program("potting-agent");
      process.env.EP0CH_DAILY_AGENT = prog.cmd[0]!;
      const d = await door(null);
      try {
        await d.app.dispatch.act({ action: "host.toggle", args: { open: true } }, USER);
        (d.app as any).paint();
        await until(() => !!d.app.drawer.desk, "the drawer's desk");
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the drawer's program saw its variables");
        const note = await board.createBlock(null, "A letter from the compost heap");
        const drawer = d.app.drawer.desk!;
        await drawer.dispatch.act({ action: "tile.open", args: { kind: "detail", name: "det" } }, USER);
        await drawer.dispatch.act({ action: "tile.link", tile: "drawer.agent", args: { to: "det" } }, USER);
        await drawer.dispatch.act({ action: "tile.focus", tile: "drawer.agent" }, USER);
        const before = { screen: shown(d.desk), drawer: names(drawer), screenNames: names(d.desk) };
        const r = await press(d.control.path, note.id, prog.seen());
        expect({ code: r.code, stderr: r.stderr, from: r.from }).toMatchObject({ code: 0, stderr: "" });
        expect(r.answer).toMatchObject({ name: "det" });
        expect(shown(drawer)).toEqual({ det: note.id });
        expect(shown(d.desk)).toEqual(before.screen);
        expect(names(d.desk)).toEqual(before.screenNames);
      } finally { d.close(); }
    });

    test("the drawer's own terminal with no wire: the note opens on the screen, where an open from it always did", async () => {
      const prog = program("potting-agent");
      process.env.EP0CH_DAILY_AGENT = prog.cmd[0]!;
      const d = await door(null);
      try {
        await d.app.dispatch.act({ action: "host.toggle", args: { open: true } }, USER);
        (d.app as any).paint();
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the drawer's program saw its variables");
        const note = await board.createBlock(null, "A letter from the water butt");
        const r = await press(d.control.path, note.id, prog.seen());
        expect({ code: r.code, stderr: r.stderr }).toEqual({ code: 0, stderr: "" });
        expect(Object.values(shown(d.desk))).toContain(note.id);
      } finally { d.close(); }
    });

    for (const where of ["on the screen", "in the drawer"] as const) {
      test(`a terminal grouped with a reader ${where}, wired to it inside the group`, async () => {
        const prog = program("kettle");
        const d = await door({ name: "kettle", cmd: prog.cmd });
        try {
          await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the program saw its variables");
          const note = await board.createBlock(null, "A letter from the cold frame");
          await d.desk.dispatch.act({ action: "tile.open", args: { kind: "detail", name: "det" }, tile: "reader" }, USER);
          await d.desk.dispatch.act({ action: "tile.group", args: { with: "det", name: "bundle" }, tile: "kettle" }, USER);
          const inner = (d.desk.pane("bundle") as any).inner as Desk;
          await inner.dispatch.act({ action: "tile.link", tile: "kettle", args: { to: "det" } }, USER);
          if (where === "in the drawer") await d.desk.dispatch.act({ action: "tile.drawer", tile: "bundle" }, USER);
          const before = { screen: shown(d.desk), inner: names(inner), screenNames: names(d.desk) };
          const r = await press(d.control.path, note.id, prog.seen());
          expect({ code: r.code, stderr: r.stderr }).toEqual({ code: 0, stderr: "" });
          expect(r.answer).toMatchObject({ name: "det" });
          expect(shown(inner)).toEqual({ det: note.id });
          expect(names(inner)).toEqual(before.inner);
          expect(names(d.desk)).toEqual(before.screenNames);
          if (where === "in the drawer") expect(shown(d.desk)).toEqual(before.screen);
        } finally { d.close(); }
      });
    }

    test("the drawer's own terminal with no wire opens in a reader of the drawer when there is one", async () => {
      const prog = program("potting-agent");
      process.env.EP0CH_DAILY_AGENT = prog.cmd[0]!;
      const d = await door(null);
      try {
        await d.app.dispatch.act({ action: "host.toggle", args: { open: true } }, USER);
        (d.app as any).paint();
        await until(() => !!d.app.drawer.desk, "the drawer's desk");
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the drawer's program saw its variables");
        const note = await board.createBlock(null, "A letter from the seed drill");
        const drawer = d.app.drawer.desk!;
        await drawer.dispatch.act({ action: "tile.open", args: { kind: "detail", name: "det" } }, USER);
        await drawer.dispatch.act({ action: "tile.focus", tile: "drawer.agent" }, USER);
        const screen = shown(d.desk);
        const r = await press(d.control.path, note.id, prog.seen());
        expect({ code: r.code, stderr: r.stderr }).toEqual({ code: 0, stderr: "" });
        expect(shown(drawer)).toEqual({ det: note.id });
        expect(shown(d.desk)).toEqual(screen);
      } finally { d.close(); }
    });

    test("the drawer's own terminal put on the screen keeps its wire, while its tab holds a tile of the old name", async () => {
      const prog = program("potting-agent");
      process.env.EP0CH_DAILY_AGENT = prog.cmd[0]!;
      const d = await door(null);
      try {
        await d.app.dispatch.act({ action: "host.toggle", args: { open: true } }, USER);
        (d.app as any).paint();
        await until(() => !!d.app.drawer.desk, "the drawer's desk");
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the drawer's program saw its variables");
        const note = await board.createBlock(null, "A letter from the cold store");
        const out = await d.app.drawer.desk!.dispatch.act({ action: "tile.drawer", args: { on: false, to: "reader", where: "right" }, tile: "drawer.agent" }, USER) as any;
        await d.desk.dispatch.act({ action: "tile.open", args: { kind: "detail", name: "det" }, tile: "reader" }, USER);
        await d.desk.dispatch.act({ action: "tile.link", tile: out.name, args: { to: "det" } }, USER);
        const before = { names: names(d.desk), shown: shown(d.desk) };
        const r = await press(d.control.path, note.id, prog.seen());
        expect({ code: r.code, stderr: r.stderr }).toEqual({ code: 0, stderr: "" });
        expect(r.answer).toMatchObject({ name: "det" });
        expect(shown(d.desk)).toEqual({ ...before.shown, det: note.id });
        expect(names(d.desk)).toEqual(before.names);
      } finally { d.close(); }
    });

    /**
     * A program on another machine, ssh'd into from the tile (the fake ssh with -tt: a pty of its own on the far side,
     * bytes relayed both ways, and none of the door's variables carried over). `script` runs there once `go` exists.
     */
    function farProgram(name: string, script: string): { cmd: string[]; go: () => void; out: string } {
      const dir = join(state, "bin"), out = join(state, `${name}.out`), go = join(state, `${name}.go`);
      for (const d of [dir, join(state, "far-home"), join(state, "far-outlines")]) mkdirSync(d, { recursive: true });
      writeFileSync(join(dir, "ssh"), `#!/bin/sh\nexec ${process.execPath} ${join(import.meta.dir, "../../outliner/test/fake-ssh.ts")} "$@"\n`);
      chmodSync(join(dir, "ssh"), 0o755);
      Object.assign(process.env, { FAKE_SSH_HOME: join(state, "far-home"), FAKE_SSH_OUTLINES: join(state, "far-outlines"), FAKE_SSH_BIN: dir });
      const far = `while [ ! -f ${go} ]; do sleep 0.05; done; printf '%s|%s|' "$EP0CH_TILE" "$EP0CH_TILE_ID" > ${out}; ${script}; exec cat`;
      const path = join(dir, name);
      writeFileSync(path, `#!/bin/sh\nexec ${join(dir, "ssh")} -tt -- far-box '${far.replaceAll("'", "'\\''")}'\n`);
      chmodSync(path, 0o755);
      return { cmd: [path], go: () => writeFileSync(go, ""), out };
    }

    test("a program ssh'd in from a terminal asks the terminal which tile it is, and its open follows the tile's wire into a group (PIE-1306)", async () => {
      const note = await board.createBlock(null, "A letter from the far allotment");
      const d = await door(null);
      try {
        const prog = farProgram("kettle", `bun ${OUTLINER_CLI} door-open ${note.id} --control ${d.control.path} --actor ${AS} >> ${join(state, "kettle.out")} 2>&1`);
        await d.desk.dispatch.act({ action: "tile.open", args: { kind: "pty", cmd: prog.cmd.join(" "), name: "kettle" }, tile: "reader" }, USER);
        (d.app as any).paint();
        await until(() => (d.desk.pane("kettle") as PtyPane | undefined)?.running === true, "kettle runs");
        await d.desk.dispatch.act({ action: "tile.open", args: { kind: "detail", name: "det" }, tile: "reader" }, USER);
        await d.desk.dispatch.act({ action: "tile.group", args: { with: "det", name: "bundle" }, tile: "kettle" }, USER);
        const inner = (d.desk.pane("bundle") as any).inner as Desk;
        await inner.dispatch.act({ action: "tile.link", tile: "kettle", args: { to: "det" } }, USER);
        const before = { inner: names(inner), screenNames: names(d.desk) };
        prog.go();
        await until(() => { try { return readFileSync(prog.out, "utf8").includes("}"); } catch { return false; } }, "door-open answered", 20_000);
        const [tile, tileId, said] = readFileSync(prog.out, "utf8").split("|");
        expect({ tile, tileId }).toEqual({ tile: "", tileId: "" });          // nothing came across the ssh: the terminal said
        expect(JSON.parse(said!)).toMatchObject({ name: "det" });
        expect(shown(inner)).toEqual({ det: note.id });
        expect(names(inner)).toEqual(before.inner);
        expect(names(d.desk)).toEqual(before.screenNames);
      } finally { d.close(); }
    }, 30_000);

    /** A far program running `script` (it writes a marker), in a tile grouped with a detail: the door, the program, the tile's id and pane. */
    async function marking(script: string) {
      const d = await door(null);
      const prog = farProgram("kettle", script);
      await d.desk.dispatch.act({ action: "tile.open", args: { kind: "pty", cmd: prog.cmd.join(" "), name: "kettle" }, tile: "reader" }, USER);
      (d.app as any).paint();
      await until(() => (d.desk.pane("kettle") as PtyPane | undefined)?.running === true, "kettle runs");
      const id = (d.desk.layoutGet().tiles.find((t: any) => t.name === "kettle") as any).tile;
      await d.desk.dispatch.act({ action: "tile.open", args: { kind: "detail", name: "det" }, tile: "reader" }, USER);
      await d.desk.dispatch.act({ action: "tile.group", args: { with: "det", name: "bundle" }, tile: "kettle" }, USER);
      const inner = (d.desk.pane("bundle") as any).inner as Desk;
      return { d, prog, id, pane: inner.pane("kettle") as PtyPane };
    }

    test("a program that can't read its terminal (Claude Code) writes a marker, and host.tileOf mark= names its tile in a group (PIE-1306)", async () => {
      const token = "k7f3a1c09e2b44d1";
      const { d, prog, id, pane } = await marking(`printf '%s' '${tileMark(token)}'`);
      try {
        expect(id).toMatch(/^t-[0-9a-f-]{36}$/);
        expect(await d.app.act({ action: "host.tileOf", args: { mark: token }, as: AS })).toEqual({ tile: null, name: null, by: null });
        prog.go();
        // Asked as the mod asks, right after writing: the door waits a moment for the marker to cross.
        expect(await d.app.act({ action: "host.tileOf", args: { mark: token }, as: AS })).toEqual({ tile: id, name: "kettle", by: "mark" });
        expect(pane.status.saw(token)).toBe(true);
      } finally { d.close(); }
    }, 30_000);

    test.skipIf(!Bun.which("tmux"))("a marker from inside tmux on the far machine crosses through tmux's passthrough (PIE-1306)", async () => {
      const token = "t9b2e4c71a0d55f8";
      const conf = join(state, "tmux.conf"), sock = join(state, "tmux");
      mkdirSync(sock, { recursive: true });
      writeFileSync(conf, "set -g allow-passthrough on\nset -g status off\n");
      // tmux passes a sequence on only to a client attached to it: the pane's program waits for new-session's client to
      // attach (a person's press comes long after that).
      const marked = join(state, "marked.sh");
      writeFileSync(marked, `#!/bin/sh\nsleep 0.5\nprintf '%s' '${tmuxPassthrough(tileMark(token))}'\nexec sleep 30\n`);
      chmodSync(marked, 0o755);
      const tmux = `tmux -S ${join(sock, "s")} -f ${conf}`;
      const { d, prog, id, pane } = await marking(`${tmux} new-session ${marked}`);
      try {
        prog.go();
        await until(() => pane.status.saw(token), "the marker came through tmux", 20_000);
        expect(await d.app.act({ action: "host.tileOf", args: { mark: token }, as: AS })).toEqual({ tile: id, name: "kettle", by: "mark" });
      } finally {
        d.close();
        Bun.spawnSync(["tmux", "-S", join(sock, "s"), "kill-server"]);   // this test's own server, on its own socket
      }
    }, 30_000);

    test("a terminal grouped in the drawer with no wire and no reader opens the note on the screen", async () => {
      const prog = program("kettle");
      const d = await door({ name: "kettle", cmd: prog.cmd });
      try {
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the program saw its variables");
        const note = await board.createBlock(null, "A letter from the glasshouse");
        await d.desk.dispatch.act({ action: "tile.group", args: { with: "tree", name: "bundle" }, tile: "kettle" }, USER);
        await d.desk.dispatch.act({ action: "tile.drawer", tile: "bundle" }, USER);
        const r = await press(d.control.path, note.id, prog.seen());
        expect({ code: r.code, stderr: r.stderr }).toEqual({ code: 0, stderr: "" });
        expect(Object.values(shown(d.desk))).toContain(note.id);
      } finally { d.close(); }
    });
  });

  // PIE-1824: every other tile closed, the person typing in the terminal a program (Claude Code) runs in. The press was
  // refused ("the person is typing in kettle; an agent doesn't resize it"): the only place a reader could go was beside
  // the tile they type in, and the size guard (PIE-1294) held the open back. An open is never refused for want of a reader.
  describe("the person types in the terminal, and no reader is on the screen (PIE-1824)", () => {
    /** The tiles of the screen but the terminal closed (`keep`: those left beside it), then the person goes into the terminal. */
    async function typingIn(d: Awaited<ReturnType<typeof door>>, keep: (kind: string) => boolean = () => false) {
      for (const t of d.desk.layoutGet().tiles as any[]) if (t.name !== "kettle" && !keep(t.kind)) await d.desk.dispatch.act({ action: "tile.close", tile: t.name }, USER);
      await d.desk.dispatch.act({ action: "tile.focus", tile: "kettle" }, USER);
      await d.desk.dispatch.act({ action: "tile.enter", tile: "kettle" }, USER);
      (d.app as any).paint();
      expect(d.app.person()).toMatchObject({ typingIn: "kettle", busy: true });
    }
    const sizeOf = (d: Desk, name: string) => { const r = (d.layoutGet().tiles as any[]).find(t => t.name === name)!.rect; return { cols: r.cols, rows: r.rows }; };

    test("the terminal is the only tile: the press makes a reader beside it, and the keys stay in the terminal", async () => {
      const prog = program("kettle");
      const d = await door({ name: "kettle", cmd: prog.cmd });
      try {
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the program saw its variables");
        const note = await board.createBlock(null, "A letter from the rhubarb patch");
        await typingIn(d);
        expect(names(d.desk)).toEqual(["kettle"]);
        const r = await press(d.control.path, note.id, prog.seen());
        expect({ code: r.code, stderr: r.stderr }).toEqual({ code: 0, stderr: "" });
        expect(r.answer).toMatchObject({ name: "detail", id: note.id });
        expect(names(d.desk)).toEqual(["kettle", "detail"]);
        expect(shown(d.desk)).toEqual({ detail: note.id });
        // A new reader is no theft of focus: their keys are still the program's.
        expect(d.desk.layoutGet().focus).toBe("kettle");
        expect(d.desk.rawKeys()).toBe(true);
        expect(d.app.person()).toMatchObject({ typingIn: "kettle" });
        // The next press lands in the reader that one made (the note it held kept as its spine), and the terminal keeps its size.
        const second = await board.createBlock(null, "A letter from the leek bed");
        (d.app as any).paint();
        const size = sizeOf(d.desk, "kettle");
        const again = await press(d.control.path, second.id, prog.seen());
        expect({ code: again.code, stderr: again.stderr }).toEqual({ code: 0, stderr: "" });
        expect(again.answer).toMatchObject({ name: "detail", id: second.id });
        expect(shown(d.desk).detail).toBe(second.id);
        (d.app as any).paint();
        expect(sizeOf(d.desk, "kettle")).toEqual(size);
        expect(d.desk.rawKeys()).toBe(true);
      } finally { d.close(); }
    });

    test("only lists are beside it: the press makes a reader, and the keys stay", async () => {
      const prog = program("kettle");
      const d = await door({ name: "kettle", cmd: prog.cmd });
      try {
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the program saw its variables");
        const note = await board.createBlock(null, "A letter from the bean poles");
        await typingIn(d, kind => kind !== "reader");
        const before = names(d.desk);
        const r = await press(d.control.path, note.id, prog.seen());
        expect({ code: r.code, stderr: r.stderr }).toEqual({ code: 0, stderr: "" });
        expect(names(d.desk)).toEqual([...before, "detail"]);
        expect(shown(d.desk).detail).toBe(note.id);
        expect(d.desk.layoutGet().focus).toBe("kettle");
        expect(d.desk.rawKeys()).toBe(true);
      } finally { d.close(); }
    });

    test("the terminal is alone in a group: the press makes a reader on the screen around it", async () => {
      const prog = program("kettle");
      const d = await door({ name: "kettle", cmd: prog.cmd });
      try {
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the program saw its variables");
        const note = await board.createBlock(null, "A letter from the marrow bed");
        for (const t of d.desk.layoutGet().tiles as any[]) if (t.name !== "kettle") await d.desk.dispatch.act({ action: "tile.close", tile: t.name }, USER);
        await d.desk.dispatch.act({ action: "tile.group", args: { name: "bundle" }, tile: "kettle" }, USER);
        const inner = (d.desk.pane("bundle") as any).inner as Desk;
        await d.desk.dispatch.act({ action: "tile.focus", tile: "bundle" }, USER);
        await inner.dispatch.act({ action: "tile.focus", tile: "kettle" }, USER);
        await inner.dispatch.act({ action: "tile.enter", tile: "kettle" }, USER);
        (d.app as any).paint();
        expect(d.app.person()).toMatchObject({ busy: true });
        const r = await press(d.control.path, note.id, prog.seen());
        expect({ code: r.code, stderr: r.stderr }).toEqual({ code: 0, stderr: "" });
        expect(names(d.desk)).toEqual(["bundle", "detail"]);
        expect(shown(d.desk)).toEqual({ detail: note.id });
        expect(names(inner)).toEqual(["kettle"]);
        expect(d.desk.layoutGet().focus).toBe("bundle");
        expect(inner.rawKeys()).toBe(true);
      } finally { d.close(); }
    });

    test("an agent's own open (`ep0ch open <id>`, naming no tile) makes the reader too, and never takes the keys", async () => {
      const prog = program("kettle");
      const d = await door({ name: "kettle", cmd: prog.cmd });
      try {
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the program saw its variables");
        const note = await board.createBlock(null, "A letter from the onion sets");
        await typingIn(d);
        const out = await d.app.act({ action: "open", args: { id: note.id }, as: AS }) as any;
        expect(out).toMatchObject({ name: "detail", id: note.id });
        expect(shown(d.desk)).toEqual({ detail: note.id });
        expect(d.desk.layoutGet().focus).toBe("kettle");
        expect(d.desk.rawKeys()).toBe(true);
      } finally { d.close(); }
    });

    test("a reader is on the screen: the press lands in it, and the terminal keeps its size", async () => {
      const prog = program("kettle");
      const d = await door({ name: "kettle", cmd: prog.cmd });
      try {
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the program saw its variables");
        const note = await board.createBlock(null, "A letter from the herb bed");
        await typingIn(d, () => true);
        (d.app as any).paint();
        const before = { names: names(d.desk), size: sizeOf(d.desk, "kettle") };
        const r = await press(d.control.path, note.id, prog.seen());
        expect({ code: r.code, stderr: r.stderr }).toEqual({ code: 0, stderr: "" });
        expect(r.answer).toMatchObject({ name: "reader" });
        expect(names(d.desk)).toEqual(before.names);
        (d.app as any).paint();
        expect(sizeOf(d.desk, "kettle")).toEqual(before.size);
        expect(d.desk.rawKeys()).toBe(true);
      } finally { d.close(); }
    });

    test("the terminal is a column of a river: the person's press opens the next column; the model's own open is still held off their column", async () => {
      const prog = program("kettle");
      const d = await door({ name: "kettle", cmd: prog.cmd }, "river");
      try {
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the program saw its variables");
        const note = await board.createBlock(null, "A letter from the pea sticks");
        await d.desk.dispatch.act({ action: "tile.focus", tile: "kettle" }, USER);
        await d.desk.dispatch.act({ action: "tile.enter", tile: "kettle" }, USER);
        (d.app as any).paint();
        const before = names(d.desk);
        // The model's own open from that tile (door_open): an agent doesn't squeeze the column they type in.
        const own = await press(d.control.path, note.id, prog.seen(), false);
        expect(own.code).toBe(1);
        expect(own.stderr).toContain("the person is typing in kettle; an agent doesn't resize it");
        expect(names(d.desk)).toEqual(before);
        // The door's own command says the same of a press (`ep0ch open … --pressed`: the mod's file rows): refused without, opened with.
        const { doorTileOf } = await mod("where.ts");
        const was = process.env.EP0CH_CONTROL;
        process.env.EP0CH_CONTROL = d.control.path;
        try {
          const argv = ["open", note.id, `from=${doorTileOf(prog.seen())}`, "--as", AS];
          const quiet = console.error; console.error = () => {};
          try { expect(await controlClient(argv)).toBe(1); } finally { console.error = quiet; }
          expect(names(d.desk)).toEqual(before);
          const said = console.log; console.log = () => {};
          try { expect(await controlClient(["act", "open", `id=${note.id}`, ...argv.slice(2), "--pressed"])).toBe(0); } finally { console.log = said; }   // `act … --pressed`, the same request
          expect(Object.values(shown(d.desk))).toContain(note.id);
        } finally { if (was === undefined) delete process.env.EP0CH_CONTROL; else process.env.EP0CH_CONTROL = was; }
        // Their own click is theirs: it opens, and they keep typing where they are.
        const other = await board.createBlock(null, "A letter from the bean trench");
        const r = await press(d.control.path, other.id, prog.seen());
        expect({ code: r.code, stderr: r.stderr }).toEqual({ code: 0, stderr: "" });
        expect(Object.values(shown(d.desk))).toContain(other.id);
        expect(d.desk.layoutGet().focus).toBe("kettle");
        expect(d.desk.rawKeys()).toBe(true);
      } finally { d.close(); }
    });

    // A tile id the door no longer has (a Claude in a tmux attached from a tile since closed): asked again naming none,
    // as the person's own open naming no tile. It was refused ("no tile t-…: no tile has the id …").
    // A bare name it lacks (EP0CH_TILE with no id) is answered in the person's words on a press ("no tile is called …"): asked again too.
    for (const [what, vars, gone] of [["id", { EP0CH_TILE: "", EP0CH_TILE_ID: "t-00000000-0000-4000-8000-000000000000" }, "t-00000000-0000-4000-8000-000000000000"], ["name", { EP0CH_TILE: "kettle-gone", EP0CH_TILE_ID: "" }, "kettle-gone"]] as const)
    for (const typing of [true, false]) test(`a press naming a tile ${what} the door no longer has lands where opens land: ${typing ? "the keys stay in the terminal they type in" : "with nobody typing, the reader takes the keys, as their own open's does"}`, async () => {
      const prog = program("kettle");
      const d = await door({ name: "kettle", cmd: prog.cmd });
      try {
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the program saw its variables");
        const note = await board.createBlock(null, "A letter from the asparagus bed");
        if (typing) await typingIn(d, () => true);
        else await d.desk.dispatch.act({ action: "tile.focus", tile: "tree" }, USER);
        (d.app as any).paint();
        const r = await press(d.control.path, note.id, vars);
        expect(r.code).toBe(0);
        expect(r.stderr).toContain(`door-open: no tile ${gone} in the door`);
        expect(r.answer).toMatchObject({ name: "reader", id: note.id, tileNotFound: gone });
        expect(shown(d.desk).reader).toBe(note.id);
        expect(d.desk.layoutGet().focus).toBe(typing ? "kettle" : "reader");
        expect(d.desk.rawKeys()).toBe(typing);
      } finally { d.close(); }
    });

    test("an agent's other steps still leave the tile they type in its size: a tile opened beside it is refused, naming it", async () => {
      const prog = program("kettle");
      const d = await door({ name: "kettle", cmd: prog.cmd });
      try {
        await until(() => { try { prog.seen(); return true; } catch { return false; } }, "the program saw its variables");
        await typingIn(d);
        await expect(d.app.act({ action: "tile.open", args: { kind: "reader", to: "kettle" }, as: AS })).rejects.toThrow(/the person is typing in kettle; an agent doesn't resize it/);
        // `pressed` is an open's alone (the click on a link): said of any other action it lifts nothing.
        await expect(d.app.act({ action: "tile.open", args: { kind: "reader", to: "kettle" }, as: AS }, { pressed: true })).rejects.toThrow(/the person is typing in kettle; an agent doesn't resize it/);
        await expect(d.app.act({ action: "tile.float", tile: "kettle", as: AS }, { pressed: true })).rejects.toThrow(/the person is typing in kettle/);
        expect(names(d.desk)).toEqual(["kettle"]);
        expect(d.desk.rawKeys()).toBe(true);
      } finally { d.close(); }
    });
  });
});
