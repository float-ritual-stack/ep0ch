### Tests: every weekly red explained, CI about twice as fast, 28 tests gone

- **The weekly run on main was red five weeks out of five, never for the code.** The runner wasn't the machine the tests knew: a umask that lets others read a new folder, no `hc`, a profile script that sets its own `HOME`, a scroll bench paging past the last row. Each is fixed at its cause; nothing is skipped or retried.
- **A script asked to reload just as its last reload ended was forgotten,** so it could still draw after its page went to Trash. The registry now looks again in the same step it finishes (`extension-registry.ts`), with a test that was red first.
- **A figure dragged or sized right after ctrl+z was refused, and the drag lost:** the door read the figure off the frame drawn before the undo. It now reads the note again and carries on when the same figure is still there (`figureIn` in `figure-actions.ts`). One full run in ten was red for it.
- **A script run right after it was written could be refused as unknown.** When two reads of the outline's extensions overlapped, the older one said it was done before the newer one had its list in place. It now ends with the newer one (`loadExtensions` in `extensions.ts`).
- **The outliner's suite runs in three shards on CI,** and four files at a time in `scripts/box-test`. As one job on one core it was the longest of all.
- **28 tests deleted and 47 trimmed:** ones that repeat another, can't fail, or check that something removed is still gone. All 906 files were read for it; the rest guard something.
- **Ten flakes fixed:** tests that counted on the clock, on another test's leftovers, or on only one extension writing pages.
