// The home base (src/home.ts): bare `ep0ch` in a folder that names no outline, in a terminal. Run for real in a pty
// against a scratch host, with "another machine" (a second scratch host) reached through the fake ssh
// (packages/outliner/test/fake-ssh.ts as EP0CH_SSH): by keys (a new outline, opened this time only), by `act` (a
// machine added, its outline opened and the folder's .ep0ch written), and a quit that opens nothing.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { HOME_ACTIONS } from "../src/home";
import { hostRequest } from "../src/socket";
import { declaredKeys } from "../src/surface/actions";
import { fakeServiceManager } from "./fake-service-manager";
import { outliner, ScratchHost, scratchDir, stopUnder, until, wholeEnv } from "./scratch";

const DOOR = resolve(import.meta.dir, "..");
const MAIN = join(DOOR, "src/main.ts");
const here = new ScratchHost(), far = new ScratchHost();
let dir = "";

beforeAll(async () => {
  await Promise.all([here.start(), far.start()]);
  await here.create("bob");
  await far.create("garden");
  dir = scratchDir("ep0ch-home-");
  for (const d of ["bin", "home/.ssh", "state", "far-home", "work/jam-shelf"]) mkdirSync(join(dir, d), { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, "home/.ssh/config"), "# a fictional ssh config\nHost box-a box-a.test\n  HostName 192.0.2.10\nHost lobby lobby.test\n  HostName 192.0.2.12\nHost *.wild\n  User nobody\nInclude more\n");
  writeFileSync(join(dir, "home/.ssh/more"), "Host tin-shed box-b\n  HostName 192.0.2.11\n");
  writeFileSync(join(dir, "bin/ssh"), `#!/bin/sh\nexec ${process.execPath} ${join(outliner!, "test/fake-ssh.ts")} "$@"\n`);
  writeFileSync(join(dir, "bin/ep0ch"), `#!/bin/sh\nexec ${process.execPath} ${MAIN} "$@"\n`);
  for (const f of ["ssh", "ep0ch"]) chmodSync(join(dir, "bin", f), 0o755);
  writeFileSync(join(dir, "bin/tailscale"), `#!/bin/sh\ncat <<'JSON'\n${JSON.stringify({ Self: { DNSName: "desk.tail.test." }, Peer: { orchard: { DNSName: "orchard.tail.test." } } })}\nJSON\n`, { mode: 0o755 });
  // The door refuses folders others can read, and a runner's umask (022) leaves them readable: made private here.
  mkdirSync(join(here.outlines, ".remote"), { recursive: true, mode: 0o700 });
  symlinkSync(far.sock, join(here.outlines, ".remote", "glasshouse.link.sock"));
  writeFileSync(join(here.outlines, ".remote", "glasshouse.link.json"), JSON.stringify({ up: true, pid: process.pid }));
}, 40_000);

afterAll(async () => {
  try { process.kill(Number(readFileSync(join(here.outlines, ".remote", "box-a.ctl"), "utf8"))); } catch { /* none started */ }
  await Promise.all([here.dispose(), far.dispose()]);
  stopUnder(dir);
  rmSync(dir, { recursive: true, force: true });
});

