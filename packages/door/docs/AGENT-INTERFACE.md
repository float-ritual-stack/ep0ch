# The door's agent interface

An agent sees what the person sees, live, and can change anything except where the person's cursor is.

- **Commands are the only way the UI changes.** Every change is a named action in an `ActionSet`: the person's
  keys, clicks and drags call it, and so does an agent over the control socket (`act`). The same code runs
  either way, and an agent's run is always said on screen ("an agent (claude-7) moved draft below tree").
- **Reads:** `layout.get` and `view.get` say what's on screen, as JSON. A read changes nothing, so it says nothing on
  the person's screen (PIE-1772): its `ActionDef` declares `reads`, and `actions` lists it as `reads: true`, in yolo too. It
  says nothing at all: no line of its own (`status.speed`), no hint card cleared, and `tile.menu` answers data, never a menu.
  An action that opens something for whoever stands as the person (`search`, `revisions`, `tile.info card=`) is no read.
- **A live feed:** `subscribe` pushes every change to what the person sees as it happens: focus, what each
  tile has in view, cursors and selections, the layout, and marks.
- **Agents never take the cursor.** One rule, in one place (PIE-514): every action declares what it touches,
  and each screen host's dispatcher (`src/surface/dispatch.ts`) checks that against where the person is (the
  shell's one query, `src/whereabouts.ts`) before it runs, for every action, however it was called. Typing
  means in an edit, a comment or the property panel, in a terminal tile, in a board, river or brief tile's own
  edit, in the drawer, or with a picker open. The paths it guards are listed below. An agent never moves the outline's cursor or the person's selection at all. To get the
  person's attention, an agent sets a mark (`block.mark`).
- **Edits go through the owner.** Notes are written through the outline service, with revision checks and
  `author: agent`. An nvim tile's buffer is written through nvim's own socket, which moves no one's cursor.

MCP `script_run` takes a script block's `ref` or `uri` and runs it as the caller, with a run note, and answers with its last word (`message`, `state`, `answer`; a run that outlasts 3 s says it is still running and how to stop it).
`propose` access produces proposals, `full` applies writes, and `read`/`none` cannot start it. For script blocks,
the host API, bindings and undo, see [ep0ch-outline: Scripts](../skills/ep0ch-outline/SKILL.md#scripts).

A reader can hold another outline's note without changing screens. `ep0ch open ep0ch://orchard@box-a/b/<id>`
opens it where the screen's opens land. `act tile.open kind=detail note=<id> outline=orchard machine=box-a`
opens a tile beside the current one; omit `machine` for the door's host. The frame names the foreign outline.
Edits, comments and drafts belong to that outline, and the saved tile keeps its outline and machine.
The note picker (`/`) accepts `outline:orchard pear` to search another outline on the same host.

## The control socket

`EP0CH_CONTROL` names it (default `door.sock` in the folder of the outline the door is on, in its state dir:
`$EP0CH_STATE` or `~/.local/state/ep0ch-door`, then `sessions/<local or ssh-name>/<name>/`; a second door on the same
outline serves on `door-<pid>.sock`, and a starting door sweeps sockets no door listens on). A control command
without `EP0CH_CONTROL` reaches the door on the outline its folder names (`EP0CH_WS`, the `.ep0ch`), else the only one
running; with several, it prints the `EP0CH_CONTROL=…` for each. **The socket is the door's shell:** a client can do what the person can, including
start a program in a terminal tile (`tile.open kind=pty cmd=…`), and `as=` is only a claimed name. So it is
0600 from the moment it is created, in a folder that is the user's alone (0700, owner checked, the nvim sockets' check); in a folder anyone
else can reach, the door serves no socket and says why. A request line longer than 16 Mi characters is refused and cut off (well above any note's whole text for `edit.text`). Every terminal tile gets its door's own socket as `EP0CH_CONTROL`, its tile's name as
`EP0CH_TILE` and its id as `EP0CH_TILE_ID`, so a program in a tile
reaches the door it runs in. A named hc agent keeps its independent outline and persona; an attachment does not give it a viewer's socket. It is also told its outline's session folder as `EP0CH_PLACE` (PIE-604), so it
follows its door through a handover or restart: `ep0ch act|peek|open|where` and the outliner's `door-open` (so the
Claude mod) take `EP0CH_CONTROL` while it answers from that folder, else the outline's `door.sock` there, never another
outline's door (outline-core's `door-reach.ts`, the one rule). An `EP0CH_CONTROL` outside that folder that answers nothing is refused, naming it and `scripts/agent-env`: no door is reached, never the place's (PIE-1363). `ep0ch where` says when the environment is stale and
which door it answers for now. A door never serves on an inherited `EP0CH_CONTROL` naming another outline's folder. It speaks newline-delimited JSON:
one request per line, one answer per line (`{"ok":true,"result":…}` or `{"ok":false,"error":"…"}`).

