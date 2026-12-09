// Two grants are called an invitation here, and they are different on purpose; both travel the dispatcher's one `invitation=`
// argument and `Actor.invitation` field. THIS one is the screen grant: a token the person's press mints, scoped to tiles, shape and screen,
// bound to one script run and spent when the run ends. The other is the draft grant (src/draft-session.ts `Invitation`): an `@name`
// line in a draft asks one agent for one range, checked against that text, and spent by one reply. They share no state or rules;
// if a third kind appears, put them behind one interface (PIE-996).
//
// A press invites the run it starts (PIE-957, S7; design §4.8): the person's click on a button that runs a script mints
// a one-run invitation, scoped to what the run may touch of the person's screen (tiles, shape and screen), and every action the run
// asks of the door carries it. A press acts fully as the person, including in a tile they are typing in.
// Runs nobody pressed keep the agent rules. Any actor gets one on
// the same terms (an MCP action the person confirmed carries one too): there is no script-only exception. It is spent
// when the run ends (`scripts.ended`), or lapses after ten minutes.
import { randomUUID } from "node:crypto";
import type { Actor } from "../socket";

export type InviteScope = "tile" | "shape" | "screen";

/**
 * A press (PIE-1517): who pressed, the reader it was made in and the note its button is written in. Every action the press
 * asks for, at once or as its run's steps, is placed by it (Dispatcher.requestIn), so none lands in a reader the presser
 * doesn't stand in.
 */
export interface Press { tile?: string; note?: string; actor: Actor }

interface Invite { id: string; scope: readonly InviteScope[]; until: number; run?: string; by: string; cause?: unknown; press?: Press }

const LAPSE_MS = 10 * 60_000;

class Invites {
  private readonly open = new Map<string, Invite>();
  /**
   * What the person's input that pressed did first, kept on the invitation as the run's cause and read by its actions
   * (`causeOf`): a lift that click dropped (desk/lift-drops.ts registers it), so the run's toggle of it is that click's.
   */
  inputCause: () => unknown = () => undefined;

  /** Mint one for the person's press: `by` says whose it is in words (for a status line). */
  mint(by = "you", scope: readonly InviteScope[] = ["tile", "shape", "screen"], now = Date.now(), press?: Press): string {
    for (const [id, inv] of this.open) if (inv.until <= now) this.open.delete(id);
    const id = randomUUID();
    const cause = this.inputCause();
    this.open.set(id, { id, scope, until: now + LAPSE_MS, by, ...(cause !== undefined && cause !== null ? { cause } : {}), ...(press ? { press } : {}) });
    return id;
  }

  /**
   * The token a press's run carries (PIE-1517): the person's invites the run onto their screen; anyone else's grants nothing
   * (no scope), and only carries the press, so the run's steps are placed where the press acts.
   */
  pressed(press: Press): string {
    return press.actor.kind === "user" ? this.mint("you", undefined, undefined, press) : this.mint(press.actor.id, [], undefined, press);
  }

  /**
   * Whether `id` is a live invitation covering `touch` for the run asking: one run's, never another's (a token a press
   * minted is bound to the first run that carries it, or to the run its press answered with).
   */
  covers(id: string | undefined, touch: InviteScope, run?: string, now = Date.now()): boolean {
    const inv = id ? this.open.get(id) : undefined;
    return !!inv && inv.until > now && inv.scope.includes(touch) && (inv.run === undefined || inv.run === run);
  }

  /**
   * An `open` asked for over the control socket on the person's own press (`pressed`, PIE-1824): a press in a program's
   * tile is one only the program sees (Claude Code takes its terminal's mouse, and a link clicked there reaches the door
   * as the program's `open`). That one open runs on their press, as a pressed script's steps do, still attributed to
   * the program ("an agent (…) on your press"); `spend` ends it with the action. A click on a link opens a note and
   * nothing else, so `pressed` said of any other action lifts nothing: a tile.float or a resize is still an agent's.
   */
  forPress(actor: Actor, action: string, pressed: boolean): { actor: Actor; spend(): void } {
    if (!pressed || action !== "open" || actor.kind !== "agent") return { actor, spend() {} };
    const invitation = this.mint("you");
    return { actor: { ...actor, invitation }, spend: () => this.spend(invitation) };
  }

  /** Bind it to the run it starts (the press's answer, or the first action it carried): `ended` spends it by that. A bound token stays with its run. */
  bind(id: string | undefined, run: string | undefined) {
    const inv = id ? this.open.get(id) : undefined;
    if (inv && run && !inv.run) inv.run = run;
  }

  /** The run ended: its invitation is spent. */
  spendRun(run: string) { for (const [id, inv] of this.open) if (inv.run === run) this.open.delete(id); }
  spend(id: string) { this.open.delete(id); }
  /** The press's cause (`inputCause` when it was minted), for the actions its run asks. */
  causeOf(id: string | undefined): unknown { return id ? this.open.get(id)?.cause : undefined; }
  /** The press that minted it (`pressed`), for its run's steps. */
  pressOf(id: string | undefined): Press | undefined { return id ? this.open.get(id)?.press : undefined; }
  /** Whose invitation it is, for the status line ("on your press"), or undefined. */
  byOf(id: string | undefined): string | undefined { return id ? this.open.get(id)?.by : undefined; }
  get size() { return this.open.size; }
}

/** The door's invitations: one process, one set. */
export const INVITES = new Invites();
