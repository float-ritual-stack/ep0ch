// The host's start on a full disk (Dec 25): it exited, and after three tries systemd stopped starting it, so every
// outline stayed down once there was room again. It waits for room instead; any other failure still ends the start.
import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { closeSync, existsSync, openSync, writeSync } from "node:fs";
import { diskFull, onceThereIsRoom } from "../src/disk-full";

const full = () => Object.assign(new Error("database or disk is full"), { code: "SQLITE_FULL" });

test("a start that finds the disk full is tried again until there is room, and says so once", async () => {
  let tries = 0;
  const said: string[] = [];
  const answer = await onceThereIsRoom(async () => { if (++tries < 4) throw full(); return "listening"; }, { say: line => said.push(line), everyMs: 1 });
  expect(answer).toBe("listening");
  expect(tries).toBe(4);
  expect(said).toHaveLength(2);
  expect(said[0]).toContain("the disk is full");
  expect(said[1]).toContain("room again");
});

test("any other failure is thrown at once", async () => {
  let tries = 0;
  await expect(onceThereIsRoom(async () => { tries++; throw new Error("already owned"); }, { say: () => {}, everyMs: 1 })).rejects.toThrow("already owned");
  expect(tries).toBe(1);
});

test("SQLite's own full error is one", () => {
  const db = new Database(":memory:");
  try {
    db.exec("PRAGMA max_page_count = 2; CREATE TABLE t (x);");
    let error: unknown;
    try { db.exec("INSERT INTO t VALUES (zeroblob(100000));"); } catch (e) { error = e; }
    expect(diskFull(error)).toBe(true);
    expect(diskFull(new Error("no"))).toBe(false);
  } finally { db.close(); }
});

test.skipIf(!existsSync("/dev/full"))("the system's own full error is one", () => {
  const fd = openSync("/dev/full", "w");
  let error: unknown;
  try { writeSync(fd, "x"); } catch (e) { error = e; } finally { closeSync(fd); }
  expect(diskFull(error)).toBe(true);
});
