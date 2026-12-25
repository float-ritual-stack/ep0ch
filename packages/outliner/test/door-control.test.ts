import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DoorSilent, DoorUnreachable, doorRequest, openInDoor } from "../src/door-control";

// By its whole path: these run from the repository's root too (an agent naming the file), not only from the package.
const CLI = join(import.meta.dir, "../src/cli.ts");

/**
 * A stand-in for ep0ch-door's control socket: answers each JSON line with
 * `answer(request)` and records the requests. No real door is involved.
 */
async function fakeDoor(answer: (request: any) => { ok: boolean; result?: unknown; error?: string }) {
  const dir = mkdtempSync(join(tmpdir(), "door-control-"));
  const path = join(dir, "door.sock");
  const requests: any[] = [];
  const server: Server = createServer(socket => {
    let buffer = "";
    socket.on("data", chunk => {
      buffer += chunk.toString();
      for (let i = buffer.indexOf("\n"); i >= 0; i = buffer.indexOf("\n")) {
        const request = JSON.parse(buffer.slice(0, i));
        buffer = buffer.slice(i + 1);
        requests.push(request);
        socket.write(JSON.stringify(answer(request)) + "\n");
      }
    });
  });
  await new Promise<void>(resolve => server.listen(path, resolve));
  return { path, dir, requests, close: () => new Promise<void>(resolve => server.close(() => { rmSync(dir, { recursive: true, force: true }); resolve(); })) };
}

let door: Awaited<ReturnType<typeof fakeDoor>> | undefined;
afterEach(async () => { await door?.close(); door = undefined; });

const BLOCK = "0c0ffee0-1111-4222-8333-444455556666";