/** `ep0ch` (no flags but --no-daemon) in `cwd`, in a pty: this machine's host is `here`, box-a's is `far`. */
class Home {
  out = "";
  code: number | null = null;
  readonly env: Record<string, string>;
  readonly proc: ReturnType<typeof Bun.spawn>;
  constructor(cwd: string, args: string[] = [], env: Record<string, string> = {}, preload: string[] = []) {
    this.env = wholeEnv({
      PATH: `${dir}/bin:${process.env.PATH}`, TERM: "xterm-256color", LANG: "C.UTF-8", HOME: join(dir, "home"),
      EP0CH_OUTLINES: here.outlines, EP0CH_STATE: join(dir, "state"), EP0CH_CONTROL: join(dir, "state", "door.sock"),
      EP0CH_DAEMON: "0", EP0CH_KITTY: "0", EP0CH_PACKS: join(dir, "no-packs"), EP0CH_DAILY_AGENT: "sh",
      EP0CH_SSH: join(dir, "bin/ssh"), FAKE_SSH_OWNER_FILE: process.env.FAKE_SSH_OWNER_FILE!, FAKE_SSH_HOME: join(dir, "far-home"), FAKE_SSH_OUTLINES: far.outlines, FAKE_SSH_BIN: join(dir, "bin"),
      FAKE_SSH_REFUSE: "glasshouse,lobby,lobby.test",
      XDG_STATE_HOME: join(dir, "xs"), XDG_CACHE_HOME: join(dir, "xc"),
      XDG_CONFIG_HOME: join(dir, "config"),
      ...env,
    });
    const pty = new Bun.Terminal({ cols: 120, rows: 40, data: (_t, d) => { this.out += Buffer.from(d).toString("latin1"); } });
    this.proc = Bun.spawn(["bun", ...preload, MAIN, "--no-daemon", ...args], { terminal: pty, env: this.env, cwd });
    void this.proc.exited.then(c => { this.code = c; });
    this.pty = pty;
  }
  readonly pty: InstanceType<typeof Bun.Terminal>;
  type(s: string) { this.pty.write(s); }
  async cli(...args: string[]) {
    const p = Bun.spawn(["bun", MAIN, ...args], { env: this.env, stdout: "pipe", stderr: "pipe" });
    const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    return { out, err };
  }
  /** `peek --json`: its JSON (the screen as text is its `text`). */
  async peek(): Promise<any> { const r = await this.cli("peek", "--json"); try { return JSON.parse(r.out); } catch { this.said = r.err || r.out; return null; } }
  said = "";
  /** The home tile's own account (its kind's peek), once it has one. */
  async home(): Promise<any> { return (await this.peek())?.state?.home ?? null; }
  async on(screen: (p: any) => boolean, what: string, ms = 20_000) {
    let last: any = null;
    const end = Date.now() + ms;
    while (Date.now() < end) { last = await this.peek(); if (last && screen(last)) return last; await Bun.sleep(150); }
    throw new Error(`timed out waiting for ${what}; home: ${JSON.stringify(last?.state?.home)}; the screen: ${last?.text?.join("\n")}; exit ${this.code}; peek said ${this.said.slice(0, 300)}`);
  }
  async end() { if (this.code === null) { this.proc.kill("SIGTERM"); await until(() => this.code !== null, "the door to end", 10_000); } }
}

// ⏎ chooses the row under the cursor, whichever it is: an outline, new, import, a machine, add, an offer. Which row the
// cursor is on depends on when each host answers, so the agent parity probe met each in turn (its ⏎ once ran home.new,
// whose keys didn't name it): every action a row's ⏎ runs says ⏎, checked here without the timing.
test("the home base: every action ⏎ on a row runs names ⏎ in its keys", () => {
  for (const a of ["home.open", "home.new", "home.import", "home.connect", "home.add", "home.cancel"]) {
    expect([a, declaredKeys(HOME_ACTIONS.def(a)?.keys).has("enter")]).toEqual([a, true]);
  }
});

