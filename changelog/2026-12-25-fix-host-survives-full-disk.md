### A full disk no longer takes the outline host down for good

- **Seen:** Dec 25, 3:34 AM, float-2: the nightly snapshot staged 3.3 GB on `/` and filled it. Every outline there was down until the host was started by hand 32 minutes later.
- **Why it went down:** a follower that couldn't reach its home writes its status file. The write failed (ENOSPC), the pull rejected, and five of those in a minute is the host's own limit for a clean restart. The disk was full, so the restart had nothing to fix.
- **Why it stayed down:** the start takes `.host/host.lock` with SQLite, which answered "database or disk is full". The host exited, and three tries spent systemd's start limit.
- **Now:** the status file is skipped while the disk is full (said once, written again with the next change), and the copy is served as before. The process that owns the copies answers from what it knows, not from the file the disk refused, so a copy whose home is away still reads as stale (Greptile on #1535). A start that finds the disk full waits and tries every 10 seconds. Any other failure still ends it, as it did.
- **Not changed:** writing a note on a full disk is still refused with SQLite's error, and an outline's other files can still fail there. This keeps the host up; it makes no room.
- **Red first:** `outline-follower.test.ts`, "a full disk costs the copy's status file, never the pull", gives the write `/dev/full` and threw the night's own error. `disk-full.test.ts` holds the start's wait. Linux only where they need `/dev/full`.
- **Run:** `ep0ch install --apply` on float-2. No PROTOCOL, GRAMMAR or schema change.
