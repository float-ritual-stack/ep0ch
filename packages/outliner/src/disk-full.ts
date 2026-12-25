// A full disk is a state of the machine that ends on its own (something is moved or deleted), not a fault of the host:
// it waits for room and keeps serving what it can.

/** The system's or SQLite's "no room": ENOSPC, a quota's EDQUOT, SQLITE_FULL. */
export function diskFull(error: unknown): boolean {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  return code === "ENOSPC" || code === "EDQUOT" || code === "SQLITE_FULL";
}

/** Runs `start`, and again every `everyMs` for as long as it fails for want of room; any other failure is thrown. */
export async function onceThereIsRoom<T>(start: () => Promise<T>, o: { say: (line: string) => void; everyMs?: number }): Promise<T> {
  const everyMs = o.everyMs ?? 10_000;
  for (let waited = false; ; waited = true) {
    try {
      const started = await start();
      if (waited) o.say("there is room again; started");
      return started;
    } catch (error) {
      if (!diskFull(error)) throw error;
      if (!waited) o.say(`the disk is full (${(error as Error).message}); trying again every ${everyMs / 1_000}s until there is room: df -h, ep0ch disk`);
      await Bun.sleep(everyMs);
    }
  }
}