describe.skipIf(!outliner)("the home base", () => {
  test.each(["darwin", "linux"])("a fresh %s machine: n and a name start its host, create the first outline and open it", async platform => {
    const home = join(dir, platform), work = join(home, "work");
    for (const p of ["bin", "work", ".ssh"]) mkdirSync(join(home, p), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, ".ssh/config"), "Host sleeping\n  HostName 192.0.2.20\n");
    writeFileSync(join(home, "bin/ssh"), `#!/bin/sh\nwhile [ ! -f '${home}/release-ssh' ]; do sleep 0.1; done\nexit 255\n`, { mode: 0o755 });
    writeFileSync(join(home, "platform.ts"), `Object.defineProperty(process, "platform", { value: ${JSON.stringify(platform)} });`);
    // Only the OS service manager is substituted. It executes the installed unit against a real scratch host.
    const services = fakeServiceManager(home);
    const h = new Home(work, [], {
      HOME: home, PATH: `${services.bin}:${home}/bin:${dir}/bin:${process.env.PATH}`, EP0CH_OUTLINES: join(home, "outlines"),
      EP0CH_STATE: join(home, "state"), EP0CH_CONTROL: join(home, "door.sock"),
      XDG_CONFIG_HOME: join(home, "config"),
      EP0CH_SSH: join(home, "bin/ssh"),
    }, ["--preload", join(home, "platform.ts")]);
    try {
      await h.on(p => p.screen === "home base", "the empty home base");
      const first = await h.on(p => !!p.state?.home?.here?.problem, "the missing host guidance");
      expect(first.text.join("\n")).toContain("ep0ch install --apply");
      if (platform === "darwin") expect(first.text.join("\n")).not.toContain("systemctl");
      writeFileSync(join(home, "fail"), "");
      h.type("n");
      await Bun.sleep(300);
      h.type("\x15meadow\r");
      // The failure names the unit's path, so where it wraps follows the scratch folder's length: read it across its rows.
      await h.on(p => p.text?.join(" ").replace(/\s+/g, " ").includes("service manager refused"), "the start failure on the status line", 5000);
      expect(existsSync(join(home, "outlines/meadow.sqlite"))).toBe(false);
      unlinkSync(join(home, "fail"));
      h.type("r");
      await h.on(p => p.state?.home?.here?.problem?.includes(platform === "darwin" ? "launchctl bootstrap" : "systemctl --user start"), "the installed host's recovery command");
      h.type("n");
      await Bun.sleep(300);
      h.type("\x15meadow\r");
      await until(() => existsSync(join(home, "outlines/meadow.sqlite")), "the first outline's SQLite file", 5000);
      await until(() => h.out.includes("this time only"), "the offer to write .ep0ch");
      h.type("\x1b[B\r");
      await h.on(p => p.screen !== "home base" && p.outline === "meadow", "the door on the first outline");
    } finally { writeFileSync(join(home, "release-ssh"), ""); await h.end(); stopUnder(home); }
    const direct = new Home(work, ["--ws", "clover"], h.env, ["--preload", join(home, "platform.ts")]);
    try {
      await direct.on(p => p.screen !== "home base" && p.outline === "clover", "--ws starting the stopped host and opening its outline");
      expect(existsSync(join(home, "outlines/clover.sqlite"))).toBe(true);
    } finally { await direct.end(); stopUnder(home); }
  }, 30_000);

  test.each(["darwin", "linux"])("an existing %s host for another folder: n keeps its unit and names a command that serves this scratch folder", async platform => {
    // The recovery command must remain visible even when the installed folder has a long name.
    const home = join(dir, `host-serving-a-different-folder-${platform}`), work = join(home, "work"), outlines = join(home, "scratch");
    for (const p of ["work", "Library/LaunchAgents", ".config/systemd/user"]) mkdirSync(join(home, p), { recursive: true, mode: 0o700 });
    const unit = join(home, platform === "darwin" ? "Library/LaunchAgents/io.ep0ch.outliner-host.plist" : ".config/systemd/user/outliner-host.service");
    const original = platform === "darwin"
      ? `<plist><dict><key>ProgramArguments</key><array><string>${process.execPath}</string><string>${join(outliner!, "src/host-main.ts")}</string></array><key>EnvironmentVariables</key><dict><key>EP0CH_OUTLINES</key><string>${join(home, "outlines")}</string></dict></dict></plist>`
      : `[Service]\nExecStart="${process.execPath}" "${join(outliner!, "src/host-main.ts")}"\nEnvironment="EP0CH_OUTLINES=${join(home, "outlines")}"\n`;
    writeFileSync(unit, original);
    writeFileSync(join(home, "platform.ts"), `Object.defineProperty(process, "platform", { value: ${JSON.stringify(platform)} });`);
    const services = fakeServiceManager(home);
    const h = new Home(work, [], {
      HOME: home, EP0CH_OUTLINES: outlines, EP0CH_STATE: join(home, "state"), EP0CH_CONTROL: join(home, "door.sock"),
      PATH: `${services.bin}:${process.env.PATH}`,
    }, ["--preload", join(home, "platform.ts")]);
    let host: ReturnType<typeof Bun.spawn> | undefined;
    try {
      await h.on(p => p.screen === "home base", "the empty home base");
      h.type("n");
      await Bun.sleep(300);
      h.type("\x15meadow\r");
      const refusal = await h.on(p => existsSync(join(outlines, "meadow.sqlite")) || p.messages?.some((m: any) => m.kind === "error" || m.kind === "refusal"), "the creation result", 5000);
      expect(readFileSync(unit, "utf8")).toBe(original);
      expect(refusal.text.join("\n")).toContain("already serves");
      expect(refusal.text.join("\n")).toContain("host-main.ts");
      expect(readFileSync(unit, "utf8")).toBe(original);
      expect(existsSync(join(outlines, "meadow.sqlite"))).toBe(false);
      // Run the foreground host named by the recovery, then repeat the person's create without replacing the unit.
      host = Bun.spawn([process.execPath, join(outliner!, "src/host-main.ts")], { env: h.env, stdio: ["ignore", "ignore", "ignore"] });
      await until(() => existsSync(join(outlines, ".host/host.sock")), "the foreground scratch host");
      h.type("n");
      await Bun.sleep(300);
      h.type("\x15meadow\r");
      await until(() => h.out.includes("this time only"), "the open offer");
      h.type("\x1b[B\r");
      await h.on(p => p.outline === "meadow" && p.screen !== "home base", "the created outline");
      expect(existsSync(join(outlines, "meadow.sqlite"))).toBe(true);
      expect(readFileSync(unit, "utf8")).toBe(original);
    } finally { await h.end(); if (host) { host.kill(); await host.exited; } stopUnder(home); }
  }, 30_000);

  // PIE-1570: its board has no outline, so every read the door keeps asked and lost the connection every 2 s: the status
  // bar said offline, and "outline socket closed" drew over a refusal the person had just been given.
  test("the host answering, the home base says nothing about a lost connection, and a refusal stays said", async () => {
    const h = new Home(join(dir, "work/jam-shelf"));
    try {
      await h.on(p => p.screen === "home base", "the home base");
      h.type("n");
      await Bun.sleep(300);
      h.type("\x15Not A Name\r");
      await h.on(p => p.text?.some((line: string) => line.includes("isn't an outline name")), "the name refusal");
      await Bun.sleep(2500);                    // past a retry of anything the door keeps asking
      // A refusal shows for 4 s, and this peek may come after that: the message log says what was said since.
      const after = await h.peek();
      const said = after.messages.map((m: { message: string }) => m.message);
      expect(said.at(-1)).toContain("isn't an outline name");
      expect(said.filter((m: string) => /socket closed|ENOENT/.test(m))).toEqual([]);
      expect(after.text.at(-1)).not.toContain("offline");
    } finally { await h.end(); }
  }, 30_000);

  test("by keys: n names a new outline, ⏎ makes it, the offer to write .ep0ch is declined, and the door opens on it", async () => {
    const h = new Home(join(dir, "work/jam-shelf"));
    try {
      await h.on(p => p.screen === "home base", "the home base");
      const first = await h.home();
      expect(first.choices).toContainEqual(expect.objectContaining({ outline: "bob" }));
      expect(first.writes).toBe(`${join(dir, "work/jam-shelf")}/.ep0ch`);
      h.type("n");
      await Bun.sleep(300);
      h.type("\x15Not A Name\r");
      await h.on(p => p.text?.some((line: string) => line.includes("isn't an outline name")), "the name refusal on the status line", 5000);
      h.type("n");
      await Bun.sleep(300);
      h.type("\x15fern\r");                     // ctrl+u over the name offered, then the new one, ⏎
      await until(() => h.out.includes("this time only"), "the offer to write .ep0ch", 10_000);
      h.type("\x1b[B\r");                       // ↓ to "this time only", ⏎
      const door = await h.on(p => p.screen !== "home base" && p.outline === "fern", "the door on fern");
      expect(door.outline).toBe("fern");
      expect(existsSync(join(dir, "work/jam-shelf/.ep0ch"))).toBe(false);
      expect((await hostRequest(here.sock, "outlines.list")).outlines.map(o => o.name)).toContain("fern");
    } finally { await h.end(); }
  }, 60_000);

  test("by act: discovery folds SSH aliases and finds tailnet, linked and remembered machines before opening an outline", async () => {
    writeFileSync(join(dir, "state/machines.json"), JSON.stringify({ machines: [{ name: "potting-shed", at: 1 }] }));
    const h = new Home(join(dir, "work/jam-shelf"));
    try {
      await h.on(p => p.screen === "home base", "the home base");
      await h.on(p => p.state?.home?.machines?.some((m: any) => m.machine === "box-a" && m.outlines?.includes("garden")), "an outline on a machine never opened here");
      await h.on(p => p.state?.home?.machines?.some((m: any) => m.machine === "glasshouse" && m.outlines?.includes("garden")), "an outline through a machine link never opened here", 5000);
      await h.on(p => p.state?.home?.machines?.some((m: any) => m.machine === "orchard" && m.outlines?.includes("garden")), "an outline on a tailnet machine with no SSH config entry", 5000);
      const found = await h.on(p => p.state?.home?.machines?.some((m: any) => m.machine === "potting-shed" && m.outlines?.includes("garden")), "a remembered machine outside SSH config", 5000);
      expect(found.state.home.machines.some((m: any) => m.machine === "box-a.test")).toBe(false);
      expect(found.state.home.machines.some((m: any) => m.machine === "lobby")).toBe(false);
      expect(found.state.home.machines.some((m: any) => m.machine === "lobby.test")).toBe(false);
      expect(found.text.join("\n")).not.toContain("unavailable");
      const added = await h.cli("act", "home.add", "machine=box-a", "--as", "home-test");
      expect(added.out + added.err).toContain("garden");
      const listed = await h.home();
      expect(listed.machines).toContainEqual({ machine: "box-a", outlines: ["garden"] });
      expect(listed.choices.map((c: any) => [c.kind, c.outline ?? null, c.machine ?? null])).toContainEqual(["outline", "garden", "box-a"]);
      // An agent's open writes .ep0ch only when told to.
      const opened = await h.cli("act", "home.open", "outline=garden", "machine=box-a", "write=true", "--as", "home-test");
      expect(opened.out + opened.err).toContain("garden");
      const door = await h.on(p => p.screen !== "home base" && p.outline === "garden", "the door on garden");
      expect(door.outline).toBe("garden");
      expect(readFileSync(join(dir, "work/jam-shelf/.ep0ch/config.toml"), "utf8")).toBe('ws = "garden"\nmachine = "box-a"\n');
      expect(JSON.parse(readFileSync(join(dir, "state/machines.json"), "utf8")).machines.map((m: any) => m.name)).toEqual(["box-a", "potting-shed"]);
    } finally { await h.end(); }
    // The next `ep0ch` there opens it directly: the folder names it now, on its machine.
    const { resolveTarget } = await import("../src/discover");
    expect(resolveTarget([], { ...process.env, EP0CH_OUTLINES: here.outlines }, join(dir, "work/jam-shelf"))).toMatchObject({ outline: "garden", machine: "box-a" });
  }, 60_000);

  test("q quits: nothing is opened, made or written; refusals say why", async () => {
    mkdirSync(join(dir, "work/attic"), { recursive: true, mode: 0o700 });
    const h = new Home(join(dir, "work/attic"));
    try {
      await h.on(p => p.screen === "home base", "the home base");
      const refused = await h.cli("act", "home.open", "outline=nobody", "--as", "home-test");
      expect(refused.out + refused.err).toContain("no outline nobody");
      const bad = await h.cli("act", "home.new", "name=Not A Name", "--as", "home-test");
      expect(bad.out + bad.err).toContain("isn't an outline name");
      // A click on bob's row picks it and opens it: the offer to write .ep0ch comes up; esc puts it away.
      const before = h.out.length;
      h.type("\x1b[<0;6;5M\x1b[<0;6;5m");
      await until(() => h.out.slice(before).includes("this time only"), "the offer after a click", 10_000);
      expect((await h.home()).picked).toBe(1);
      h.type("\x1b");
      await Bun.sleep(400);
      expect((await h.peek()).screen).toBe("home base");
      h.type("q");
      await until(() => h.code !== null, "the home base to end", 10_000);
      expect(h.code).toBe(1);
      expect(existsSync(join(dir, "work/attic/.ep0ch"))).toBe(false);
    } finally { await h.end(); }
  }, 60_000);
});