**In a door session** (PIE-418, the README's "Sessions: quit is detach") the session serves this socket, so it lives
as long as the session, not as long as a terminal: an agent's `act` and `peek` work while no terminal is attached, and
`peek` adds `session` (its `pid` and `clients`: each attached terminal's size, video mode, whether it `active`ly has the
person's keys, `watch`, `idle`). The person's keys are wherever they last typed; the actor rule reads one person
whichever terminal that is. To see the session as a terminal does, an agent attaches read-only: `ep0ch session attach
--watch` in a pane of its own is shown every frame and never given the keys (its `q` or `ctrl+c` stops watching).
Ending the session (`session.end`: `E` on the main menu, `ep0ch session end` at the person's shell) is the person's
only: an agent's `act session.end` is refused, a terminal attached to the session can't end it over the wire, and an
agent never runs `ep0ch session end` on the person's state dir (a session it started on its own `EP0CH_STATE` it ends
itself).

| Request | Answer | CLI |
|---|---|---|
| `{"cmd":"peek","full":false}` | the screen as text, `escCloses` (what the person's next Esc closes, or null: `src/esc-rule.ts`), and the screen's own `describe()` (its tiles, and `layout`'s, each in brief as `layout.get` gives them; `full: true` each whole, PIE-1447), with the door's `pid` and `nest` (the layers it runs in) and `person`: where the person is (`focus`, `typingIn`, `busy`, `why`, `keys`, `idle` ms, `away`), the answer every agent rule reads; `speed` (the door's own counters, always on: `since`, `frames` painted, `reports` handled, `motionCoalesced` (the hover reports folded into a newer one, PIE-1300) and `settle {p50, p95, worst, n}`, in ms: the last input of a burst to the frame that shows it, over the latest 200 bursts, PIE-1309; the status bar says `slow: N ms to settle` once the last minute's p95 has stayed over 100 ms for a minute; a click on it is `status.speed`, which says the numbers and returns this object; an input counts when the frame that shows it is drawn in the same turn, so an action that finishes after a service round trip is the service's time, not the door's; in a session `speed.clients` says how each attached terminal's link keeps up: `unacked` frames its terminal hasn't answered, `skipped` paints held back for it, `ackMs` the smoothed round trip of its answers, `ackTimeouts` answers given up on, `ackJoined` answers that arrived cut in two by the reads, `bytes` and `frames` sent it since it attached (what a frame costs that terminal), its `video` and `steppedFrom`, the mode the session stepped it down from when its terminal stopped answering, PIE-1163, PIE-1500) and `hover` (where the pointer rests, and the cut-short value being read in full); `messages` holds the last 500 status messages with time, kind, action, tile and note when known (stacks remain in the session file) | `ep0ch peek` prints the compact text (a few KB: where, `person`, `speed`, the screen's text); `ep0ch peek --json` one JSON object and nothing else (the `describe()` above, and `text`: the screen's lines); `ep0ch peek <section>` one top-level key of it as JSON (`peek speed`, `peek person`, `peek text`); `--xray` adds every tile's card (the whole state, as `--json`); `--full` (or `full=true`) has each tile whole (PIE-1308, PIE-1302, PIE-1447) |
| `{"cmd":"snap","path":"x.png"}` | a PNG of exactly what the terminal was sent, written under the door's state (`path` relative to it, or inside it; default `screen.png`); anywhere else is refused | `ep0ch snap` |
| `{"cmd":"snap","data":true}` | the same PNG, base64, for the client to write | `ep0ch snap x.png` (the command writes `x.png`, into a folder that must exist) |
| `{"cmd":"trace","args":["show","open","--last","3"]}` | tracing state, startup code SHA and pid; `show` groups the last N dispatched runs with their ordered probes, then lists multiple agent writers from the service's recent change attribution. `on`/`off` toggles this door; the file beside `messages.jsonl` keeps 100 runs. | `ep0ch trace on`, `ep0ch trace off`, `ep0ch trace show [action] [--last N] [--json]`; [fix loop](../skills/ep0ch-core/SKILL.md#prove-which-code-ran) |
| `{"cmd":"actions"}` | every action the current screen takes, with its arguments, keys, answer schema (`answer`, when declared) and examples (`examples`: act lines and what each does); an argument says the kind of thing it names (`kind`: `tile`, `note`, `page`, `screen`, `view`, `key`, `value` of the argument `of` names, `tile-kind`) and its `choices` when they're a fixed list (PIE-1031) | `ep0ch actions`; one action's page: `ep0ch actions --doc <name>` |
| `{"cmd":"act","action":"…","args":{…},"tile":"<tile>","as":"<actor id>"}` | the action's result | `ep0ch act <action> k=v … tile=<tile> [--as id]` (`--tile` works too) |
| `{"cmd":"act","action":"open","args":{"id":"<block>","from":"<tile>"},"as":"<actor id>"}` | puts a block in front of the person (the `open` action: there is one way). With no reader on the screen it makes one at the screen's right edge, for anyone and while the person types in the only tile there (PIE-1824: an open is never refused for want of a reader); their keys stay where they are | `ep0ch open <id> [from=<tile>] [--as id]` (`act open id=<id>`) |
| `{"cmd":"act","action":"open",…,"as":"<actor id>","pressed":true}` | the same open, run on the person's own press (PIE-1824; an `open`'s alone: `pressed` on any other action lifts nothing, so a `tile.float` or a resize sent with it is still an agent's): a press in a program's tile that only the program sees (Claude Code takes its terminal's mouse, so a link clicked in a reply reaches the door as the program's `open`). It is still attributed to the program ("an agent (…) on your press"), nothing that holds an agent back while the person types holds it (a river's next column opens beside the column they type in), and an `open from=` still leaves their keys where they are (naming no tile it is their own open naming none: the reader takes the keys unless they are typing somewhere). A program says it only for a press it saw; its own opens (a tool call) leave it out | `ep0ch open <id> from=<tile> --pressed` (`act open … --pressed`); the outliner's `door-open … --pressed` (what the Claude mod's link, mention and file-row presses send) |
| `{"cmd":"act","action":"open","args":{"file":"<absolute path>","diff":true},"as":"<actor id>"}` | a file on this machine where an agent's open lands (PIE-602): Markdown drawn as the preview draws a file, any other file through the file Resource reader, `diff=true` its changes (git's diff against its last commit, else against `against=<copy>`) | `ep0ch open file:<path> [diff=true] [against=<copy>] [--as id]` |
| `{"cmd":"subscribe","types":["focus.changed",…]}` | the live feed on this connection (below) | `ep0ch subscribe [types]` |

`ep0ch log [--ws <name>] [--machine <ssh-name>]` reads the session's `messages.jsonl` and its rotated predecessor, even after the door stops. `--follow` tails new entries. `status.log` opens the same session's in-memory list; `status.filter text=...` searches it and `list.read` returns the rows. Rows stay fixed until `status.reload` (`r`) refreshes them, so numbered reads and opens name the same message. A message's labelled references and `[[pages]]` are drawn by their labels, as a reader draws them; `status.link row=<n> n=<link>` (a click on one) opens that note where opens land. An action nobody answers to that an uninstalled extension would (`ext.form.fill` with Form not installed) is refused naming the extension, its "install <Name>" row in the power bar's extensions and `extensions.install id=<id>`. Error entries include a stack in the file, never in `peek` or the on-screen list.

## An agent's explicit pointer

`ep0ch act agent.focus tile=<tile> [note=<id>] [line=<source line>] --as fern` sets fern's
pointer without moving the person's keys. `tile=` uses the dispatcher's usual names, ids, numbers,
aliases and block ids; `note` defaults to what that tile shows and `line` counts from 1. Only agents
set pointers. `agent.focus` with no arguments, or `clear=true`, drops that agent's pointer.

With a pointer, untargeted actions that work on a tile use its tile: actions declaring `touches`
as tile, draft or shape, and action sets that take a tile. Reader actions accepting `note=` use
the pointer's note when none was supplied. An explicit action target wins. Opens and placement
keep their own landing rules. When two readers show the same note, a block-id target prefers
that agent's pointer reader. Closing its tile or leaving its screen drops the pointer.

Without a pointer, untargeted actions still use the person's focus as they do today. `tile.focus`
also keeps its existing behavior: an agent can move the person's keys when idle, and is refused
while they type. Setting a pointer does not relax any action's existing typing or draft rules.

Each pointer has a dim name in the tile frame's footer and at its source line when visible. A
click follows it and moves the person's keys (`agent.visit agent=fern`). The existing presence
tile lists pointers; `peek` reports them in `screen.pointers`, and `where --json` in `door.pointers`.
The showcase's **agent-focus** section has fern and moss pointing at two readers of one note.

## Where am I: `EP0CH_NEST` and `ep0ch where`

A program can't tell from its own variables which stack it runs in: each layer only sets its own, and the
door drops the Herdr pane's variables from a tile, since the tile isn't that pane. So each layer appends itself
to `EP0CH_NEST` as it starts the next: one line, outermost first, layers joined by ` › `, at most 480
characters (past that, the oldest layers after the first become one `…`). `src/nest.ts` writes and reads it.

| Layer | Written by | Form |
|---|---|---|
| an ssh session | the door, from `SSH_TTY` (else `SSH_CONNECTION`), when the nest has no ssh layer | `ssh:pts/5`, or `ssh:-` without a tty (the client address is never recorded) |
| a Herdr pane | the door, from `HERDR_PANE_ID` before it drops it, unless the nest already ends in a Herdr layer | `herdr:w1:p1` |
| a door tile | the door, for each terminal tile (`tileEnv`) | `door:<pid>/<layout or view>/<tile id>:<tile name>` |
| the drawer | the door, for each terminal tab started in it (PIE-498), an agent tab too; a terminal put in it from a screen keeps the layer it started with | `door:<pid>/drawer/<tile id>:claude` |

The three routes:

    ssh:pts/5 › door:1388380/desk/t1:claude                               # plain ssh: a door, a tile
    ssh:pts/5 › herdr:w1:p1 › door:1388380/desk/t1:claude                 # the door in a Herdr pane
    ssh:pts/5 › herdr:w1:p1 › door:1388380/drawer/drawer.agent:claude                   # the drawer's tab, attaching with hc attach when the persona is named

The nest says how the program was started, not what is true now: a tile moved to another layout keeps its
launch place, and the agent's Herdr pane keeps the door that made it while another door shows it.

`ep0ch where [--json]` checks it and says what is live. It only reads:

- **the door:** its pid is running, and its control socket (`EP0CH_CONTROL`) answers `peek`. `peek`, not
  `layout.get`: the same tiles, ids and focus, without an agent's act being announced on the person's
  screen each time an agent starts;
- **the tile:** the desk has a tile with that id (by name for a door older than tile ids), and this process
  descends from its program;
- **a Herdr pane:** `herdr pane list` has it (read-only), and whether it is focused;
- **an ssh layer:** its tty is still there;
- **the keys:** whether the person is typing in this tile, has it focused without typing, is on another tile,
  or is on another screen than the desk.

A named agent's process keeps the environment it was started with. `hc attach` is a viewer: `where` from
inside that process names the door only when the process itself has `EP0CH_CONTROL`. With no
`EP0CH_NEST` and no `EP0CH_CONTROL` it answers `not in a door`, with the ssh and Herdr layers the environment
shows. A door older than these fields is still read: what it can't check is `?`, never guessed.

    you are in: ssh:pts/5 › door:1388380/desk/t1:claude
      ✓ ssh   pts/5                           /dev/pts/5 is there
      ✓ door  pid 1388380 · desk · outline pie  running · its control socket answers
      ✓ tile  tile t1 claude                  on the desk · this process runs in it
    keys: the person is typing in this tile (t1 claude)

`--json` gives `{ inDoor, recorded, nest, layers: [{ kind, label, live, why }], door, keys, summary }`;
`summary` is one line for an agent's context (the Claude mod hands it to Claude at the start of a session).

`as` (or `EP0CH_AGENT` for the CLI) names the agent. It is shown on screen and recorded with what it writes.

**`recordedAs`: who a write was recorded as, one shape on every writing action** (PIE-1406): `{ author, actorId?, says }`.
`author` is `agent` or `user`, as stored; `actorId` is the id stored with it (none on a block the person made alone);
`says` is the door's words (`yours`, `an agent (<id>)'s`, `yours, naming <ids>`). `card.create`, `note.trash`,
`props.edit`, `image.size`, `edit.save`, `note.move`, `tile.type`, `agents.yolo`, `card.move`, a comment or reply sent,
`welcome.move`, `note.untrash` and the rest answer it, built by `recordedAnswer` from `recorded()` (the door's
`src/socket.ts`); each action's page lists it under `answer`. A run that wrote nothing (a card already in that lane)
answers none (PIE-1655).

### `subscribe`: the live feed

The connection stays open, and each change comes down it as one line: `{"event":{"type":…,"at":<ms>,…}}`.
Only what changed is sent, at most every 50ms (changes in between are coalesced into one diff). `types`
(optional) picks which kinds. A subscriber that stops reading is disconnected once 1 MB waits unread for it.
The door paints at most once a frame (16ms), however busy its terminal tiles are.

| Event | Fields | When |
|---|---|---|
| `hello` | `screen`, `state` (everything below, whole) | first, on subscribing |
| `focus.changed` | `tile`, `name`, `block` (the note it shows, the outline's row, the board's card), and for a terminal tile `file` and `typing` | the person's keys move, or what the focused tile shows changes |
| `viewport` | `tile`, `name`, `viewport` | what a tile has in view changes. A reader gives `block`, `title`, `first` and `last` (1-based note lines in view) and `top`, `room` and `total` (the body's scroll), `atEnd` (its last line is in view) and `past` (the blank rows under it, scrolled past the end, PIE-622). The outline gives `selected`. A terminal gives `file`, `running`, and for nvim `first` and `last` (lines in its window). A screen tile gives `selected` |
| `cursor` | `tile`, `name`, `cursor` | a reader's text selection (`selection`), nvim's cursor (`file`, `line`, `col`, `mode`), or a terminal's screen cursor (`screen: {x, y}`). A terminal's cursor is sent only for the focused tile |
| `layout.changed` | `layout`: `name`, `rev`, `rule`, `zoom`, `locked`, `tree` (splits with their `id`, `path` and `shares`, tab sets with their `id` and the tab `shown`, docks with their `id`, edge, `open` and `kid`, each container's `policy`, tiles with `tile` and `name`), `tiles` (each `tile`, `name`, `kind`, `rect`, `link`, `tabs`, `pinned` or `dock` with its `edge` and `container`, `source`, and for a terminal `cmd`, its nvim `socket` and `herdr`) | a split, move, tab, dock in or out, open or shut, resize, policy, lock, load |
| `marks.changed` | `marks`: each mark's `n`, `block` or `tile`+`line`, `reason`, `by`, `at`, `showing` | a mark set or dismissed |
| `screen` | `screen` | the door moved to another screen (the feed is the desk's) |

The feed is the desk's, and every view built on it (the brief, the pinned pages, Waiting). Other screens say
`screen` only.

## Reads

Tile addresses are door-wide ids (`t-<uuid>`). `tile=` and tile arguments resolve by the
grammar under "Naming tiles and splits": an id (or 8+ characters of it), then `role:<role>`,
`<slot>@<screen>` and `^`, then an unambiguous name, then a path: `<mount>/<tile>`, `../<tile>`,
`@drawer/<tile>` or `@<screen>/<tile>`. Ambiguous names report candidates and ids.
Names and paths are input and display; saved wires and tile sources keep ids, so
renaming or moving a tile between groups and the drawer keeps its connections.
Closing a target drops its wire and says so. Saved name-path wires are resolved
and rewritten as ids when the desks open; missing targets are reported and dropped.

`layout.get.tiles` includes the screen, drawer and every mount. Each row has its
`tile` (the stable id), `name`, and display `path`. `layers` groups those rows by
desk, with `screen`, `drawer`, `focus` and `zoom` (tile ids), and its local `tree`.
Top-level layout metadata describes the screen, regardless of the focused layer. `peek` includes this
same report as top-level `layout`. `Whereabouts.address` names the tile under the
person's keys, descending into mounts and the drawer; omitted `tile=` uses that
focused tile. A group's frame and menu address the group itself.
`peek`'s `person` (the whereabouts) also says who takes the person's next key (PIE-1438): `over` is the door's own
layer open over everything (`bar`, `probe`, or `menu` for a status-bar menu over the drawer), and `program` (`{ over }`)
means a terminal has their keys, with `over: true` when something open above it takes them first. Both are left out
when they don't apply.

| Action | Gives |
|---|---|
| `layout.get` | `rev` (below), `locked` and the screen's `policy`; the tile tree (`describeTree` by name): each split with its `id` (`s<n>`), `path` and each kid's `share`, each tab set with its `id` (`g<n>`), each dock with its `id` (`d<n>`), edge, `open` and its `kid` (at path `<dock's>.0`), each flow with its `id` (`f<n>`), `wide` (its wide column) and `held` (the columns held full), each container's `policy`, each tile with its door-wide `tile` (`t-<uuid>`) and `name`; and each tile's `tile`, `n` (its number on screen), `name`, `kind`, `rect`, `tabs`, `link` (`linkFrom: opensInto` when a container's policy gives it), `dock` (`open`, `shut`) with its `edge` and `container`, `cover` in a flow (`full`, `peek`, `spine`), the `policy` over it when it says anything (`locked` by whom, `draggable`, `droppable`, `resizable`, `accepts`), `source`, `showing`, and for a terminal its `cmd`, `file`, `pid`, screen `text`, `nvim.socket`, and `herdr` |
| `layout.policy tile=<tile>` (nothing to set) | each policy layer over the tile (the screen's, each container's, its kind's default), what applies (`effective`, with `by` naming the layer that said each field), and the containers' ids |
| `view.get` (`tile=<tile>` for one) | `focus`, and each tile's `viewport` and `cursor` as the feed gives them. For one terminal tile, also its `screen` text |
| `tile.info tile=<tile>` | one tile as `layout.get` gives it |
| `tile=<mount>/<tile>` on any action (PIE-651) | a tile inside a screen mounted in a tile (`tile.open kind=screen screen=board`, a part, a group): the action runs on that screen, as `act` there would; `expected=` is its revision (`layout.get`'s `mount.layout.rev`). `tile=<mount>/` names none (the mounted screen's own default) |
| `tile.menu tile=<tile>` | the tile's menu as data (PIE-492), `rows`: each `action` with the `args` and `tile` (its id) it would run with, its `label`, `group` (Tile, Note, Reader, Terminal, Board, an extension kind's name), `key` (a key name, the person's keycap) and, when it would be refused now, `refused` with why, checked for you as the actor. Nothing is drawn and the person's keys stay where they are; run a row with `act <action> tile=<tile> <args>`. The person's `tile.menu` opens it over their screen (`at=<col,row>`, else under the tile's `⋯`) |
| `marks.list` | every mark, and the tiles showing it |
| `layout.list` | the layouts that can be loaded, saved or built in |
| `screen.spec` | the screen shown as its spec (PIE-515): its name, title, layout as it opens (containers with policy, tiles by kind with their names and args), key map, hint, band and where opens land; the data a screen note holds |
| `actions` | everything the screen can do |
| `screen.list` | the menu's screens, every registered screen by name (`named`, with the argument its target fills) and the stack the person is on |

**Opening a screen.** `screen.open name=<name> [target=<target>]` opens any screen by name: a menu item (its key, label or
title) or a registered screen (`screen.list`'s `named`), on its target where it takes one (detail: a block id,
`((ref))` or `ep0ch://` URI; the board: a hub id). `ep0ch --screen <name> [<target>]` starts the door on it through the
same action (it is the one landing flag; `--board`, `--desk`, `--river`, `--brief` and `--welcome` are gone), and a
session attached with it opens it there. A screen someone registers is a valid name with no code change. An unknown
name is refused with the names there are.

Two reads need no door at all, only the outline: `ep0ch find <words>… [--lines|--json]` (the service's forgiving
ranker, as Goto, `/` and `((` rank; `--recent`, `--tree [<root id>]`) and `ep0ch show <id>… [--width <n>] [--ansi |
--cells | --source | --site]` (each note drawn by the note surface, as a reader draws it, live figures and `::links` answered;
a `{{this.owner}}` drawn as its value; `--source`, its text as written; `--site`, a line of JSON with the text and the
service's whole answer for its `{{ }}`: each placeholder's values or problem and nearest keys, its route and the notes it
was computed from, which is what `outline_read` returns as `site`). Both take `--ws` and `--machine`. `ep0ch find --query "<expression>"` (`--view
<id>`, `--under <id>`, `--ids`, `--json` for block records) lists what the outline says a query holds for, and `ep0ch
export` writes notes out as Markdown or JSON (PIE-534; the door README has the flags).
`ep0ch export --all --split --out garden --manifest` writes every live note in its ancestor tree, paging
selections without a cap. Each file has a `path:` breadcrumb and one-line property lists; the manifest names any
extension pages outside the selection. `ep0ch mirror garden` writes the same source files and follows the change
feed: edits replace files atomically, renames move them, and trash removes them. The manifest records `asOf` and
the last `sequence`; a restarted host reconnects and catches up. `--once` writes one pass and exits.

For text through MCP, use `outline_find({query: '\"amber moon\"'})` for ranked notes with matching source lines
and one line of context on either side; quoted phrases come first. Use `outline_grep({pattern: "amber.*moon",
flags: "i"})` for every matching line across the live outline, including its note ID, title and one-based line
number. There is no default cap: an optional `limit` returns `more` and `nextOffset`, passed back as `offset`.
Use `outline_query` for structure, properties and saved views. `outline_read` returns body, properties and link
IDs by default; `detail: true` includes field offsets and link spans for inspection. `outline_links` still gives
link objects when their kind, label or location matters.

An MCP client reads the same outline with no door either: `ep0ch mcp` (stdio, for a local harness) and `ep0ch mcp
serve --http` (the remote gateway, for claude.ai, behind Clerk OAuth) answer `outline_read`, `outline_threads`, `outline_find`,
`outline_links` and `resources/read` of `ep0ch://` URIs from one implementation, each outline gated by
`ep0ch mcp access` (`none` by default). Both write where an outline's access is `propose` or
`full` (stdio as `mcp:<client>` from the MCP `initialize`'s client name, with `EP0CH_MCP_PERSONAS`; the same tools for the same grant) (`outline_create`, `outline_patch`, `outline_comment`, `outline_reply`, `outline_resolve_thread`, `outline_set_property`: the Claude mod's operations, as
`mcp:<client>`); the gateway writes to another machine's outline straight to that machine's own host when it answers over the shared ssh forward (`source: "live"` with the `machine`; `list_outlines` gives each such outline's `route` and when it was last checked), else queues them until that machine pulls them (PIE-615, PIE-661); `outline_write_status` follows a queued write, `outline_read` shows the caller's own queued edits as `pending`, and `outline_query` runs the views' grammar or a saved view (PIE-648). The door
README's "Remote MCP gateway" has the setup.

Every note write tool takes optional `persona` on both transports. Use it when an agent other than the
connector's owner writes through it: `outline_comment({ ref: "PIE-123", outline: "garden", whole: true,
body: "Checked the seed trays.", persona: "loki" })`. The shared `PERSONA_PATTERN` is
`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`; a bad persona is refused with the pattern and an example.
A gateway write records `mcp:loki/claude.ai`, shown as `loki (claude.ai)`; stdio keeps its own
`<client>@<machine>` principal. The receipt's `by` names who it was recorded as, including queued writes
and Resource comments. Omission keeps the existing connection, session or `EP0CH_MCP_PERSONAS` mapping.
The optional label never changes the principal, outline access, or the named path's cap: a call through
`/gpty/mcp` stays capped by gpty's entries even with `persona: "loki"`. Pass the same persona to
`outline_write_status` when following that queued write. A normal `outline_read` includes pending writes
from every persona of the same principal and subject, so the agent can read its writes back. The same option is taken by every tool that
records an actor (`PERSONA_TOOLS` in `src/mcp-writes.ts`): the note writes, `outline_write_status`, `outline_snapshot`,
`script_run`, `share_start`, `share_revoke`, `loki_lease`, `artifact_upload_lease`, `outline_new` and `outline_archive`. Tools that record none
(the reads, `share_list`, `reader_view`, `artifact_put`) don't. The Claude mod fills it in for a Claude Code session's calls
through the claude.ai connector (PIE-1256).


## The shell: screens and lists

On every screen, before the screen's own actions: `screen.open name=<menu key, label or title>`,
`screen.back`, `screen.list` (what the menu opens and the stack the person is on). On the BBS lists (a
message list, Join, Last callers, File areas): `list.read` (rows numbered from 1, the lit one; moves nothing),
`list.select n=`, `list.open [n=]`. The menu's letters, `⏎` and clicks, and `q`, `j k`, `⏎` and clicks on
a list, run the same actions. On the menu or a list, the control socket's `open <id>` opens the note in a
message reader over it.

`screen.shell` (drop to shell: the menu's `!`, the desk's `^W !`) is listed with them but is the person's
only: an agent's is refused, since the shell would take their terminal. While the person is in it, the door
keeps running under it (its tiles, its control socket): `peek` says `suspended: "shell"`, screen moves are
refused, and the shell's programs see `EP0CH_IN_DOOR=1`, `EP0CH_CONTROL` and an `EP0CH_NEST` ending in
`shell:<door pid>` (`ep0ch where` checks that layer).

These change what the person looks at, so an agent's is a visible, attributed move made only while they're idle:

- refused while the top screen holds their keys (an edit, a comment, the property panel, a terminal tile
  they're typing in, a filter or palette being typed, a choice open: each screen's `holdsKeys`, on the
  message reader, the desk and its views, the board, the river and the showcase), and within 2s of their last key or click (`SHELL_IDLE_MS`), so a key in flight never
  lands on a screen they didn't choose; the refusal says why, and the agent tries again later;
- said on the status bar ("an agent (<id>) · opened board stats · q goes back"); the screen is pushed over
  theirs, so `q` brings them back where they were; a screen that starts programs or keeps a layout (the
  desk, the board, the river, the brief, Waiting, the welcome, the showcase) is refused when it's already on
  the stack (`screen.back` gets there);
- never Goodbye: `screen.open name=G` is refused, and `screen.back` on the main menu is refused (the person's
  `Esc` there only says "nothing to close · G logs off"; their `q` there is the Quay, as it always was).

**Esc closes; it never leaves.** The person's `Esc` closes the innermost temporary thing, one per press: first what
holds their keys (a picker or menu: the tile menu `⋯`, a search, a layout or board picker; the ^W panel, `? more`; a
pending chord, `^W`; link mode, `alt+l`; a filter being typed; an edit, at once with nothing typed, with a second `Esc`
when unsaved, PIE-475), then the drawer when it's up and they're out of it (`host.toggle`), then what's lit in their tile
(a link, a selection), then the screen's own (a zoom, a dock, the keys back home). A float keeps the keys (PIE-1418).
With nothing left it does nothing and says so on the status bar: `nothing to close · q leaves` (in a float, `x closes
the float`) (the menu's says `G
logs off`). It never pops a screen and never logs off: leaving is `q` (`screen.back`), quitting `G` or `ctrl+c`. Each
step is an action an agent runs by name (`host.toggle open=false`, `tile.slide open=false`, `tile.zoom on=false`,
`tile.focus`, `element.select n=0`, `select.clear`, `edit.close`), so nothing here needs `Esc` sent as a key. In the
showcase, `Esc` in a section's stage with nothing left hands the keys back to the index (`section.leave`); in a screen
shown in a tile (the board on the desk), it goes on to the desk's own steps.

    ep0ch act screen.open name=J --as claude-7
    ep0ch act list.read --as claude-7
    ep0ch act list.open n=3 --as claude-7

### Templates (PIE-533 S4)

Two actions on every screen and one in a reader. `template.stamp` writes a template out as a new note: `of=` the template
(`[[page]]`, `((id))`, a Work ID, or `type:meeting`, the note that says `[template-for::meeting]`), `as=new` (the only
placement until `place()`; `into=` is refused with that said), `parent=` (default the top of the Inbox), `title=`,
`for=<query>` (once per match, each `props.for`; a match already stamped from this template is skipped), `freeze=all`, and
`with='{"prop":"value"}'` for the template's props. The service fills `props`, `self` and `now`, leaves `this`, `parent` and
bare keys as `{{ }}`, checks the props before writing anything (an unknown one says the nearest, a needed one left out says
the call that works) and records the note as the agent; the answer lists `stamped` (`id`, `title`, `parentId`), `skipped`,
`warnings` and `said`. The person's asks in the power bar for the template and for what it needs, and opens the first note.
`use.fill [line=N] with='{"prop":"value"}'` (in a reader) writes the props a `::use` is missing onto its line, through the
note's save, checked against the line as drawn; `use.undo` (ctrl+z) puts it back. Neither takes the person's focus.

### New notes and pages (PIE-544)

Also on every screen: `note.new` (the person's `ctrl+n`, the menu's `+`). The service makes the note where its
placement rule puts it (`notes.create`): an agent's goes under `near=<id>` when it names one, else to the top of
the Inbox (`inbox=true` says so outright); it is never placed by the person's reader. A `near=` that doesn't
resolve (gone, in the trash, a system note) is refused, nothing made, the refusal naming the `inbox=true` command;
only the person's own reader note falls back to the Inbox. It is written as the agent
(`author: agent` and its id), opens nothing, and is said on the status bar ("an agent (<id>) · made a new note
“…” in the Inbox"). The answer has the note's `id`, `parentId`, `rule` (`near` or `inbox`) and `said`. With
`opens=float` (or `tab`) it is also shown to the person there (PIE-591), in a tile of its own that never takes their
keys; the answer's `tile` addresses it and `name` labels it. The person's own `ctrl+n` floats by default (`note.opens`, the screen spec's
`newNote`); `peek`'s `floats` mark those with `newNote: true` and `writing` while their edit is open. On the board's
lanes the person's `ctrl+n` is `card.new` (the lane's composer); an agent writes a card with `card.create`.

`page.create address=<name>` (a note action, in any reader) makes the page a `[[name]]` points at when nothing
does yet: `name [page::name]`, where new notes go, through the service's `pages.follow`; a page already there is
answered, not made again. An agent's opens nothing. Following a missing `[[page]]` (`link.follow`) never makes it,
for anyone: an agent's is refused, the refusal naming `page.create`, the person is offered it and makes it with a second ⏎ or click.

A first line of only `[page::x]` is titled `x` on the writes the service is given (`create`, `update`,
`notes.create`, `capture.create`, an `edit.text` save), so an agent's text gets the same title as the person's.

    ep0ch act note.new text="Ask about the seed swap" --as claude-7
    ep0ch act note.new near=<block id> text="[page::2026-09-30]" --as claude-7
    ep0ch act page.create address="Seed swap ledger" --as claude-7

With no door open, `ep0ch new "<text>" --as <id> [--near <id>] [--ws <name>] [--json]` makes the same call
(`notes.create`) from a shell.

### The drawer: the host layer (PIE-498, PIE-513)

Also on every screen but the logon: your drawer, the host layer's. Its tabs are tiles that belong to the App,
not to a screen, on a desk of their own. Every agent in it is an ordinary terminal tab with role `agent` (PIE-1331):
the first pull of a drawer never used opens one running the last pick (`EP0CH_DAILY_AGENT`, else the session's pick,
else a shell), and `host.agent` opens another. Any tile can join it and leave it whole, an agent tab too. A screen left with terminals still
running in it puts them in the drawer (`shell went into your drawer · alt+a shows it`) instead of refusing. It's pulled up from the status bar's chip (`▲ claude`,
`▲ shell +2`) over (or beside) whatever screen is shown, as that screen's policy says (`host`: `over`, `beside`,
`none`). `peek` gives its state as `drawer` (`open`, `entered`, `share`, `host`, `rect`, `state`, `openedBy`,
the shown tab's `terminal`, `runs` (what a new agent tab runs, its folder and why), and `tiles`: each tab's `name`, `id`,
`kind`, `title`, `shown`, and a terminal's `pid`).

| Action | Args | Keys, mouse | Agent rules |
|---|---|---|---|
| `tile.drawer` | `tile`; `on` (true: into the drawer; false: out of it; left out, whichever it isn't); `to`, `where` (on=false: beside which tile of the screen shown, and where: left, right, up, down, tabs, edge-*) | `^W a` (on a screen: in; in the drawer: out); `^W A` on a screen (the drawer's tab shown comes here); drag a title onto the chip or the open drawer; `a` while dragging a tile; drag a drawer tab's title out onto the screen | the tile moves whole: a terminal's program keeps running (the same pid), a reader keeps its note, history and draft. An agent's tab goes in behind the one shown, the drawer and the person's keys stay as they were; never the tile the person types in or has; refused where the layout keeps the tile (locked, draggable off, a lane). An agent tab leaves the same way, its program running on; nothing holds its place. `tile=` names a tile of the screen shown; a request naming a tile only the drawer has goes to the drawer (`tile.drawer on=false tile=kettle`, `tile.type tile=kettle`, a note action in a reader in the drawer) |

| Action | Args | Keys, mouse | Agent rules |
|---|---|---|---|
| `host.agent` | `name` (an agent installed here, or `shell`), `default` (for every outline, not only this session), `in` (the folder it starts in, saved with it) | the person's picker, "a new agent tab" (alt+click or a right-click on the chip; offered on the drawer's first pull; the power bar names it), ⏎ in it | no name: an agent gets the list (`agents`, `now`, `from`), the person the picker. Starts it in a new agent tab (inside the person's login shell), the person's shown with their keys in it, an agent's behind the tab shown; ends nothing (PIE-1331). Saved for the outline's session as what the next new agent tab runs; `EP0CH_DAILY_AGENT` still overrides it. Said on screen |
| `host.shell` | | `alt+s` | a new shell (`$SHELL`, the drawer's folder) as a drawer tab: the person's is shown and takes their keys; an agent's opens behind the tab shown |
| `host.toggle` | `open` (true, false; left out, it toggles) | `alt+a`, a click on the chip; `Esc` (after `ctrl+]`) puts it away | pulling it up is a move of the person's screen: refused while they're typing (in the drawer too) and within 2s of their last key, as `screen.open` is; said on the status bar and in the drawer's title. Never enters it: their keys stay where they were. Refused to put it away while they're in it |
| `host.size` | `share` (0.2 to 0.9 of the rows above the status bar) | drag its top edge; `alt+A` steps 40, 50, 60, 75% | refused while they're in it |
| `agent.type` | `text` (`\n` ⏎, `\e` Esc) | the person types in the drawer | to the agent tab used last (`drawer.agent`; `tile.type tile=<id>` types into any one). Refused while the person types in it, and while it isn't running; said on the status bar |
| `agent.knows` | | the chip says it: `· door tools`, `· started before update ⟳`, `· no door tools ⟳` | read-only: the agent process's own environment and start time against the installed Claude mod (`current`, `stale`, `no-door`, `unknown`, with why) |
| `agent.restart` | | a click on the chip's `⟳`; `alt+R` | the agent tab used last: its process alone is asked to exit (SIGTERM, SIGKILL after 8s) and the same command runs again, keeping the conversation (a named hc agent is left running; its tile looks again and attaches). Refused while the person types in the drawer, or within 10s of their last key in the agent; said on the status bar |
| `agent.lift` | `on`, `reach` (`column`, the default, or `full`), `drawer` (`true` brings a folded or put-away drawer up with the lift) | `✦a`; a status-bar button (`::button{label="▲ lift" act="agent.lift"}`) | a **preset** (`preset()` in `src/surface/actions.ts`): `tile.zoom reach=column` on the agent tab you're using (`Drawer.liftPick`): the one lifted (so again drops it), else the one you last typed in or clicked (an agent started from `alt+g` counts; `role:agent`, alias `drawer.agent`). Its steps first: a folded or put-away drawer stays as it is (the lift is `tile.zoom`'s alone, as `tile.zoom tile=role:agent reach=column` is), unless `drawer=true` brings it up as `alt+a` does and goes into it. The person's lift takes their keys and clicks into the lifted tile, the drawer down too (`host.enter` goes into a lifted tile of the drawer where it is, as a click in it does: a `then` step after the zoom, PIE-1359), until it drops, when they're the screen's again; an agent tab on a screen that isn't shown comes into the drawer; with none open, a new one opens running the last pick. A tab behind another comes to the front of its tabs as it lifts. After a handover the drawer's saved tabs answer from the first ask, drawn or not, their kept programs reattached (PIE-1342). Again, or `on=false`, drops it. An agent's is refused while the person types in the drawer, and never replaces the person's lift |

A door-owned agent tab's program is told its own tile's id (`EP0CH_TILE_ID=t-…`) and `EP0CH_TILE=claude` (`shell` for a shell), as any terminal's is; its nest layer is `door:<pid>/drawer/<tile id>:claude`.
`ep0ch where` names the drawer as the tile (`the drawer`), and says when the person is typing in it; a
terminal put in from a screen keeps the `EP0CH_TILE_ID` it started with, and `where` finds it in the drawer by its
program. A program that names its tile (`from=$EP0CH_TILE_ID`, or `from=$EP0CH_TILE`) is found by what it was told when no tile has
that name, so an open from an agent tab's program (told `shell` or `claude`) lands where that
tile's `open` wire points, wherever the tile is now.

A named hc agent has its own outline and persona, independent of any viewer's control socket or tile id. Its tab runs `hc attach`; `named.attach tile=<name>` looks again, `named.start tile=<name>` starts or reuses that persona, and `named.shell tile=<name>` opens a login shell here. The missing/ended card offers the latter two as click rows (Enter and s); r attaches again. Status comes from hc's events. A second door on the same client watches without sending input or resizing. Exiting a door leaves the named process running.

An agent can put its own tile in the drawer: `ep0ch where --json` names it (`door.tile.id`, found by its program's pid
even after it moved, so not the `EP0CH_TILE_ID` it started with), then `ep0ch act tile.drawer tile=<that id> --as <you>`
(refused, with why, while the person is typing in it: they put it in themselves with `ctrl+]` then `^W a`). A tile in
the drawer has an id `k<n>`, never a screen tile's `t<n>`. A preview that follows a tile (`source=tile:tree`) follows that very tile, by
its identity (ADR 0001), into the drawer and back. In the drawer a tile's keys work as on a screen, `^W P` (the policy
panel) too.

### The power bar (PIE-656)

The person's palette over every screen (`ctrl+k`): tiles on every screen and in the drawer (indented as each layout
tree), notes (the service's one search), actions (the focused tile's menu, then every action needing no argument; an action line typed or pasted with
its arguments, `tile.open kind=query query="#seeds"` as `act` takes it, is a row of its own, first in the main list and in every scope but `?ask`, refused with the reason when its
arguments don't fit),
what changed, screens, and an extension's bar sources (`extensions.bar`). An agent reads and picks with a bar of its
own; it never touches the person's.

| Action | Args | Keys, mouse | Agent rules |
|---|---|---|---|
| `bar.open` | `query`, `scope` (`tiles` `notes` `actions` `recent` `screens`, an extension's `ext.<id>.<source>`, or a prefix) | `ctrl+k`, `cmd+k`, a click on the status bar's `^K`; `/` and a river column's `g` (the notes scope) | an agent's answers the rows (`n`, `source`, `key`, `label`, `detail`, `depth`, `group`, `keycap`, `refused`) and the scopes, and opens nothing |
| `bar.pick` | `n`, `alt`; an agent's `query`, `scope` | `⏎`, a double click; `alt+⏎`, an alt- or ctrl-click | an agent's lists for itself and picks as itself, through the row's own path (`tile.focus`, `open`, the action, `extensions.act`, a copy returned): a tile on a screen not shown is refused, a note lands where an agent's opens land |
| `bar.form` | `op` (`open` `focus` `set` `clear` `back` `copy` `run`), `action` or `line` (op=open), `field`, `value` | `⏎` on an action that takes arguments; in the form `⏎`, `alt+⏎`, `shift+tab`, backspace on an empty line, a click on a field or the act line | an agent's `op=open` answers the fields (name, about, `kind`, `choices`, `default`, `required`, `selector` for `tile=`, the value its `line=` gave) and the examples, and opens nothing; the other ops are the person's form (refused): run the action itself |
| `bar.close` | | `esc`, a click outside | the person's only |

`peek` has `bar` (scope, query, selected, rows, and `form`: its action, fields, focus and act line, PIE-1031) while the person's is open; the person is busy then, so an agent's move
of their screen waits.

### Program status: what waits on the person (PIE-614)

A terminal tile reads what its program reports with OSC 7501 (the Program Status Protocol: working, blocked with a
kind, done, error; outline-core's `program-status.ts`). `peek` gives each terminal's records as `status` (`id`,
`state`, `kind`, `progress`, `app`, `title`, `msg`), and the live feed carries them in its viewport. An agent running
in a tile can report its own the same way (the Claude mod does for Claude: `hooks/claude-status.ts`); the tile answers
the feature query (`OSC 7501 ; ?`) and its terminfo has `Pst`.

**Which tile am I in** (PIE-1306): a program asks its terminal `OSC 7501 ; ?tile`, and a terminal tile answers on the
program's input with `OSC 7501 ; ?tile=<t-uuid>` (the tile registry's id, the one `open from=` takes). It is in the pty
stream, so it reaches a program ssh'd into another machine from the tile, where `EP0CH_TILE_ID` never arrives (not
one inside tmux there: tmux answers a query itself). Send primary device attributes (`CSI c`) after it: a terminal that isn't a door's tile
answers only those. The outliner's `door-open` asks it when given no `--from` and stdin is a terminal
(`tileFromTerminal`, `program-status-emit.ts`). A program that can't read its input writes `OSC 7501 ; ?mark=<token>`
instead and asks `host.tileOf mark=<token>` over the control socket.

| Action | Args | Keys, mouse | Agent rules |
|---|---|---|---|
| `status.list` | | the status bar's count, the waiting-on-you tab | read-only: every blocked, failed and unseen done record across the screen's terminals and the drawer's, most urgent first, each with `n`, `tile`, `name` and since when |
| `agents.list` | | the agent panel (`alt+g`) | read-only: every agent session the door holds (PIE-737): `id` (`<program>:<folder>`), `program`, `folder`, `persona`, `config`, `how` (started, an agent tab the drawer opened, found running in a terminal tile, `kept`: a program the terminal host keeps with no tile), `state` (working, waiting, idle, done, failed) and where it's `shown` (your drawer, a screen and tile, or `no tile` with its `key` and when it last wrote: `agents.go`, `agents.drawer`, `agents.dock` and `agent.start` put it back in a tile, the same process, PIE-1432). `peek` gives the same under `drawer.sessions` |
| `agents.open` | | `alt+g` | the agent panel as a tab in the drawer: the person's pulls the drawer up and goes to it; an agent's opens it behind the tab shown |
| `agent.start` | `program` (an agent config in the outline, `[agent-config::<name>]`, or an agent installed here), `in` (the folder), `persona`, `args`, `fresh` | `n` in the panel; `ep0ch agent [--program] [--in] [--persona] [--new]` from any folder | starts a session as a tab in the drawer, continuing the program's last conversation in that folder, or attaches the one of that program running in that folder. An agent's (and `ep0ch agent`'s) starts it behind the tab shown and never moves the person's keys; attaching moves nothing of theirs. Said on screen |
| `agents.new` | `program`, `in` | `n` in the panel | the person's picks the program, then the folder; an agent's is `agent.start` |
| `agents.go` | `session` (id, `program:folder`, a tile, or n from 1) | ⏎ or a click on a row | the person's only: going takes their keys |
| `agents.drawer` | `session` | `a` on a row | pulls it into the drawer from the screen it's on: the same process; an agent's adds it behind the tab shown. Said on screen |
| `agents.dock` | `session` | `d` on a row | docks it on the screen shown, from the drawer or another screen: the same process. Refused while it has the person's keys. Said on screen |
| `host.tileOf` | `mark`, `pid` or `port` | `ep0ch act host.tileOf mark=<token>` | read-only (PIE-1043, PIE-1306): the terminal tile, the drawer's or the screen's, a process is drawn in, as `{tile, name, by}` (tile null when none): `mark` finds the tile whose program wrote `OSC 7501 ; ?mark=<token>` to its terminal (over ssh; from inside tmux wrapped in its passthrough, `ESC P tmux; …`, which needs `allow-passthrough on`), waited for up to 400ms: a program that can't read its own input, such as Claude Code, writes it, then asks; `pid` finds the tile whose program is that process or its ancestor; `port` the tile whose program or a descendant holds a TCP connection with that local port (the ssh client in the tile, for a Claude over ssh: the client port is the second field of its `SSH_CONNECTION`). Says nothing on screen. The Claude mod asks it so a pressed reference opens where that tile's opens go |
| `host.waiting` | | `alt+w`, a click on the status bar's `◆1 ✓2 on you` | the waiting-on-you list as a tab in the drawer: the person's pulls the drawer up and goes to it; an agent's opens it behind the tab shown |
| `changes.open` | | `alt+o`, a click on the status bar's `+N new` | the what-changed list as a tab in the drawer: the person's pulls the drawer up, goes to it and marks what it holds seen; an agent's opens it behind the tab shown and marks nothing |
| `changes.list` | | the status bar's `+N new`, the what-changed tab | read-only: each note others changed since the person looked (id, title, who, kind, when, seen), newest first; never marks anything seen |
| `changes.pick` | `n` or `id` | `j` `k`, the wheel, a click, in the list | refused while the person is typing there |
| `changes.go` | `n` or `id`, `fresh` | `⏎`, a double click; `alt+⏎`, an alt-click | opens the row's note where opens land (in the drawer: on the screen shown, as its details open); an agent's never takes the person's focus |
| `changes.diff` | `n` or `id` | `d` | the change under a row (the note's earlier text against the new); an agent's returns the lines and leaves the person's rows alone |
| `changes.seen` | | `x` | the person's only: marks the list seen and keeps the position |
| `status.pick` | `n` or `tile` | `j` `k`, the wheel, in the list | refused while the person is typing there |
| `status.go` | `n` or `tile` | `⏎`, a click on a row | the person's only: it takes their keys to that terminal (an agent answers a program with `tile.type`) |
| `held.open` | `n` (its row in the list, as `peek` numbers it: the terminals first, then the rows with `kind: held`) or `id`; left out, the selected row | `⏎`, a click on a held row | opens the note a request held for a person's `R` is in (an `@name` line that tripped a loop guard; the service lists them, `agents.held`); sends nothing |
| `held.send` | `n` or `id` | `R`, a click on a held row's `[R send]` | sends a held request: its agent is asked now, as the person who pressed it (the line's own `R`). The person's alone: an agent's is refused, on the person's press too (`personAlways`) |
| `status.seen` | `n` or `tile` | `x` | the person's only: seen is theirs, so an agent never clears a done they haven't seen (nor does `peek` or `subscribe`). Its done and failed records go; blocked ones stay until the program says otherwise |

## What an agent may do to each tile (PIE-639)

The person sets, tile by tile, what an agent may do. Three levels, one word each:

| Level | An agent may | It may not |
|---|---|---|
| `free` (the default) | open notes in the tile, navigate it, split it, close it, retarget it | |
| `edit` (`✎ agents: edit only`) | edit the note the tile shows: patch, comment, set properties (the `draft` actions), read it, mark it | navigate the tile to another note, close it, retarget it (`tile.link`), move, swap, float, dock, fold or zoom it, put another tile into its tabs, or have its opens land in it; its own new tiles go elsewhere |
| `off` (`⊘ agents: hands off`) | read the tile through `peek` and the read actions | take any action on it or its note |

A screen has a default (`layout.policy node=screen agents=edit`; a container has one too, `node=s2 agents=off`) and a
tile has its own, which wins: "yolo the screen, except this one thing" is the screen `free` and one tile `edit`.
`tile.agent policy=edit tile=detail2` sets a tile's own (`inherit` takes it away, so its container's and the screen's say
again). By key `^W g` cycles the focused tile (free, edit, off); by mouse a click on the chip on the tile's frame does the
same, and the tile's `⋯` menu has the row ("what agents may do here"); the screen's default is a row in `^W P`. It is
saved with the layout (a tile's `agents` in its saved spec, the default in the screen's policy).

Read the limits before acting:

- `peek`: each tile's `agents` and `agentsBy` (`tile`, `screen` or a container's id) when it is limited, `agentLimits` and
  `agentsDefault` at the top;
- `layout.get`: the screen's `policy.agents`, and `agents` on each limited tile; `view.get` and `view.subscribe` carry the same;
- `ep0ch where`: `door.agents` (the default and each limited tile) and `door.tile.agents` for the tile you run in, and a
  line `agents may: …` in its text.

It is enforced for agents only, in the places that already hold the person's rules: the layout module (every shape
operation that would move, close, swap, float, dock, fold, zoom, retarget or tab-into a limited tile, and a layout load
over a screen that has one) and the dispatcher's actor rule (any action that runs in a limited tile: `edit` lets the
`draft` and `nothing` touches through, `off` only the safe reads). An open that names no tile skips limited tiles:
a limited reader keeps its note, and an open into a container picks or makes another tile.
A refusal names the policy and the person's command:

```
detail2 is edit only for agents: open is refused · patching, commenting and setting properties on its note are allowed; its own new tiles go elsewhere · the person's command: ^W g, its ⋯ menu or a click on its chip, or tile.agent policy=free tile=detail2
```

A container operation checks every tile it reaches: sliding a dock shut hides the tiles in it, switching tabs hides the
one shown, docking a split takes all its tiles; evening out the layout or resizing a border moves a `off` tile's edges
(an `edit` tile may be resized). An agent cannot loosen or clear a default either: `layout.policy agents=free` on a screen
or container that limits its tiles is refused with the same command. `tile.agent` is the one action whose own rule decides
(`ownGate`): the layout module lets an agent tighten a limited tile and refuses it loosening one.

The person's own keys, clicks and actions are never limited. The lock (`layout.lock`: the hint row's chip, the power bar's row) is a different rule: it fixes a layout's (the screen's, your drawer's)
shape for everyone, the person included, and leaves contents live; an agent policy limits only agents, tile by tile, and
leaves the shape alone for the person. They combine: a locked screen with an `edit` tile refuses an agent twice, and the
person's own changes to the shape only by the lock. The limit is the door's: an agent that writes the note through the
outline service (not a door action) is not held by it.

## Naming tiles and splits (PIE-491)

Two actors (the person and an agent, or two agents) change the layout at once, so a name must mean the same
thing after someone else's change.

- **Ids.** Every split (`s4`), tab set (`g2`) and tile (`t-<uuid>`) has an id, in `layout.get` and the feed. It
  stays with its split, tab set or tile through moves, tabs, resizes and saves (`desk.json` and
  screen notes keep them, so a restarted door gives the same ones), and is never given to another:
  tiles get door-wide UUIDs, while containers keep desk-local counters. Restoring a session keeps tile ids;
  copying a live saved arrangement gives the copy fresh ids and remaps its references. A split
  that's gone (its tiles moved or closed) is refused by id, never swapped for another.
- **Names.** A tile's name starts with a letter, then letters, digits, `.`, `-` or `_`, at most 40 (`middle`,
  `claude`, `reader2`), and isn't shaped like an id (`t`, `s` or `g`, then digits). So a name is never a number,
  never an id, and never holds the `:` of a `tile:<name>` source. `tile.open name=1` and `name=s2` are refused.
  (Ids have no sigil because the CLI reads a value starting with `@` from a file.) A layout saved before this
  rule with a tile named `2` (or `t2`, or any name the rule refuses, such as one with a space) loads with that
  tile renamed to its kind (`detail`, or `detail2` when taken), and its links, sources and focus follow. A
  `desk.json` saved from the `daily` layout before ids gets the
  links that layout has gained since (the now tile's, to `middle`), on tiles that have none. The old daily agent
  tile is left out: the agent is the host layer's.
- **Numbers.** `#3` (or `3`) is the tile numbered 3 on screen, where it is now.
- **Five kinds of address, one resolver** (PIE-1286, `src/desk/tile-address.ts`; ui-router's named views). What `tile=`
  takes beyond the screen asking is decided in one place, in this order, and a name is last and never an identity:
  `t-<uuid>` (this exact tile; 8+ characters after `t-` name it when they are unique, else the refusal lists the ids),
  `role:<role>[@<layer or screen>]` (a tile of this kind wherever it is: a role is set on the tile when it is made, kept with
  its id in the saved layout, so a restart, a session handover or a restore keeps it; an agent tab is `role:agent`
  (of several, the one the person used last), a reader `role:reader`, a kind's default is its name; `drawer.agent` is
  the alias of `role:agent`),
  `<slot>@<screen>` (the place, whatever fills it now: a spec's tile name, where opens land `detail`, a columns key, on a
  screen shown or mounted), `^` / `^^` (the tile that opened the one with your keys, or the one before it; each tile
  records its opener) and a name. Nothing matching is refused with why and what to type (`no tile has the role x; roles
  here: agent, reader`, `no screen x is on show or mounted here`); it never acts on the tile in focus instead. A key,
  a click or a menu row addresses its tile by `t-<uuid>` through the same path (`Desk.run`, the hyper chords, the ^W
  chords), so pointing and naming can't drift apart: `test/parity.ts` presses every key and click, and for each targeted
  action it ran alone, presses the key again on a fresh build with only its request's tile said as the act string says it,
  `tile=t-<uuid>` and `tile=role:<role>` (`rewriteRequests`, resolved as an `act` is): it must reach the same tile, say the
  same and leave the screen as the key did. The key's own gesture (the pointer, the row a click lights) and arguments are
  the same both times, so only the address differs. `tile.rename` (`^W n`) changes a name and title, never a role.
- **`tile=<tile>`** (`parseActArgs` and the control socket read it) takes a
  name, an id, a number, an alias (a place: the board's `detail`, `float`, `lanes`),
  `focused`, or a block id (the tile showing that note: the agent's own draft of it first, then one on screen
  holding an edit, one on screen, one off screen holding an edit, then a list selecting it; the focused tile
  wins a tie). One grammar on every screen, read once by the screen's dispatcher (PIE-514): the desk, the board,
  the river, the brief, the welcome, the showcase and the message reader all name their tiles through it, and an
  action's tile-valued argument (`layout.move to=`, `tile.link to=`) takes the same words. Answers name the tile
  by its name, not its place.
- **The revision.** `layout.get` gives `rev`, a number that changes whenever the tree's shape does: a split,
  tab set or tile added, taken away or moved. A resize or showing another tab doesn't change it. It only goes
  up, and never repeats across a restart (it starts from the clock, or from the one `desk.json` saved), so an
  agent that outlives the door (the Herdr agent) is refused, not misled, after one. Any desk
  action takes `expected=<rev>`; if the layout changed since, it's refused and nothing is done ("the layout
  changed since revision 7 …"). Pass it whenever you name something by place: a `path`, or a `#number`.
- **Screens are specs on the desk** (PIE-515): every tile has a name and every desk command works on each. The
  welcome's tiles are `welcome` (the list), `detail`, `backlinks` and `preview`; the brief is one tile, `brief`;
  Waiting is `waiting` beside `reader`; a pinned page is `pinned`. A screen's own actions are its tiles' kind's
  (`welcome.select`, `brief.step`, `waiting.pick`, `waiting.reload`): `act` finds the one tile of that kind, and the answer names
  it (`tile: "welcome"`). `peek`'s `kind` is the screen's name.
- **The board is a screen spec on the desk** (PIE-511, PIE-515): every tile has a name and every desk command works there.
  Its readers are `preview`, `detail1`, `detail2`…: a detail keeps its name while it lives, whatever closes
  around it, so after `detail1` closes the other is still `detail2`, and floated (`tile.float`, `o`) it keeps it
  too. Its lanes are query tiles named by their lane (`Queued`, `Waiting-on`), in a columns container
  (`layout.get` says `columns: hub:<id>`) filled from the hub's views. The outline dock holds `tree` over
  `tree-preview`, the backlinks dock `backlinks` beside `backlinks-preview`. Places work too:
  `tile=detail` (the one ⏎ opens into), `tile=float` (the top float), `tile=lanes` (the lane the cursor
  is in), and for a note action `tile=tree` and `tile=backlinks` are the docks' previews. The outline dock is
  `tile.slide` and `tile.dock` on `tile=tree` (the older `outline` action is gone); `backlinks` is the backlinks
  tile's own action. `peek` on the board is the desk's peek: `focus` (`lanes`, or the tile), `details`, `floats`,
  `readers`, `collapsedReaders`, the lanes' model (`hub`, `lanes`, `composer`, `steps`, `mover`, …), `outline` (the
  outline dock: `open`, `pinned`, `side`, `rows`) and `backlinks`; `tree` is the layout, by tile name.
- **The river is a screen spec on the desk** (PIE-515): its columns are `river.column` tiles in a flow, named as
  any tile (`library`, then `column`, `column2`…; the older `r7`, `3` and `3.2` are gone). `open id= from=<column>`
  opens a note in the column after it (`fresh=true`: a new one even when a column has the note); an `open` naming
  no tile lands after the column with the person's keys. Its own actions are the column kind's (`column.select`,
  `column.replies`, `column.scroll`, `column.filter`, `column.tag`, `column.split`, `column.copy`; `replies`,
  `filter`, `tag`, `split`, `copy` still answer); the layout's are the desk's (`tile.widen`, alias `widen`;
  `tile.hold` (`p`: held full; before PIE-498 it was `tile.dock`, which now docks a tile to an edge); `tile.close`; `tile.travel dir=back|forward`, the person's). The old `jump` is `search`
  then `open`.

    ep0ch act layout.get                                  # rev 12; the right column is split s5
    ep0ch act layout.resize split=s5 border=0 share=0.3   # the same split, whatever moved since
    ep0ch act layout.resize path=2 border=0 share=0.3 expected=12   # refused if the layout changed

## What an action touches (PIE-514)

Every action says what it touches, and the dispatcher checks it once, the same way for a key, a click and `act`.
`ep0ch actions` prints it under each action (`touches tile · replay safe`).

| Touches | An agent's is refused when | Examples |
|---|---|---|
| `nothing` | never (it reads, or answers, or acts out of the person's sight) | `layout.get`, `view.get`, `open` naming no tile, `block.mark`, `search` |
| `tile` | the tile it runs in has the person's keys; or, for an action that says `while: typing`, only while they type in it | `view.scrollTo` (typing), `link.select`, `link.follow`, `element.open`, `up`, `back`, `props.follow`, `threads`, `resolve`, `open tile=<reader>`, a river column's `column.select` and `column.scroll`, `tile.restart` (typing) |
| `shape` | the layout engine says so (`ctx.person` from the same query): never the tile they type in (moved, floated, docked, or resized: a border, a split's shares, a grow or `layout.even` that would change its size), never their tab hidden, never their focus floated or closed; a change that would move their keys (shutting the dock they're in, loading a layout) waits as a `screen` touch does. The river's columns are a flow on it (PIE-515): `tile.widen`, `tile.hold` and `column.split` never move their keys | `layout.move`, `tile.open`, `tile.close`, `tile.dock`, `tile.float`, `tile.slide` |
| `draft` | the draft session's rule (`draftRule` in `src/draft-session.ts`): not a draft the person opened or typed in, not a note they have open in a draft. `edit.text` (`draft: replace`) and `comment.write` (`draft: text`) replace only an edit or comment the agent opened, and never while the person types in that tile; `complete insert=` (`draft: type`) puts a candidate in only at the cursor of a draft the agent opened and alone typed in. An invitation (the person's `@name` line) is the one way into theirs | `edit.text`, `comment.write`, `complete insert=`, `edit.save`, `comment.send`, `task.status` |
| `screen` | the person is away (not logged on, or in the door's shell or editor), busy (typing anywhere), or touched a key or the mouse within the last 2s (`SHELL_IDLE_MS`) | `screen.open`, `tile.focus`, `marks.next`, `brief.step`, `board.hub id=`, `host.toggle open=true` |

An action may say its touches depend on its arguments, or on whether the request named a tile (`board.hub` with
`id=` touches the screen, without it nothing; the desk's `open` with `tile=<reader>` touches that tile). An agent
never names the reader with the person's keys: `open tile=…` there is refused, its way named. An open naming no tile lands where opens land (the tile's link, the readers row, a reader that follows), which can be the note the person is reading: said on screen, never their keys, never a reader they're typing in.
A place word (`tile=detail`, `new-detail`, `float` on the board) is a place, not a reader: it is where opens land too,
and behaves as an open naming no tile. An action that is the person's own (`tile.enter`, `select.mode`, `screen.shell`) is refused to every
agent with the way an agent does it instead. Each action also says whether replaying it is `safe` (the same
answer again, nothing written twice) or `ask` (it writes, starts something, opens something outside the door, or
is kept for the next start: `link.follow`, `props.follow`, `tree.pick`, `theme.set`, `theme.cycle`): for PIE-418's replay.

Where the person is comes from one query, `App.person()`: the screen shown, which tile has their focus, which
tile they're typing in (a desk tile, a board's composer, a river column, or `drawer.agent` for the drawer),
whether they're busy, how long since their last key, and whether they're away. A screen inside a tile (a board
on a desk) is asked the same thing as seen from inside it.

An agent's action carries its actor all the way through: an open it causes, a reader it fills, a write it makes
are all attributed to that agent (its id), never to an unnamed one.

## Commands

The desk's commands, by what they change. `tile=<tile>` names a tile as above (written `tile` in the Args column).
A name in brackets is an alias: the same action (one def), listed once with it by `actions`. Each is also a key or a mouse
gesture; see the README's desk section and `docs/UI-GRAMMAR.md` §7.

| Command | Args | Agent rules |
|---|---|---|
| `layout.load`, `screen.save` | `name` | load is refused while the person is typing; running programs are never ended. `screen.save` writes a screen note (PIE-565), as the agent |
| `screen.delete` | `name` | a screen a person made: its note to the Trash; a built-in is refused |
| `blank.fill`, `blank.screens` | `kind` (tree, reader, detail, pty, query), `view`, `cmd` | the blank tile's rows; an agent may fill it under the person's keys (it only holds a place), never where they're typing |
| `layout.move` | `tile`, `to`, `where` (left, right, up, down, tabs, edge-*), `index` | never the tile the person is typing in; their tab stays shown |
| `layout.resize` | `split` (its id from `layout.get`) or `path` (with `expected`), `border`, `share`; answers the split's `id`, `path` and `tiles` | a dragged border runs this, by the split's id. An agent's never resizes the tile the person is typing in |
| `layout.even`, `layout.swap` | `to` | an agent's even-out is refused when it would resize the tile the person is typing in; a swap never moves it |
| `tile.open` | `kind` (`reader`; `detail` reads as a reader, or a pinned one with `page=`), `mode` (`pinned`; `held` is every reader now and reads as left out), `page`, `name`, `cmd`, `file`, `source`, `note`, `cwd`, `view` (a `query` tile: a saved view's block id), `to`, `where` | focus stays where it is; a new tab isn't shown over the person's |
| `tile.close` | `tile` | never the person's tile, never a running program. A reader whose opens land in an empty detail here hands it its note and its back and forward (PIE-1772, landing.ts's `closeHeir`), so the note stays on screen |
| `tile.focus` | `tile`, `dir` (left, right, up, down: the tile that way; in a flow, the column before or after) | refused while the person is typing, and within 2s of their last key |
| `tile.link` | `tile`, `to`, `role` (`preview` follows the source's selection; `target` takes only opens) | |
| `tile.dock` | `tile`, `on` (true: docked to an edge, in a dock that stays on this screen; false: undocked, back in the layout; a float goes straight into a dock, one step), `edge` (left, right, up, down: the dock slides from that outer edge), `container` (a split's id: it goes in whole) | an agent's new dock starts shut, unless it holds the person's keys (their tile, or the tab set it's in) |
| `tile.collapse` | `tile`, `on` (default toggles), `dir` (`v` a vertical spine, `h` a horizontal one: one row; default the way its split runs) | folds a tile in a row or column of others to a spine, keeping what it holds and its size for when it opens; a tab set folds as one; never the tile that has the person's keys |
| `tile.expand` | `tile` | opens a spine at the size the tile had (`tile.collapse on=false`) |
| `tile.widen` | `tile` | gives the tile's flow column the wide place (a flow is the river's columns as a container); the person's keys stay where they are; said on screen. Refused outside a flow and where the flow is locked |
| `tile.hold` | `tile`, `on` (default toggles) | holds the tile's flow column full so it resists compression (the river's `p`), or lets it go; said on screen. Refused outside a flow and where the flow is locked. On a `#tag`'s list (PIE-855) it holds the list off its reader: it keeps its tag, the next tag opens a new list, ⏎ still lands in the reader; `layout.get` says `held`. Letting go is refused while the reader has another list |
| `element.detach` | `tile`, `line` or `anchor`, `where`, `to` | detaches a part of the reader's note (PIE-1247): a block under `.detached` that embeds it (its anchor written if it had none, attributed) opens in a held reader with no header beside `to` (default the reader); the person's keys stay where they are. A screen that keeps its layout (a showcase section, a locked screen) refuses the tile it would open |
| `element.quote` | `tile`, `line` or `anchor`, `into`, `at`, `copy` | puts a part of the reader's note into another note after line `at`, as a reference (`!((note^anchor))` for a figure or callout, `((note^anchor))` for prose) or a copy of its lines; a draft.patch, so an edit open there takes it in place and a line rewritten since makes it a proposal; the person's own drop is their own draft.patch, which their open edit takes in place past the typing guard, one undo step; an agent's there is a proposal (PIE-1357). It lands after the block it was dropped on and a blank line goes around it (outline-core `block-insert.ts`, the rule the drop line shows) |
| `element.zoom` | `tile`, `line` or `anchor`, `on` | zooms a reader into a part of its note (PIE-780): the figure, table, heading's section, callout, list item or paragraph the service's `fragments.at` says holds the line fills the tile; where it was goes on the reader's back trail (`back` or `on=false` returns, `forward` zooms again); answers the part's kind, label and lines. Nothing is written. Refused on the reader the person has focused (name another with `tile=`), and on a line no part holds |
| `reader.reveal` | `tile` | the person's (`alt+r`, a click on a reader's crumbs): the outline's cursor moves to the reader's note (its dock slides open if it's shut); the reader, its note and the keys stay; an agent is refused and reads where a note sits with `outline_read` or `peek` |
| `reader.pin` | `tile`, `on` (`true` pins, `false` lets go; left out, `p`'s toggle), `page` (pin it on that page's note, shown again each time it starts) | pins any reader the person owns (PIE-1207): it keeps its note, every open aimed at it (a wire, `tile=`, its own link) lands in the reader beside it, its hint row says where, and it comes back pinned after a restart; said on screen. Refused while the reader holds an edit, on an empty reader with no page, and on a page the outline hasn't (the answer names the command). `reader.mode` and `reader.hold` answer with this call |
| `tile.travel` | `tile`, `dir` (back, the default, or forward) | the person's keys go back to the column this one was opened from, or forward again (the river's alt+← backspace alt+b, alt+→ alt+f). The person's: an agent's is refused, its way named (open beside) |
| `tile.float`, `float.place` | `tile`; `dx` `dy` `col` `row` `cols` `rows` | a tile out of the tree as a float over everything, its own rectangle (kept on screen), or put back in the layout; never the person's tile |
| `query.pick`, `query.reload` | `tile` (a query tile), `n`, `id` or `by`, `open` | on the desk: an agent's pick is its own (the person's cursor stays); `open=true` opens the card where the tile's opens go. On the board the lanes' own `card.select` moves cursors |
| `tile.slide` | `tile`, `open`, `container` (a dock's id: an outer one holding another; alone, with no `tile`, it slides that dock's own tile, and a `tile` from outside the dock is refused) | see below |
| `layout.lock` | `on` (default toggles) | said on screen; locking never moves the person's focus. While locked, every action that changes the shape is refused with the reason, for agents and the person alike. Three opens fall back instead and say so: `alt+⏎` (a reader beside) opens in place, `ctrl+e` runs the editor over the whole door, and a screen's reader beside (the brief's) isn't added |
| `tile.agent` | `tile`, `policy` (`free`, `edit`, `off`, `inherit`; left out, the next level) | what an agent may do to the tile (PIE-639, see below). The person sets any level; an agent only tightens (free to edit, edit to off), never loosens one: its refusal names the person's command. Saved with the layout; `layout.policy node=screen agents=edit` is the screen's default |
| `layout.policy` | `node` (`s<n>`, `g<n>`, `d<n>`, `c<n>` columns, `screen`; default the innermost container over `tile`), `draggable`, `droppable`, `closable` (off: its tiles stay; `tile.close` is refused with the reason), `accepts` (kinds, comma-separated; `any` clears), `resizable`, `min`, `max`, `fixed` (cells; -1 clears), `collapsible`, `overlay`, `stays` (an open dock stays open when the keys leave it), `locked`, `opensInto` (a tile that takes notes; empty clears), `clear` (fields, comma-separated) | said on screen; on a locked container only `locked` changes. An agent's `opensInto` changes where the person's opens land: it is attributed like any other change, and the tile's `link` in `layout.get` says `linkFrom: opensInto`. Refusals name the container and the field: `d4 takes only tree, pty: not side (detail)`, `now stays where it is: d4 keeps its tiles (draggable off)` |
| `tile.preview` | `tile`, `where` (right, down, left, up; default beside a wide tile, else below) | a reader beside the tile where its opens land, opened and linked as one layout step (a reader's is a detail; a terminal's follows its file; anything else's follows its selection), so `link.follow` there lands in it and the tile keeps its note. Its opens already landing in a tile: that one is shown (a fold opened, its dock slid open, its tab shown unless that hides the person's), `existing: true`; an agent's never takes the person's keys, the person's goes to it. Said on screen |
| `tile.type`, `tile.restart` (both `touches: tile`, `while: typing`) | `tile` (default: the focused terminal, or the only one; with several and none focused, refused until one is named), `text`; `tile.restart`'s `now`, `pid` | never into the terminal the person is in (the desk's `claude` tile included while they type in it in the drawer). `tile.restart` on a running terminal (PIE-1280) ends its program gently (a Claude between turns gets `/exit`) and starts the same command in the same tile; an agent's is refused within 10 s of the person typing there, and while its Claude is mid-turn or on a dialog unless `now=true` (the answer's `dropped` says what went); `pid=` is refused unless that process runs in the tile |
| `tab.select` | `tile`, `by` | never hides the person's tab |
| `open` | `id`, `reader`, or `from=<tile>` | shows the note in that tile, or with `from`, where that tile's opens land (its link; unlinked, where an agent's open naming neither puts it: where the focused tile's opens land, never a reader the person types in). The board takes `from` too (unlinked, its detail). A program in a tile passes `from=$EP0CH_TILE_ID` (or `from=$EP0CH_TILE`) and never names a reader. `ep0ch open <id>` is this action. The person's own open gives the tile the keys, an agent's never does. On the welcome and the brief (desks) an agent's lands their own way (the welcome's preview, the brief's step). A screen with no `open` of its own (the menu, a list, a message reader) has the shell's: a message reader opens over it once the person is idle, as for any screen change |
| `view.scrollTo` | `tile`, `line` or `text`, `block` | scrolls a reader's view; never the person's [ ] position, selection or keys, and never their edit |
| `block.mark` | `id` (default: the note `tile` points at), or `line` for an nvim tile; `reason` (a look-here mark), `words` | the outline's mark: framed and labelled in every tile of every door showing it, or an nvim extmark; without `reason`, `marked:today` lists it |
| `block.mark-toggle` | | the actor's own pocket mark on the note `tile` points at, made or taken off |
| `block.unmark` | `n`, or `id`, or neither (the focused tile's) | |
| `marks.next` | | refused while the person is typing, and within 2s of their last key |
| `tile.resize`, `tile.zoom` | `tile`; `by`, `axis`; `on` | resize by steps; an agent zooms only the person's tile, never one that hides it |
| `pane.split` | `tile`, `kind`, `dir` (row, col) | `tile.open` along the longer side, with its own arguments; focus stays |
| `tree.depth` | `tile` (an outline tree), `n` or `id` (a virtual branch's row, one of its matches or its results line), `depth` (0 to 8, or `authored`; left out, the next step) | sets how far that view's matches open under it in the tree (`views.read`'s child-depth is the default); writes nothing; refused on a row that is no view's |
| `tree.links` | `tile` (an outline tree; on the board, its outline dock, refused while shut), `n` (a row as `peek`'s `tree.rows` numbers it) or `id`, `show` | shows or hides a row's outlinks, resources and backlinks under it, as the outliner's Tree does (`blocks.authored-links`, `references.backlinks`); registers nothing; the person's selection stays on its row, and hiding the rows it is in is refused |
| `tree.pick` | `tile`, `n` or `id`, `open` | an agent's pick shows the row's note where the tree's selection goes; `open=true` opens it where the tree's opens go (a group folds; a ticket the Jira extension keeps as a block opens that block; another resource is registered if it must be, fetched once if nothing is stored, and shown, attributed to the agent). Never the person's selection or keys, and never a tile the screen limits for agents (PIE-632: the pick is the agent's all the way to the tile, so a hands-off or edit-only preview keeps its note) |
| `projection.refresh` | `tile`, `block` (a page or a ticket block; default the reader's), `line` | fetches the tickets it shows now and runs its extensions' lines (`resources.projection.refresh`): with `line`, only that line (an output or component runs again, an `@name` request is asked again); without it, every line and every `@name` request not answered yet. The service writes as the extension (`ext:jira`, `ext:moon`), never as the agent or the person, and records who ran it as who asked (`asked by an agent (<id>)` on the line); said on the status bar |
| `ext.<extension>.<action>` | `block` (the note with the handler line, or the block it acts on), `line` (when the note has several of that handler's lines) | an extension's action, named as `extensions.list` names it (`ext.fancy-horror.ward`, `ext.<id>.keep`): the service runs it (`extensions.act`) and what it writes is attributed `ext:<id>`; the status bar says `an agent (<id>) · Fancy Horror: …`. On every screen. A tile kind's actions (`ext.tarot.draw`, `ext.tarot.keep`) take `tile=<the tile>`; `block` defaults to the tile's own; a block action a tile lists (`ext.tarot.keep`) runs on any screen with `block=` too. Who asked goes with it, recorded as the change feed's `requestedBy`. Bound and unbound as the service's extensions change |
| `links` | `tile` (a reader) | `b`: the reader's note's outlinks, resources and backlinks (one links model, `src/links.ts`) in the screen's links tile, opening one below the reader where the screen has none. An agent's aims or opens it and leaves the person's keys where they are; a screen with no room refuses and names `::links` |
| `column.links`, `column.link` | `tile` (a river column); `on`; `n` (a links row, from 1), `fresh` | a river column's links under its replies, and opening one in the next column; `column.links` is refused on the column the person has the keys in, with the agent's way named |
| `card.reorder` | `card` (default the selected one), `lane`; `by`, `to`, `before` or `after` | the board's hand-set order of a view (alt+↑ alt+↓, a drag within the lane): one service step (`virtual.occurrences.move`), recorded as who asked; an agent's never moves the person's cursor. A view with a `[sort::]` refuses and names it |
| `images`, `image.size`, `image.align`, `image.hero`, `image.fit`, `image.undo` | `n` (the image, from `images`), `line` or `picture` (who it is, from `images`); `to`, `by`, `height` | a reader's images (PIE-532): `images` lists them with their layout; the others are one save of that image's line, recorded as who asked (an agent's refused while the person has the note open in a draft); `image.undo` takes back the asker's own last |
| `reader.overscroll` | `rows=half\|none\|<n>` | how far readers and drafts scroll past their last line (PIE-622): `half` (the default) to the middle, `none` to the bottom edge, or that many rows; End, `G` and `scroll to=end` stop on the edge first and go on past it the second time; kept for the next start |
| `reader.hero` | `on=true\|false`, `mode=first\|follow` | whether readers' sticky headers take the note's hero image as a dimmed background as it scrolls under (PIE-598), or each picture in turn (`follow`, fading one into the next), every reader at once, kept for the next start; a reader's `describe` says what its header draws (`header.backdrop`: the image, its step, the mode, kitty or cells, and `over`, the picture it's fading in over) |
| `home.pick`, `home.open`, `home.new`, `home.import`, `home.connect`, `home.add`, `home.forget`, `home.reload`, `home.cancel` | `n`; `outline`, `machine`, `write`; `name`; `path` | the home base (bare `ep0ch` where nothing names an outline). An agent's `home.open` writes the folder's `.ep0ch` only with `write=true`; what the person's would ask for (a name, a file, a machine) an agent passes as arguments |
| the note actions | `edit.*`, `comment.*`, `link.follow`, `block.tint` (PIE-423's focus mark), `select*`, … | in the reader named; an agent's edit or comment is never the person's until they enter it |

Example: bring the person's attention to a decision, from an agent running in a tile.

    ep0ch act open id=<block> from=$EP0CH_TILE --as claude-7         # answers tile=<id>, name=middle (the tile's link)
    ep0ch act view.scrollTo text="needs a decision" tile=middle --as claude-7
    ep0ch act block.mark reason="needs your call" tile=middle --as claude-7

## nvim tiles

A terminal tile running `nvim` listens on a socket:
- It's in the door's state (`nvim/<tile>-<pid>-<id>.sock`), or a short folder under the temp directory when
  that path would be too long for a socket.
- `layout.get`, `tile.info` and the feed's `layout.changed` name it (`nvim.socket`).
- `tile.info` also says, in plain words, what the tile follows (`follows`) and where its opens land (`opens`), as
  `^W P`'s first rows do (PIE-855). `reader.follow`, `tile.hold` and `tile.link` change them.
- The door connects too: nvim reports its cursor, window and buffer (autocmds that `rpcnotify` the door). That
  is how nvim's cursor is in `cursor` events, and how a preview of the tile follows the buffer's file.

An agent uses nvim's own RPC on that socket (msgpack-rpc; `nvim --server <socket> --remote-expr …` works too):
- read the person's cursor and view: `nvim_win_get_cursor(0)`, `line('w0')`, `line('w$')`;
- edit other lines without moving their cursor: `nvim_buf_set_lines(0, start, end, false, lines)`, then
  `:write` if it should reach the file;
- a mark on a line: `ep0ch act block.mark line=<n> reason=… tile=<tile>` sets an extmark with virtual
  text (namespace `ep0ch_marks`), and `block.unmark n=<n>` takes it away.

## Agent paths that could touch the person's keys

Every action an agent can call that moves focus, shows or hides a tile, or changes what the person is looking
at, and what it does while they're typing:

| Action | Moves the person's focus? | While they're typing |
|---|---|---|
| `tile.focus`, `focus` (the same action) | yes, that's what it's for | refused, and within 2s of their last key |
| `marks.next` | to a tile showing the mark | refused, and within 2s of their last key |
| `brief.step`, `tile.focus` on the river | yes: another step, another column | refused, and within 2s of their last key |
| `link.select` in the reader that has the person's keys | it would move their selection | refused: `link.follow n=` or `tile=` another reader |
| `layout.load` | rebuilds the desk | refused, and within 2s of their last key |
| `tile.slide open=false` on the dock that has the keys | the keys go to another tile | refused, and within 2s of their last key |
| `tile.slide open=true` | no (the person's own opens it and gives it the keys) | allowed |
| `screen.open`, `screen.back`, `list.select`, `list.open`, `open <id>` on the menu or a list | yes: another screen, or a list's lit row; said on the status bar, and `q` comes back | refused, and within 2s of their last key |
| `host.toggle open=true` | no: your drawer comes up over (or beside) the screen, refused on a screen whose `host` is `none`; the keys stay where they were | refused, and within 2s of their last key |
| `host.toggle open=false`, `host.size` | no | refused while they're typing in the drawer |
| `agent.restart` | no: the agent comes back where it was | refused while they're typing in the drawer, and within 10s of their last key in the agent |
| `note.new`, `page.create` | no: an agent's makes the note or page and opens nothing; its placement never reads the person's reader | allowed |
| `template.stamp` | no: an agent's makes the note (or one per `for=` match) and opens nothing; the person's opens the first | allowed |
| `use.fill`, `use.undo` | no: an agent's writes the line and is said on the status bar; the person's asks in the power bar | refused while the person has a draft open on the note |
| `open`, the control socket's `open <id>` | no: shown where `placement()` puts it (the focused tile's open wire, else the first reader not pinned; a pinned one's lands in the idle reader, else beside it) | allowed |
| `open tile=<reader>`, `link.follow`, `element.open`, `props.follow`, `up`, `threads`, `resolve` in the reader that has the person's keys (on the board, the preview they read the lanes through too) | it would move what they're reading | refused, the way named: another reader (`tile=`), or `open id=` naming none (an open naming no tile lands where opens land (the tile's link, the readers row, a reader that follows), which can be the note the person is reading: said on screen, never their keys, never a reader they're typing in). Elsewhere allowed; an agent's `link.follow n=` never moves the person's `[ ]` position |
| `link.follow`, `element.open` on a web link or a figure | no: an agent never opens the person's browser or system viewer | allowed: the answer gives the address (`outside: browser\|viewer`, `url`, `launched: false`) and the reader says the agent was given it |
| `tile.open`, `pane.split` (the same code), `tile.preview` | no; a new tab isn't shown over the person's; `tile.preview` finding its preview shows it without the keys | allowed |
| `layout.move`, `layout.swap` | no; never the tile they're typing in; their tile moved into a shut dock opens it | the typing tile refused |
| `tile.dock` | no; a dock around their tile (or its tab set) starts open | allowed |
| `tile.close` | never the focused tile, never a running program | refused for those |
| `tab.select` | never hides the person's tab | refused for that |
| `tile.zoom` | only the focused tile, never one that hides it | refused otherwise |
| `tile.type` | no | refused for the terminal they're in |
| `view.scrollTo` | no: a reader's view only (not its `[ ]` position or selection) | refused on their edit |
| `margin`, `thread.toggle` | no: focus, selection and keys stay with the person | allowed, attributed and said on screen; `margin mode=off` hides all cards, `thread.toggle thread=<id> expand=true` opens just that thread while in marks mode |
| `block.mark`, `block.unmark`, `block.tint` | no | allowed |
| `tree.depth` | no: it changes only what the tree draws | allowed |
| `tree.links`, `tree.pick` | no: the tree's selection stays on the person's row (folding away the rows it is in is refused); an open lands where the tree's opens go | allowed |
| `projection.refresh` | no | allowed |
| `ext.*` | no | allowed: the service runs it, attributed to the extension |
| `agents.yolo` | no | `on=true` (and a toggle with no `on=`) refused, on the person's press too (`personAlways`: they hand the door over); `on=false` allowed. While it's on, every row of this table says allowed: no person guard holds an agent back, the person's keys, focus and the tile they type in included (an agent may move them), and revisions and the layout's shape still do. Only the words being typed stay the person's: `draft.replace` waits until they're sent or closed, and `draft.patch` lands in the draft. It tells the outline service as well (PIE-973, `agents.yolo` on the wire): the MCP access level reads `full`, any proposal can be applied or dismissed, an agent's `R` releases a line waiting for a person, and the dropped-structure guard lets an edit through; the service drops it when the door that set it goes |
| `changes.machinery` | what "what changed" shows is the person's | refused: an agent reads changes itself (`changes.since`, `activity.recent`: both take `machinery`) |
| `scroll`, `back`, `forward` (a reader's own) | no | refused on a reader that has the person's keys (a host that doesn't say otherwise); elsewhere a scroll never lets go of their `[ ]` position. `view.scrollTo` is the agent's |
| the river's `column.select` (by row or `id=`), `column.scroll`, `column.filter` | no | refused on the column the person has the keys in (its cursor is theirs, `id=` too), with the agent's way named (another column, `search`, `open from=`, `column.tag`); said on the status bar elsewhere |
| the board's `card.select` | no: an agent's selection is its own | allowed |
| a board reader named by an agent (`tile=detail`, `tile=float`, a block id) | no: the person's keys stay on the lanes or where they were | allowed |
| `board.hub id=` | yes: the board shown | refused while the person holds the keys; said on the status bar |
| `search`, `board.hub` (no id), `who.refresh`, `activity.pick` | no: they answer, they don't open | allowed |
| `tile.enter`, `tile.leave`, `host.enter`, `host.leave`, `select.mode`, `callouts`, `fold.select`, `element.select`, `section.try`, `backlinks.fold`, `card.trash` without `confirm` | they are the person's keys | refused: each names the agent's way |
| note actions (`edit.*`, `comment.*`, `link.follow`, …) | no; an edit or comment an agent opens is the person's only when they enter it | allowed |
| an agent's `edit`, `edit.text`, `props.edit`, `task.status` or `task.undo` on a note the person has open in a draft in this door (in another reader) | no | refused (the draft session's agent rule, `agentRefusal` in `src/draft-session.ts`): a write underneath would make their save stale. It patches their draft instead (`draft.patch`), or waits until it's saved or closed. `edit.text` in the very reader the person is editing in is refused (round 3): the draft is theirs whether or not they're typing, and while they type in a reader an agent's `edit.text` there is refused even in an edit the agent opened. It patches their draft (`draft.patch`), comments on the note, or marks it (`block.mark`). In an edit the agent opened and the person typed in but isn't typing in now, it replaces the text, copying theirs out first. The rule knows this door's drafts; another door's are covered by the service's hold |
| the board's `card.move`, `step.set`, `card.trash` on a card open in a draft | no | refused for anyone until it's saved or closed (`openDraftOf`) |
| an agent's `draft.*` (`draft.copy` answers the draft's text; only the person's copies to the clipboard; `draft.paste` types, so the same rule), `edit.save`, `edit.close`, `comment.send`, `comment.close`, `session.leave` on a draft | no | only in a draft it opened and alone typed in (the same rule); `composer.leave` and `composer.close` are the person's |
| an agent's `draft.undo`, `draft.redo` in the person's draft (PIE-621) | no: the history is one, the person's ctrl+z takes back anyone's newest step | allowed, its own steps only: its newest step when that's the newest, else its last patch where it is now (a compare-and-swap, so their typing since stays); a redo of someone else's step is refused |
| an agent's `comment.write` in a comment or reply the person is writing | no | refused (round 3), whether or not they're typing in it: the reason is said on the status bar and names `block.mark`. In a comment the agent opened, it replaces the text, copying out what the person typed there first |
| an agent's `complete insert=` in the person's edit or comment | no | refused (round 3): it would type at their cursor. Looking candidates up (`complete`, `complete text=`) only reads and stays allowed |
| an agent's reply to an invitation (the person's `@name` line in their own draft) | no: the cursor and view shift with it | `DraftSession.invite` grants one reply for the text above the line, checked by hash; `reply` swaps it in as one undo step, or keeps it as a suggestion when the person changed that text. Two actions take one (`invitation=`, checked by the draft rule, then used up): `comment.write invitation=<id> base=<hash>` rewrites the text above the line through `reply`, and `complete insert=n invitation=<id>` puts one candidate in at their cursor. No key or rendering makes an invitation yet |
| an agent's `draft.pick`, `composer.pick` (`ctrl+t`, `[insert]`) | it would hand the person's terminal to a picker | refused (`person:`): an agent puts text in their draft with `draft.patch`, or in an edit it opened with `edit.text` |
| `links` | no: the links tile aims at the note and its dock opens; the person's keys stay where they are | allowed |
| an agent's `draft.patch` on the service (below) | no: it lands in the draft above the mark when it names one, and never in the block being typed in; the cursor, selection and view shift with it | allowed, compared against the text as typed |
| `proposal.apply` | no | allowed, recorded as whoever runs it; an agent's isn't forced (the same compare as a patch) |
| `proposal.dismiss` | no | its own proposals only (the actor its patch names, checked by the service), recorded as it; the person dismisses any |
| an agent's `open`, `link.follow` or `marks.next` reaching the outline | the outline's cursor never moves for an agent (it doesn't reveal the note) | — |

YOLO belongs to the door session. An update handover carries this door's own grant once through the session checkpoint;
the successor reasserts it to the service and says “YOLO kept across the update” on the status line. Ending or crashing
the door, or losing its service connection, ends its grant. A new session starts off; another door's grant is never
copied into this door's checkpoint. The `agents.yolo` action still requires the person to turn it on.

## What's kept as unsent

A draft the person put aside (esc twice, a closed screen, the door quitting) shows under the reader's header as a calm
`■` line that says what the comparison found (PIE-637), e.g. `■ 2 lines from your edit on Oct 1 aren't in the note`.
Its controls are actions in the note set, on the reader showing the note (`kind=` edit, the default, comment, child or
card). An edit is compared three ways: its own changes (its base text → the draft) against the note now, each marked
`already` in the note, `new` (still applies) or `conflict` (changed differently since, with the note's version).
The base is the draft's stored text, else the note at the revision it was written on, else that revision from the
note's history; with none the comparison is two-way (`basis: "two-way"`, hunks `differs`) and nothing settles by itself.

| Action | What it does | An agent |
|---|---|---|
| `unsent.diff` | the edit's own changes against the note now, in a reader beside (`unsent:<id>#diff`, read-only): the answer first, then each change marked | gets `{ basis, verdict, said, hunks: [{ line, state, removed, added, now }], diff }`, nothing drawn |
| `unsent.copy` | the kept text as written, in a reader beside (`unsent:<id>#copy`) | gets the text and where its copy is |
| `unsent.dismiss` | lets it go; a copy of the text stays on disk (written first if there is none) | refused: it's the person's |
| `unsent.add` | opens the note's edit with the edit's `new` lines in it as one `draft.patch` (one ctrl+z); a `conflict` stays kept and is said; written on the revision the note is at, it comes back whole | refused: it opens an edit with the person's keys |
| `unsent.keep` | a note under this one holding the edit's whole text; the line goes | refused: it's the person's |
| `unsent.show` | unfolds the `1 old edit` chip (an older revision, more than three days) | yes |
| `edit.strays` | right after esc dropped an edit's stray characters (src/stray.ts), opens the edit again with them (`ctrl+z`, within a minute) | refused |

An edit whose every change the note already has is settled when a reader shows the note: its copy is kept, its entry
goes, one dim line says so (`settleQuietly`); nothing is asked.

`elements` lists each control (`control: diff`, `unsent: edit`), so `element.open n=` presses one as a click does.

## Editing above the person while they type: `draft.patch` (PIE-501)

An agent that wants to change text in a note the person may be writing in doesn't use the door at all: it
asks the outline service, which routes it. `draft.patch` is compare-and-swap on a span of text: the text the
agent observed and the revision it read (a range is a hint, in `utf16` units or `utf8` bytes), the
replacement, the agent's `mutation`, and a mark (the `@request` line) the span must end above.

- **The door holds its drafts.** A note's open draft is held on the service (`drafts.hold`, renewed by
  `drafts.heartbeat` every 5 s on a 15 s lease, `drafts.release` when it closes). A held note's patch comes
  to the door as a `draft` event; a door that quits, or closes the reader or screen the draft is in, lets go
  of the hold (a dead or frozen one loses it when the lease runs out), and patches go to the saved note
  under a revision check. A door that misses the 2.5 s answer deadline keeps its hold: the patch becomes a
  proposal and nothing is written to the saved note under the draft. When two doors hold drafts of one
  note, a patch goes to neither. `drafts.read` gives the note as the draft has it now.
- **The door runs the compare** (`Draft.applyPatch`, with the service's own compare, `@ep0ch/outline-core/draft-patch-compare`): the observed text at or near its range, the draft on the revision read, none around the
  cursor, and with a mark every span above it (above the block the cursor is in when the cursor is above
  the mark). Without a mark the only limit is the block being typed in: an agent's ordinary edit lands
  anywhere else, above or below. Then the cursor, the
  selection and the view shift by the change (the cursor's row stays where it was on screen), the change is
  lit for a moment (`@tidy · just now`) and is one step of the draft's one history (`draft.undo`, ctrl+z; `draft.redo`, ctrl+y). The draft's writers
  gain the agent, so the person's save names it. `peek` shows it: `editing.held`, `editing.cursor`,
  `editing.patches`, `editing.lit`.
- **A failed compare changes nothing.** The service keeps the proposal as a block beside the note (a child of it),
  attributed to the agent, never in the note's text or the draft (PIE-725); the reader draws it under the mark, or
  after the note's last line (`draft.proposals.list`). The same open patch sent again by the same agent returns
  that proposal (`deduped: true`), not a second one;
  `proposal.apply` (`A`, `[apply]`) applies it anyway, as an ordinary edit by whoever runs it;
  `proposal.dismiss` (`X`, `[dismiss]`) asks the service (`draft.proposal.dismiss`) to mark it dismissed and put it
  in Trash (and to take an older proposal's embed line out of the note, or the draft of it being written). A proposal whose passage was
  already gone, or reached the mark, when it was proposed carries `[proposal-applies::no]`: it offers only
  `[dismiss]`, and `A` says why. The person's apply is forced (placed by its passage wherever it is now, still
  above the mark; a changed passage is refused, never guessed); an agent's is held to the same compare as a patch, under the policy its
  patch named (`edit`, or `prose` for a `prose` patch and any proposal from before policies), above the mark
  and the cursor's block, against the text now (`applyProposal` in the outliner's
  `src/draft-patch-router.ts`), so an agent can't force its own proposal. A
  proposal applies only what its text shows.
- **The structural policy is the service's,** one of two the agent picks. The
  default, `edit`, is `outline_edit`'s guard: only a dropped `[page::…]`, or a dropped `^anchor` another
  note links to, is refused (unless the patch says `allowStructural`), and that refusal is an error:
  nothing is written and nothing is proposed. `prose`, opt-in (`outliner patch-demo`, a CLI demo of draft.patch; the `@tidy` agent is the tidy extension and uses `edit`), keeps every
  `^anchor`, `[[page]]`, `((ref))` and `[key::value]`, in its span and in the whole note: no edit inside a
  token, no stray backtick that turns one into code; what it refuses becomes a proposal. Either way the
  service reads a held draft before patching it, and the door never re-checks the grammar.
- An agent's draft.patch may write an `@name` request line: it lands (in the live draft too) and wakes the agent by default.
  Repeats, max-hops, budget and daily cap can hold it with the guard named; the cap survives restarts.
  `[invoke-from::…] [invoke-deny::…]` disables a pair's automatic asks, and `[invoke-to::…] [max-hops::…]`
  narrows its hop limit. An OAuth connector ask or a copied request the person wrote remains their ask and runs.
  New requests written by an answering agent still meet the loop guards. No reminder or digest layer is involved.
- **The person's typing reaches the service.** A moment after they type in a held draft (`drafts.touch`, never
  for an agent's patch), the service reads the draft back and an `@name` request line written there runs once
  quiet, before any save; its answer lands in the draft as that extension's (`ext:<id>`). Their save is then
  recorded as theirs, naming it (`ep0ch-door:<host>+ext:<id>`). `R` on a request line (or `projection.refresh`)
  asks again as whoever pressed or ran it: `asked by you`, `asked by an agent (<id>)`.

    outliner patch-demo --block <id> --tidy-above "@tidy tidy this"    # a CLI demo of the prose policy, using the tidy extension's line rules; not the @tidy agent

With an explicit `id` and no `tile=`, `proposal.apply` and `proposal.dismiss` call the service without a reader.
The mod, MCP and host API offer `outline_proposal_apply` and `outline_proposal_dismiss` with `ref` naming the
proposal. MCP settlement needs full access. An agent still cannot force an apply or dismiss another agent's proposal.
Local tile names keep precedence. Mounted tiles answer to `tile=<mount>/<tile>`, or their unique name when no local tile matches; ambiguous mounted names return the paths to choose from.

## Extensions (PIE-512)

The outline service runs extensions (`packages/outliner/docs/extensions/README.md`); the door binds what
`extensions.list` names, and binds it again when the service says they changed. An agent uses the same paths
the person does:

- **Lines.** `view.get`, `peek` and `elements` show an extension's line as the reader draws it: a record, an
  output, a component, an `@name` request with its state. `elements` lists its title (kind `resource`) and its
  controls (kind `control`); `element.open n=…` runs what ⏎ on it would (the line's first action, or run it
  again), as the agent.
- **Actions.** `act ext.<id>.<action> block=<note> [line=<i>]` on any screen (`actions` lists them with their
  keys). The service runs it; what it writes is attributed `ext:<id>`, the change feed records who asked
  (`requestedBy`: you, by your `--as`, or the person) beside it, and the status bar says the agent ran it.
  `--as ext:<id>` is refused: only the service writes as an extension. A draft only an `@name` agent changed
  saves as the person's, naming it (`ep0ch-door:<host>+ext:<id>`). `projection.refresh block=<note> line=<i>`
  runs a line again or asks an `@name` agent again.
- **Tiles.** `act tile.open kind=<extension kind> note=<block>` opens one (its block is `note`, or the note a
  reader or detail shows where it's opened: never the tree's row or a root, so opened from the tree with no
  `note=` it keeps nothing until given one); its actions are its kind's (`act ext.tarot.keep tile=<tile>`),
  and a block action (`ext.tarot.keep block=<id>`) works without the tile too. The program in
  it gets the host's socket and the outline's name (`EP0CH_SOCKET`, `EP0CH_WS`) and `OUTLINER_EXTENSION`, plus the door's
  own `EP0CH_CONTROL`, and its args as `--name=value`. `layout.get` shows its `args`; a tile whose kind went
  away is `unregistered` and says why.

## Names

- **Focus** is only the person's keys: which tile has them (`tile.focus`).
- **An attention mark** is `block.mark`: a reason and who set it, framed and labelled in every tile showing the
  block (or an extmark on an nvim line), until it's dismissed.
- **A tint** is `block.tint`: a block, lines or a passage tinted in one reader (PIE-423's "focus mark");
  `block.untint` takes it away.

## Programs and state: what survives what

| When | Terminal tiles | The layout |
|---|---|---|
| leaving the desk (`q`, `esc`, the menu) | keep running; the desk waits in the background and `D` brings it back | kept (desk.json) |
| `^W x` on a running program | asks; again within 3s ends it | the tile goes |
| an agent's `tile.close` on a running program | refused | — |
| the program exits | the tile keeps the person's keys until `⏎` (run again) or `ctrl+]` | — |
| `layout.load` | same-named tiles keep their programs; others running go in one shut dock on the right | replaced (refused on a locked screen) |
| detaching from a session (ctrl+c, the menu's logoff `G`, closing the terminal, a dropped ssh) | keep running in the session, scrollback and all; the next attach shows them | kept, live |
| a session handed over (`ep0ch session upgrade`, `restart`) or its daemon dying (`kill -9`, a crash) | keep running in the session's terminal host; the next daemon adopts them, their output replayed, nvim's socket and a Herdr attach remembered | kept; the screens open come back, readers keep their note, back and forward, scroll, `[ ]` position and folds, a zoomed tile stays zoomed, and at a handoff the edits open |
| ending a session (`E` on the main menu, `ep0ch session end`; an agent's `session.end` is refused) | asked (programs running), then ended with the session and its terminal host | kept |
| quitting a door in its own terminal (`--no-daemon`: ctrl+c, the menu's logoff) | asked twice, then ended (nvim keeps unsaved changes in its swap file) | kept |
| SIGINT, SIGQUIT, SIGTERM, SIGHUP, an uncaught exception | ended with the door, after drafts, comments and an open `ctrl+e` editor's text are copied to `drafts/`; the terminal is put back and the socket removed | kept; written whole (temp file, rename) |
| `kill -9` | ended by the pty's hangup; a watcher puts the terminal back; the next door sweeps the socket and keeps the `ctrl+e` file | kept |
| a restart | started again from the layout; a `ctrl+e` edit tile isn't restored | read back |

## Marks

Marks are the outline's (PIE-1237): the service's `marks.add` / `marks.remove` (outliner `src/marks.ts`), which
`block.mark`, alt+m, `ep0ch mark`, an agent's `outline_mark` and the web page's mark all call. The door keeps a copy
(`DoorMarks`, `src/desk/marks.ts`), read again when the service says a mark was made or taken off, so a mark made in
one door, on the phone or by an agent is in every door at once:
- A mark with a reason is an attention mark ("look here"); one without is a pocket mark, which the views' atoms read
  (`marked:today`, `marked-by:me`, `marked-since:-7d`) and which leave attention marks out.
- A marked note is framed in magenta, and labelled `◆ <reason> · by <who>` (`◆ marked · by you` for a pocket mark) in
  the header of every tile, in every door, that shows it. A marked line of a file is labelled on the nvim tile editing
  it; the extmark is set by the door that marked it.
- `alt+m` marks the note the focused tile points at, or takes the person's own mark off (`block.mark-toggle`; the
  tile menu's "mark this note").
- `alt+'` steps through marks (`marks.next`, as vim's `'` jumps to one): to a tile showing it, else it opens where
  the focused tile's opens go.
- A click on the label, or `alt+x` on the focused tile, takes it off (`block.unmark`); the unmark is kept, attributed.
- A tint (`block.tint`, a block or passage tinted inside one reader) is the in-reader counterpart: no reason,
  no frame, gone when the reader shows another note or the person presses `esc`.

## Parity: every key and click is an action (PIE-506)

Audited screen by screen in PIE-506 (the table is in its PR); PIE-413 part b did the desk's layout first. The
rule now holds by test, not by review:

- **Every key or click that changes what a screen shows runs an action that names it.** The key, the click and
  `act` call the same `ActionDef`, and the def's `keys` says which keys and gestures run it, in one spelling
  (`declaredKeys` in `src/surface/actions.ts`: `q Q`, `⏎`, `esc`, `shift+tab`, `alt+l`, `ctrl+e` or `^E`, `^W x`
  for the desk's window chords, `X then Y` for other chords, `click`, `drag`, `wheel`).
- **Every key a hint names is declared** by an action the screen lists (`actions`), the shell's or the
  drawer's. A hint is `keys words · keys words` (`hintKeys`); a part that starts with a word names none.
- **Input states** (a prefix such as `^W`, `alt+l` link mode, a palette or filter being typed, a picker, an
  edit, a comment, the property panel, the board's mover and steps overlay, the hub picker) hold the keys
  (`holdsKeys`), so an agent doesn't move the person's screen while they're in one. Typing in them isn't a
  command; what they end in is, and so is opening a list the person picks from (`board.hub`, `layout.list`).
  A cancel that puts the screen back as it was runs nothing.
- **An agent's run never takes the person's focus, selection or keys.** Where an action moves only the
  person's own cursor or view, an agent's either moves its own (the board's `card.select`) or is refused with
  the agent's way named (`view.scrollTo`, `tree.pick`, `list.read`).

`test/parity.ts` (run by `test/parity-*.test.ts`) keeps it so. It builds every screen the menu opens against a scratch outline, and
more states of the board, the river, the desk and the reader, then presses every key a person can press and
clicks across the screen, one at a time from where it opens, and from each input state a second key. Every
action run is traced (`traceActions`). A key or click that changed the screen (its rows and the status bar
under them, `describe()`, the screen stack, the drawer being up, entered or resized, or the video mode)
without running an action whose `keys` names it fails, as does a hint that
names an undeclared key. Rows that change by themselves (a clock, a terminal's prompt) are masked, and a change
with no action is checked once more on a fresh screen before it fails; a second key that ran actions naming no such key
there and in the walk fails whether or not the fresh screen changes too (clearing an empty line changes nothing). The second keys of a state an action
opened are probed once in a file: the shell's (a picker, a new note, the drawer) on the first screen that opens it,
a screen's own on the first scenario of that screen; a prefix no action opened, on every scenario; and within a scenario a state
that two keys open the same way (the same action, the same screen left) once. `PARITY_ONLY=<screen,…>`,
`PARITY_DEPTH=1` and `PARITY_LOG=<file>` narrow it while working on one screen.

How long it takes is kept down mostly by what the probe waits on (PIE-1307), and in four places by what it skips, each narrowing
what a run can see: a state that two keys open the same way (the same action, the same rows and description) is probed once; a second
key whose action names it is not built again to confirm, when the keys before it left the state as entered; a look at the screen
reuses the frame the door painted when nothing has asked for another; the host's reads are answered again from memory while nothing
changes. A finding that goes missing after a change to the probe starts there. The door is settled when no answer from the
host is awaited and its pending paint has been made (`test/settle.ts` and `flushPaint` in `test/parity.ts`), never after a sleep. The
outline host is asked each read once while nothing changes (`test/board-reads.ts`). A scenario's setup keys are pressed as one chunk of
input, as a paste arrives, after the first build has reached the same screen both ways (else they paint between keys; `PARITY_PACED=1` always does). A scenario is held
to `PARITY_BUDGET_MS` (60 s; `scripts/box-test`, running files at once, gives 180 s): past it, it fails by its own name with its slowest key and build (`test/parity-budget.ts`), rather than
running on to the test's timeout and taking the next scenario with it. `PARITY_KEYS=<file>` writes every probe's key and milliseconds;
`PARITY_LOG=<file>` ends each scenario with its totals: builds, keys handled and settled, paints and what they took.

What the probe doesn't reach: a terminal tile's own keys (they're its program's), the logon and logoff, the
message a key flashes on the status bar (it runs out on a timer), the drawer's own rows (its terminal's), and
ctrl+e in a tile beside the note (the probe edits over the whole door; `desk-tiles.test.ts` covers the tile).

`peek --xray` includes `screen.xray.cards`: each visible tile's title, lines,
keys and pressable choices (`act`, `key`, and any refusal), read from the same
`Dispatcher.menu` rows the hint cards display. This read does not turn x-ray on.
The `door_peek` tool accepts `xray: true` for the same result. `hint.show` accepts
`text=` and `for=<tile>`; the card names the agent and leaves the person's keys
where they are. `hint.get`, `hint.pin`, and `hint.dismiss` inspect or manage it.

### Action arguments and tile answers

The action registry checks allowed values with a did-you-mean and checks `implies` (one of the declared
argument combinations) and `conflicts` before running a typed action. A kind's `openArgs` and `check` own
what `tile.open` reads: `tile.open kind=reader note=<id>` starts on that note; `mode=pinned` pins it there.
An argument for a different kind is refused with a corrected call.

Tile actions and desk opens return `tile` as the stable tile id and `name` as its display name. Pass `tile`
back to any `tile=` argument, including after moving the tile into a group or the drawer. An open's `id`
is the note id; `reader` is no longer the destination key. Layout and tile actions reach the layout host
while a message log covers it. These control-socket answers are not the outline service's PROTOCOL wire.

When Sources opens a generated region, `sources.enter` and `sources.item` return its `source` name; `tile` and `name` identify the tile containing the inspector.

`tile.float` returns the floated tile under `tile` (including a copy floated from the board preview), with its `name`; the former `now` field is gone. `host.tileOf` returns `{ tile, name, by }`, with nulls when no tile matches. Peek drawer rows, details, floats and agent limits use the same `tile`/`name` pair. `ep0ch where` consumes these records while retaining its context-binding shape.
