import { lstatSync, readlinkSync } from "node:fs";
import { dirname, resolve as resolvePath } from "node:path";
import { connect } from "node:net";
import { reachDoor, type DoorReach } from "@ep0ch/outline-core/door-reach";

/**
 * A client for ep0ch-door's control socket (the door's docs/AGENT-INTERFACE.md):
 * one JSON request per line, one `{"ok":…}` answer per line. The door owns
 * what an action does; this only asks. Used (through the CLI's `door-open`)
 * when an agent runs in a door's tile (EP0CH_CONTROL set), where the door is
 * the place to show a note, not a Herdr split.
 */

/** No door is listening at that path (none started, or it quit). */
export class DoorUnreachable extends Error {}

/**
 * The door is there but didn't answer in time. Not DoorUnreachable: it may still
 * do what it was asked, so the caller must not show the note somewhere else too.
 */
export class DoorSilent extends Error {}

/** Sends one request and resolves to the door's `result`; a refusal throws with the door's reason. */
export function doorRequest(path: string, request: Record<string, unknown>, timeoutMs = 5000): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let buffer = "";
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      fn();
    };
    const socket = connect(path, () => socket.write(JSON.stringify(request) + "\n"));
    const timer = setTimeout(() => finish(() => reject(new DoorSilent(`the door at ${path} did not answer in ${timeoutMs / 1000}s`))), timeoutMs);
    socket.on("data", chunk => {
      buffer += chunk.toString();
      const newline = buffer.indexOf("\n");
      if (newline < 0) return;
      finish(() => {
        let answer: { ok?: boolean; result?: unknown; error?: unknown };
        try { answer = JSON.parse(buffer.slice(0, newline)); } catch { return reject(new Error("the door answered with something other than JSON")); }
        if (answer.ok) resolve(answer.result);
        else reject(new Error(String(answer.error ?? "the door refused")));
      });
    });
    socket.on("error", error => finish(() => reject(new DoorUnreachable(`no door at ${path} (${error.message})`))));
    socket.on("close", () => finish(() => reject(new DoorUnreachable(`the door at ${path} closed without answering`))));
  });
}

/**
 * Opens a block in the door as an agent's `open`: attributed to `actor` on
 * the door's screen, and never moving the person's focus (the door's rule for
 * every agent action).
 *
 * `from` is the tile the caller runs in (EP0CH_TILE). The door opens it where
 * that tile's opens land, its link (PIE-491: the daily layout links the claude
 * tile to its middle detail), so the caller never names a reader. When the door
 * doesn't know that tile ("no tile <name> …") it is asked again without it:
 * where the door's own open puts notes, and the answer says `tileNotFound: <name>` so the caller can tell the
 * person which tile the program named (PIE-1257: the silent landing hid a name the door could not resolve). Any other refusal (the reader holds an
 * edit, the screen can't open notes) is the answer, so the note never lands in
 * whatever reader the person has focused instead.
 *
 * `pressed` (PIE-1824): the person's own press in the caller's tile, which only the caller saw (Claude Code takes
 * its terminal's mouse). The door then runs the open on their press: what holds an agent back while they type
 * doesn't hold it, and their keys stay where they are.
 */
/**
 * The door's answers for a `from=` it doesn't have (PIE-1257, PIE-1824): a name (`no tile <name>;`, `no tile <name> on …`),
 * an id it no longer has (`no tile t-…: no tile has the id …`), and to a press, in the person's words
 * (`no tile is called <name> on the …`). Each names this very tile; anything else is the door's answer.
 */
const lacksTile = (message: string, from: string): boolean =>
  [`no tile ${from};`, `no tile ${from} `, `no tile ${from}:`, `no tile is called ${from} on `].some(start => message.startsWith(start));

export async function openInDoor(path: string, blockId: string, options: { actor: string; from?: string; pressed?: boolean }): Promise<{ reader?: string | null; id?: string; tileNotFound?: string }> {
  // `pressed`: the person pressed for it in the caller's own tile (a link clicked in Claude Code): the door runs it on their press.
  const request = { cmd: "act", action: "open", args: { id: blockId }, as: options.actor, ...(options.pressed ? { pressed: true } : {}) };
  type Opened = { reader?: string | null; id?: string; tileNotFound?: string };
  if (options.from) {
    const from = options.from;
    try {
      return (await doorRequest(path, { ...request, args: { id: blockId, from } })) as Opened;
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      // A door that never answered may still open it: only its own "I have no such tile" is asked again.
      if (error instanceof DoorUnreachable || error instanceof DoorSilent || !lacksTile(message, from)) throw error;
    }
  }
  const landed = (await doorRequest(path, request)) as Opened;
  return options.from ? { ...landed, tileNotFound: options.from } : landed;
}

/** Whether a door answers on the socket (a connect that succeeds; nothing is sent). */
function answers(path: string, timeoutMs = 1000): Promise<boolean> {
  return new Promise(resolve => {
    const socket = connect(path, () => { socket.destroy(); resolve(true); });
    socket.setTimeout(timeoutMs, () => { socket.destroy(); resolve(false); });
    socket.on("error", () => resolve(false));
  });
}

/**
 * The door a program in a tile reaches now, from the socket it was given and its outline's session folder
 * (EP0CH_PLACE): outline-core's one rule (door-reach.ts), as the door's own `ep0ch act` follows it.
 */
export function reachControl(given: string | null | undefined, place: string | null | undefined): Promise<DoorReach> {
  return reachDoor(given, place, {
    listening: answers,
    linkTarget: path => { try { return lstatSync(path).isSymbolicLink() ? resolvePath(dirname(path), readlinkSync(path)) : null; } catch { return null; } },
  });
}