describe.skipIf(!outliner)("an outline the machine doesn't have (PIE-545): the home base says so and offers the ways on", () => {
  const farNames = async () => (await hostRequest(far.sock, "outlines.list")).outlines.map(o => o.name);
  const offers = (home: any) => home.choices.filter((c: any) => c.kind === "offer").map((c: any) => [c.act, c.outline ?? null, c.machine ?? null]);

  test("by act: the offers are listed, nothing was made there, and creating it there opens it", async () => {
    await here.create("plum");
    const h = new Home(join(dir, "work"), ["--machine", "box-a", "--ws", "plum"]);
    try {
      await h.on(p => p.screen === "home base" && p.state?.home?.missing?.localHas === true, "the home base, saying box-a has no plum");
      const home = await h.home();
      expect(home.missing).toEqual({ outline: "plum", machine: "box-a", localHas: true });
      expect(offers(home)).toEqual([["open", "plum", null], ["create", "plum", "box-a"], ["cancel", null, null]]);
      expect(home.picked).toBe(1);                            // on the one here, never on making one there
      expect(h.out).toContain("box-a has no outline plum");
      expect(await farNames()).not.toContain("plum");
      const made = await h.cli("act", "home.new", "name=plum", "machine=box-a", "--as", "home-test");
      expect(made.out + made.err).toContain("plum");
      const door = await h.on(p => p.screen !== "home base" && p.outline === "plum", "the door on plum on box-a");
      expect(door.outline).toBe("plum");
      expect(await farNames()).toContain("plum");
    } finally { await h.end(); }
  }, 60_000);

  test("by keys: ⏎ on the first offer opens the one on this machine; nothing is made there", async () => {
    await here.create("quince");
    const h = new Home(join(dir, "work"), ["--machine", "box-a", "--ws", "quince"]);
    try {
      await h.on(p => p.state?.home?.missing?.localHas === true, "the offers, with the one here");
      h.type("\r");
      const door = await h.on(p => p.screen !== "home base" && p.outline === "quince", "the door on quince here");
      expect(door.outline).toBe("quince");
      expect(await farNames()).not.toContain("quince");
    } finally { await h.end(); }
  }, 60_000);

  test("cancel, by a click and by act: nothing is opened or made; with none here either, only create and cancel are offered", async () => {
    const h = new Home(join(dir, "work"), ["--machine", "box-a", "--ws", "rowan"]);
    try {
      await h.on(p => p.state?.home?.missing && p.state.home.here.outlines, "the offers");
      const home = await h.home();
      expect(home.missing).toEqual({ outline: "rowan", machine: "box-a", localHas: false });
      expect(offers(home)).toEqual([["create", "rowan", "box-a"], ["cancel", null, null]]);
      expect(home.choices[home.picked - 1]).toMatchObject({ kind: "offer", act: "cancel" });
      const cancelled = await h.cli("act", "home.cancel", "--as", "home-test");
      expect(cancelled.out + cancelled.err).toContain("cancelled");
      await until(() => h.code !== null, "the home base to end", 10_000);
      expect(h.code).toBe(1);
      expect(await farNames()).not.toContain("rowan");
      expect((await hostRequest(here.sock, "outlines.list")).outlines.map(o => o.name)).not.toContain("rowan");
    } finally { await h.end(); }
    // The cancel row by mouse: the row's place on screen, clicked.
    const m = new Home(join(dir, "work"), ["--machine", "box-a", "--ws", "rowan"]);
    try {
      await m.on(p => p.state?.home?.missing && p.state.home.here.outlines, "the offers again");
      const lines: string[] = JSON.parse((await m.cli("peek", "--json")).out).text;
      const row = lines.findIndex(l => l.includes("cancel: open nothing"));
      expect(row).toBeGreaterThan(0);
      const col = lines[row]!.indexOf("cancel") + 1;
      m.type(`\x1b[<0;${col};${row + 1}M\x1b[<0;${col};${row + 1}m`);
      await until(() => m.code !== null, "the click on cancel to end it", 10_000);
      expect(m.code).toBe(1);
      expect(await farNames()).not.toContain("rowan");
    } finally { await m.end(); }
  }, 90_000);
});

test("ssh config names: Host aliases and what Include brings, without patterns", async () => {
  const { sshConfigNames } = await import("../src/machine");
  expect(sshConfigNames({ HOME: join(dir, "home") })).toEqual(["box-a", "box-a.test", "box-b", "lobby", "lobby.test", "tin-shed"]);
  expect(sshConfigNames({ HOME: join(dir, "nobody-home") })).toEqual([]);
});
