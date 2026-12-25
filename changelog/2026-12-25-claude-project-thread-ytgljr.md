### Tests: every weekly red explained, CI about twice as fast, 28 tests gone

- **The weekly run on main was red five weeks out of five, never for the code.** The runner wasn't the machine the tests knew: a umask that lets others read a new folder, no `hc`, a profile script that sets its own `HOME`, a scroll bench paging past the last row. Each is fixed at its cause; nothing is skipped or retried.
- **A script asked to reload just as its last reload ended was forgotten,** so it could still draw after its page went to Trash. The registry now looks again in the same step it finishes (`extension-registry.ts`), with a test that was red first.
- **The outliner's suite runs in three shards on CI,** and four files at a time in `scripts/box-test`. As one job on one core it was the longest of all.
- **28 tests deleted and 47 trimmed:** ones that repeat another, can't fail, or check that something removed is still gone. All 906 files were read for it; the rest guard something.
- **Eight flakes fixed:** tests that counted on the clock, on another test's leftovers, or on only one extension writing pages.
