import { expect, test } from "bun:test";
import { ExtensionRegistry } from "../src/extension-registry";

// A script's page sent to Trash was still drawn once: the change asked for a reload as the pass before it was ending,
// after its last look at whether to go round again and before it was marked over, so nobody read the change.
test("a reload asked for at any moment of a pass that is ending reads what changed before it", async () => {
  const missed: number[] = [];
  for (let step = 0; step < 24; step++) {
    let version = 0, read = -1;
    const registry = new ExtensionRegistry({ roots: [], sources: async () => { read = version; return []; } });
    const first = registry.reload();
    for (let i = 0; i < step; i++) await Promise.resolve();
    version = 1;
    await registry.reload();
    await first;
    if (read !== 1) missed.push(step);
  }
  expect(missed).toEqual([]);
});