describe("showing a block in ep0ch-door", () => {
  test("from the caller's own tile: the door picks the reader (that tile's link), and says which", async () => {
    door = await fakeDoor(() => ({ ok: true, result: { reader: "middle", id: BLOCK } }));
    expect(await openInDoor(door.path, BLOCK, { actor: "claude-code", from: "claude" })).toEqual({ reader: "middle", id: BLOCK });
    expect(door.requests).toEqual([{ cmd: "act", action: "open", args: { id: BLOCK, from: "claude" }, as: "claude-code" }]);
  });

  test("a door without that tile is asked again without it: where its own open puts notes", async () => {
    door = await fakeDoor(request => (request.args.from ? { ok: false, error: "no tile claude; tiles: #1 tree (t1), or focused" } : { ok: true, result: { reader: "side" } }));
    expect(await openInDoor(door.path, BLOCK, { actor: "claude-code", from: "claude" })).toEqual({ reader: "side", tileNotFound: "claude" });
    expect(door.requests.map(request => request.args.from ?? null)).toEqual(["claude", null]);
  });

  test("from alone (the Claude mod): the person on middle, a door without the tile lands it where its opens land, never naming middle", async () => {
    // The door refuses an agent that names the reader the person is on (ep0ch-door round 3); this caller never does.
    door = await fakeDoor(request => (request.args.from ? { ok: false, error: "no tile claude-gone; tiles: #1 tree, #2 middle, #3 side, focused, or a block id" } : { ok: true, result: { reader: "side", id: BLOCK } }));
    expect(await openInDoor(door.path, BLOCK, { actor: "claude-code", from: "claude-gone" })).toEqual({ reader: "side", id: BLOCK, tileNotFound: "claude-gone" });
    expect(door.requests.map(request => request.args.from ?? null)).toEqual(["claude-gone", null]);
  });

  test("any other refusal from the tile's link is the answer, never asked again", async () => {
    door = await fakeDoor(request => (request.args.from ? { ok: false, error: "reader middle is holding an edit or a comment on another note" } : { ok: true, result: {} }));
    await expect(openInDoor(door.path, BLOCK, { actor: "claude-code", from: "claude" })).rejects.toThrow("holding an edit");
    expect(door.requests).toHaveLength(1);
  });

  test("a door that takes the request but doesn't answer is DoorSilent, not DoorUnreachable: the note isn't shown twice", async () => {
    const dir = mkdtempSync(join(tmpdir(), "door-control-"));
    const path = join(dir, "door.sock");
    const held: Socket[] = [];
    const server = createServer(socket => { held.push(socket); });
    await new Promise<void>(resolve => server.listen(path, resolve));
    try {
      const error = await doorRequest(path, { cmd: "act" }, 100).catch(e => e);
      expect(error).toBeInstanceOf(DoorSilent);
      expect(error).not.toBeInstanceOf(DoorUnreachable);
    } finally {
      held.forEach(socket => socket.destroy());
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a link left pointing at a door that quit (ECONNREFUSED on a stale socket file) is DoorUnreachable", async () => {
    const dir = mkdtempSync(join(tmpdir(), "door-control-"));
    const path = join(dir, "door.sock");
    // A door killed outright: its socket file stays, nothing listens on it.
    const crashed = Bun.spawn([process.execPath, "-e", `require("node:net").createServer().listen(${JSON.stringify(path)}); setInterval(() => {}, 1e6)`]);
    for (let i = 0; i < 200 && !existsSync(path); i++) await Bun.sleep(10);
    crashed.kill("SIGKILL");
    await crashed.exited;
    expect(existsSync(path)).toBe(true);
    const link = join(dir, "agent-door-claude.sock");
    symlinkSync(path, link);
    try {
      await expect(openInDoor(link, BLOCK, { actor: "claude-code", from: "claude" })).rejects.toBeInstanceOf(DoorUnreachable);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a refusal is thrown with the door's reason", async () => {
    door = await fakeDoor(() => ({ ok: false, error: "the menu screen can't open blocks; open the board or desk first" }));
    await expect(openInDoor(door.path, BLOCK, { actor: "claude-code" })).rejects.toThrow("can't open blocks");
  });

  test("no door listening is DoorUnreachable, so the caller can show it elsewhere", async () => {
    const dir = mkdtempSync(join(tmpdir(), "door-control-"));
    try {
      await expect(openInDoor(join(dir, "gone.sock"), BLOCK, { actor: "claude-code", from: "claude" })).rejects.toBeInstanceOf(DoorUnreachable);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the CLI's door-open: the result on stdout, exit 3 when no door answers", async () => {
    door = await fakeDoor(() => ({ ok: true, result: { reader: "5", id: BLOCK } }));
    const run = (control: string) => Bun.spawn([process.execPath, CLI, "door-open", BLOCK, "--actor", "claude-code", "--from", "claude"], {
      env: { ...process.env, EP0CH_CONTROL: control },
      stdout: "pipe",
      stderr: "pipe",
    });
    const ok = run(door.path);
    expect(await new Response(ok.stdout).text()).toBe(`{"reader":"5","id":"${BLOCK}"}\n`);
    expect(await ok.exited).toBe(0);
    expect(door.requests[0]).toMatchObject({ as: "claude-code", args: { id: BLOCK, from: "claude" } });
    expect(door.requests[0]).not.toHaveProperty("pressed");
    // --pressed: the person's own press in the caller's tile travels on the request, for the door to run it on (PIE-1824).
    const pressed = Bun.spawn([process.execPath, CLI, "door-open", BLOCK, "--actor", "claude-code", "--from", "claude", "--pressed"], { env: { ...process.env, EP0CH_CONTROL: door.path }, stdout: "pipe", stderr: "pipe" });
    expect(await pressed.exited).toBe(0);
    expect(door.requests[1]).toMatchObject({ as: "claude-code", pressed: true, args: { id: BLOCK, from: "claude" } });

    const gone = run(join(door.dir, "gone.sock"));
    expect(await new Response(gone.stderr).text()).toContain("error: no door at");
    expect(await gone.exited).toBe(3);
  });

  test("the CLI's door-open names the tile the door could not find, and still opens the note", async () => {
    door = await fakeDoor(request => (request.args.from ? { ok: false, error: "no tile shell; tiles: #1 tree, or focused" } : { ok: true, result: { reader: "side", id: BLOCK } }));
    const run = Bun.spawn([process.execPath, CLI, "door-open", BLOCK, "--actor", "claude-code", "--from", "shell"], { env: { ...process.env, EP0CH_CONTROL: door.path }, stdout: "pipe", stderr: "pipe" });
    expect(JSON.parse(await new Response(run.stdout).text())).toEqual({ reader: "side", id: BLOCK, tileNotFound: "shell" });
    expect(await new Response(run.stderr).text()).toContain("no tile shell in the door; opened by the screen's open rule");
    expect(await run.exited).toBe(0);
  });

  test("a tile id the door no longer has is asked again naming none too (the door's \"no tile <id>: no tile has the id …\", PIE-1824)", async () => {
    const gone = "t-00000000-0000-4000-8000-000000000000";
    door = await fakeDoor(request => (request.args.from ? { ok: false, error: `no tile ${gone}: no tile has the id ${gone}; tile.list shows the ids` } : { ok: true, result: { reader: "side", id: BLOCK } }));
    expect(await openInDoor(door.path, BLOCK, { actor: "claude-code", from: gone, pressed: true })).toEqual({ reader: "side", id: BLOCK, tileNotFound: gone });
    expect(door.requests.map(r => [r.args.from, r.pressed])).toEqual([[gone, true], [undefined, true]]);
  });

  test("a pressed open naming a tile name the door lacks is asked again too: the door answers a press in the person's words (\"no tile is called <name> on the …\")", async () => {
    door = await fakeDoor(request => (request.args.from ? { ok: false, error: "no tile is called claude-gone on the desk; its tiles: tree, reader" } : { ok: true, result: { reader: "side", id: BLOCK } }));
    expect(await openInDoor(door.path, BLOCK, { actor: "claude-code", from: "claude-gone", pressed: true })).toEqual({ reader: "side", id: BLOCK, tileNotFound: "claude-gone" });
    expect(door.requests.map(r => [r.args.from, r.pressed])).toEqual([["claude-gone", true], [undefined, true]]);
    // Another tile's name in a refusal, or any other refusal, is the answer: never asked again.
    door.requests.length = 0;
    const other = await fakeDoor(() => ({ ok: false, error: "no tile is called claude-gone-too on the desk; its tiles: tree" }));
    try {
      await expect(openInDoor(other.path, BLOCK, { actor: "claude-code", from: "claude-gone", pressed: true })).rejects.toThrow("no tile is called claude-gone-too");
      expect(other.requests).toHaveLength(1);
    } finally { await other.close(); }
  });

  test("the CLI's door-open follows the tile's outline session when its own socket went stale; a --control naming another is taken as given (PIE-604)", async () => {
    // The fake door serves `door.sock` in its folder: the outline's session folder (EP0CH_PLACE).
    door = await fakeDoor(() => ({ ok: true, result: { reader: "5", id: BLOCK } }));
    const run = (env: Record<string, string>, args: string[] = []) => Bun.spawn([process.execPath, CLI, "door-open", BLOCK, "--actor", "claude-code", ...args], {
      env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe",
    });
    const stale = join(door.dir, "door-4242.sock");
    const followed = run({ EP0CH_CONTROL: stale, EP0CH_PLACE: door.dir }, ["--control", stale]);
    expect(await followed.exited).toBe(0);
    expect(door.requests).toHaveLength(1);
    const other = run({ EP0CH_CONTROL: stale, EP0CH_PLACE: door.dir }, ["--control", join(tmpdir(), "elsewhere-door.sock")]);
    expect(await other.exited).toBe(3);
    expect(door.requests).toHaveLength(1);
    // PIE-1363: its own socket outside the place, answering nothing, is refused: never followed to the place's door.
    const mine = join(tmpdir(), `agent-${process.pid}-control.sock`);
    const refused = run({ EP0CH_CONTROL: mine, EP0CH_PLACE: door.dir });
    expect(await new Response(refused.stderr).text()).toContain(`EP0CH_CONTROL (${mine}) answers nothing`);
    expect(await refused.exited).toBe(3);
    expect(door.requests).toHaveLength(1);
  });

  test("a symlink EP0CH_CONTROL pointing at another outline's door is refused with EP0CH_PLACE set: the tile's own outline's door answers (PIE-604)", async () => {
    // Ours serves door.sock in its session folder; the other outline's door serves elsewhere.
    door = await fakeDoor(() => ({ ok: true, result: { reader: "ours", id: BLOCK } }));
    const other = await fakeDoor(() => ({ ok: true, result: { reader: "theirs", id: BLOCK } }));
    try {
      const link = join(door.dir, "door-4242.sock");
      symlinkSync(other.path, link);
      const child = Bun.spawn([process.execPath, CLI, "door-open", BLOCK, "--actor", "claude-code"], {
        env: { ...process.env, EP0CH_CONTROL: link, EP0CH_PLACE: door.dir }, stdout: "pipe", stderr: "pipe",
      });
      expect(await new Response(child.stdout).text()).toContain('"reader":"ours"');
      expect(await child.exited).toBe(0);
      expect(other.requests).toHaveLength(0);
    } finally { await other.close(); }
  });
});
