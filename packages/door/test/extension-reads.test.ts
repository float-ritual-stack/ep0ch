// Two reads of the outline's extensions at once: the newest binds, and nobody is told the list is loaded before it is.
import { afterEach, expect, test } from "bun:test";
import { extensionList, loadExtensions, unbindExtensions } from "../src/extensions";
import type { SocketBoard } from "../src/socket";

/** A service whose answers the test sends by hand, in the order it likes. */
function service() {
  const asked: { reload: boolean; answer: (name: string) => void }[] = [];
  const board = { request: (_: string, params: { reload?: boolean }) => new Promise(answer => asked.push({ reload: !!params.reload, answer: name => answer({ extensions: [{ id: name, name, state: "active", handlers: [], actions: [] }], rules: [] }) })) } as unknown as SocketBoard;
  return { asked, board };
}
const bound = () => extensionList()?.extensions.map(e => e.id);
let last: SocketBoard;
afterEach(() => unbindExtensions(last));

// Red now and then in full runs: a script written, the list read again, and the script refused as unknown.
test("a read a newer one replaced ends once the newer one's list is bound", async () => {
  const { asked, board } = service(); last = board;
  let ended = false;
  const older = loadExtensions(board, true).then(() => { ended = true; });
  const newer = loadExtensions(board);
  asked[0]!.answer("first");
  await Bun.sleep(5);
  expect(ended).toBe(false);
  asked[1]!.answer("second");
  await Promise.all([older, newer]);
  expect(bound()).toEqual(["second"]);
});

test("a read that replaces one reading the folders now reads them too; one after it has ended doesn't", async () => {
  const { asked, board } = service(); last = board;
  const both = [loadExtensions(board, true), loadExtensions(board)];
  expect(asked.map(a => a.reload)).toEqual([true, true]);
  for (const a of asked) a.answer("scripts");
  await Promise.all(both);
  const after = loadExtensions(board);
  expect(asked[2]!.reload).toBe(false);
  asked[2]!.answer("scripts");
  await after;
});

test("a read still out when the door ends binds nothing, and ends", async () => {
  const { asked, board } = service(); last = board;
  const first = loadExtensions(board);
  asked[0]!.answer("scripts");
  await first;
  const late = loadExtensions(board);
  unbindExtensions(board);
  asked[1]!.answer("late");
  expect(await late).toBeNull();
  expect(bound()).toBeUndefined();
});
