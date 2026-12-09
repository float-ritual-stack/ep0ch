/**
 * Where this session runs: the stack of layers outside it (ssh, Herdr, an
 * ep0ch-door and its tile), from ep0ch-door's `EP0CH_NEST`, checked by
 * `ep0ch where --json`. Claude gets it as one context block, so it never has
 * to guess from the repo name or a window title.
 *
 * `EP0CH_NEST` is one line, outermost first, with ` › ` between layers:
 *   ssh:pts/5 › herdr:w1:p1 › door:1388380/desk/t1:claude › herdr:door-claude
 * (ep0ch-door's docs/AGENT-INTERFACE.md, "Where am I").
 */

/** The variables a door gives a tile's program (and the daily agent's Herdr pane). */
export type DoorEnv = {
  EP0CH_NEST?: string
  EP0CH_CONTROL?: string
  EP0CH_TILE?: string
  EP0CH_TILE_ID?: string
}

export const WHERE_BLOCK = 'whereAmI'
/** How long `ep0ch where` may take: it asks a door and Herdr, each with its own shorter timeout. */
export const WHERE_TIMEOUT_MS = 8000
/** How long the first prompt waits for it before using the variables alone. */
export const WHERE_WAIT_MS = 1500

/** One line: control characters (a newline in an inherited EP0CH_NEST) become spaces. */
const oneLine = (s: string): string => s.replace(/[\x00-\x1f\x7f]+/g, ' ').trim()

/** Whether to look at all: only a session a door started (or its Herdr agent pane). */
export const inDoorEnv = (env: DoorEnv): boolean => !!(env.EP0CH_NEST?.trim() || env.EP0CH_CONTROL?.trim())

/**
 * The summary `ep0ch where --json` printed, or null when its output isn't
 * that (an ep0ch too old to know `where` prints its usage or an error).
 */
export function whereSummaryOf(stdout: string): string | null {
  try {
    const parsed: unknown = JSON.parse(stdout)
    const summary = (parsed as { summary?: unknown } | null)?.summary
    return typeof summary === 'string' && oneLine(summary) ? oneLine(summary).slice(0, 1000) : null
  } catch {
    return null
  }
}

/** What the variables alone say, when `ep0ch where` can't be run: unchecked. */
export function envSummaryOf(env: DoorEnv): string {
  const nest = oneLine(env.EP0CH_NEST ?? '').slice(0, 1000)
  const tile = oneLine(env.EP0CH_TILE_ID || env.EP0CH_TILE || '').slice(0, 120)
  return [
    nest ? `stack: ${nest}` : `in an ep0ch-door tile${tile ? ` (${tile})` : ''}, from a door older than EP0CH_NEST`,
    'unchecked: `ep0ch where` could not run, so no layer was checked and where the keys are is unknown',
  ].join(' · ')
}

/** The context block's text. */
export function whereText(summary: string): string {
  return [
    `This Claude session runs inside these layers (outermost first; EP0CH_NEST): ${summary}.`,
    'Trust this over guesses from the repo name, window titles or other agents. `ep0ch where` checks it again, read-only.',
    'To see or act in this door (what the person sees, opening a note in front of them, marks, tiles), use the ep0ch skill: `ep0ch peek` and `ep0ch actions` read; `ep0ch act <action> … --as <your name>` acts, attributed, and never takes the person\'s keys. EP0CH_CONTROL already points at this door.',
  ].join('\n')
}

/**
 * The context block for a Claude that is not in a tile but whose folder's outline (or the only one) has a running
 * door (PIE-715): which rule matched, and that it acts there as an agent, never as the person's keys.
 */
export function reachText(reach: { rule: string; text: string; control: string | null }): string {
  return [
    `A door is running that this Claude can reach: ${oneLine(reach.text).slice(0, 600)}.`,
    "The door tools (door_where, door_peek, door_act, door_open) act there as an agent, attributed, and never take the person's focus, selection or keys.",
  ].join('\n')
}

/**
 * The tile `door-open --from` names: EP0CH_TILE_ID when the door gave one (`t-<uuid>`, or `drawer.agent` for the drawer's
 * own program), which names one tile; else EP0CH_TILE, the name the door's links and the daily layout use. The name alone
 * can be a program's own (`shell`, `claude` in the drawer) or shared by two tiles. The door takes either.
 */
export function doorTileOf(env: { EP0CH_TILE?: string; EP0CH_TILE_ID?: string }): string | null {
  const id = env.EP0CH_TILE_ID?.trim()
  if (id && /^(?:t-[0-9a-f-]{36}|t\d+|drawer\.agent)$/.test(id)) return id
  return env.EP0CH_TILE?.trim() || null
}

/**
 * The outliner CLI's `door-open` arguments, as the mod runs it: the target, the door's socket, who opens it, the tile
 * this Claude is drawn in when one is known, and `--pressed` when the person pressed for it here (a reference, a
 * mention or a tool row clicked; PIE-1824): the door then opens it on their press, so nothing that holds an agent back
 * while they type in this terminal holds their own click. Never for the model's own `door_open` or outline tools.
 */
export function doorOpenArgs(o: { target: string; control: string; actor: string; from?: string | null; pressed?: boolean }): string[] {
  return ['door-open', o.target, '--control', o.control, '--actor', o.actor, ...(o.from ? ['--from', o.from] : []), ...(o.pressed ? ['--pressed'] : [])]
}

