import { mkdtempSync, rmSync, symlinkSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeCliFs } from "../src/io/cli-fs";
import { createLogTracker } from "../src/io/log-tracker";
import { fakeLogFs } from "./helpers/log-fs";
const WS = "/Users/someone/.kiro/sessions/ws1";
const A = `${WS}/sess_a/messages.jsonl`;
const B = `${WS}/sess_b/messages.jsonl`;
const CHILD = `${WS}/sess_child/messages.jsonl`;
const line = (payload: Record<string, unknown>): string => `${JSON.stringify({ id: "x", payload })}\n`;
const pending = (id: string): string =>
  line({ type: "pending_interaction", interactionType: "tool_approval", toolCallId: id });
const resolved = (id: string): string => line({ type: "interaction_resolved", toolCallId: id, outcome: "selected" });
const turnStart = line({ type: "turn_start" });
const turnEnd = line({ type: "turn_end", stopReason: "end_turn" });
const ids = (s: { openApprovals: ReadonlySet<string> }): string[] => [...s.openApprovals].sort();
const noYield = async (): Promise<void> => {};
describe("LogTracker (R6.5 to R6.7, R7.5, R7.8)", () => {
  it("gives the empty state for a missing file and a symlink", async () => {
    const f = fakeLogFs();
    const t = createLogTracker({ fs: f.fs, yieldNow: noYield });
    expect(await t.read(A)).toEqual({ openApprovals: new Set(), lastTurn: null });
    f.write(A, turnStart, "symlink");
    expect((await t.read(A)).lastTurn).toBeNull();
    expect(f.reads).toEqual([]);
  });
  it("ignores a relative path without reading", async () => {
    const f = fakeLogFs();
    f.write("rel/messages.jsonl", turnStart);
    const t = createLogTracker({ fs: f.fs, yieldNow: noYield });
    expect((await t.read("rel/messages.jsonl")).lastTurn).toBeNull();
    expect(f.reads).toEqual([]);
  });
  it("reads each record type and a partial last line waits", async () => {
    const f = fakeLogFs();
    const t = createLogTracker({ fs: f.fs, yieldNow: noYield });
    const full = pending("p1");
    f.write(A, turnStart + full.slice(0, 20));
    let s = await t.read(A);
    expect(s.lastTurn).toBe("turn_start");
    expect(ids(s)).toEqual([]);
    f.append(A, full.slice(20));
    s = await t.read(A);
    expect(ids(s)).toEqual(["p1"]);
    f.append(A, resolved("p1") + turnEnd);
    s = await t.read(A);
    expect(ids(s)).toEqual([]);
    expect(s.lastTurn).toBe("turn_end");
  });
  it("reads only appended bytes and nothing while unchanged", async () => {
    const f = fakeLogFs();
    const t = createLogTracker({ fs: f.fs, yieldNow: noYield });
    f.write(A, turnStart);
    await t.read(A);
    await t.read(A);
    expect(f.reads).toEqual([{ path: A, position: 0, length: turnStart.length }]);
    f.append(A, turnEnd);
    await t.read(A);
    expect(f.reads[1]).toEqual({ path: A, position: turnStart.length, length: turnEnd.length });
  });
  it("reads in chunks with a yield between them", async () => {
    const f = fakeLogFs();
    let yields = 0;
    const t = createLogTracker({ fs: f.fs, chunkBytes: 10, yieldNow: async () => void yields++ });
    f.write(A, turnStart + pending("x"));
    expect(ids(await t.read(A))).toEqual(["x"]);
    const total = f.bytes(A)?.length ?? 0;
    expect(f.reads.length).toBe(Math.ceil(total / 10));
    expect(yields).toBe(f.reads.length - 1);
  });
  it("resets on truncate and on a same-size rewrite", async () => {
    const f = fakeLogFs();
    const t = createLogTracker({ fs: f.fs, yieldNow: noYield });
    f.write(A, turnStart + pending("a"));
    expect(ids(await t.read(A))).toEqual(["a"]);
    f.write(A, turnEnd);
    let s = await t.read(A);
    expect(s.lastTurn).toBe("turn_end");
    expect(ids(s)).toEqual([]);
    // Same size, new mtime, different content.
    f.write(A, `${" ".repeat(turnEnd.length - 1)}\n`);
    expect(f.bytes(A)?.length).toBe(turnEnd.length);
    s = await t.read(A);
    expect(s.lastTurn).toBeNull();
  });
  it("drops a line over the cap and resyncs at the next newline", async () => {
    const f = fakeLogFs();
    const t = createLogTracker({ fs: f.fs, chunkBytes: 16, maxLineBytes: 150, yieldNow: noYield });
    f.write(A, `{"payload":{"type":"turn_start","pad":"${"x".repeat(200)}`);
    expect((await t.read(A)).lastTurn).toBeNull();
    f.append(A, `"}}\n${pending("ok")}`);
    expect(ids(await t.read(A))).toEqual(["ok"]);
  });
  it("regression: A, then B, then A gives each file its own count", async () => {
    const f = fakeLogFs();
    const t = createLogTracker({ fs: f.fs, yieldNow: noYield });
    f.write(A, turnStart + pending("a1") + pending("a2"));
    f.write(B, turnStart + pending("b1"));
    expect(ids(await t.read(A))).toEqual(["a1", "a2"]);
    expect(ids(await t.read(B))).toEqual(["b1"]);
    expect(ids(await t.read(A))).toEqual(["a1", "a2"]);
  });
  it("parent and child files keep separate states (R7.9, R7.16)", async () => {
    const f = fakeLogFs();
    const t = createLogTracker({ fs: f.fs, yieldNow: noYield });
    f.write(A, turnEnd);
    f.write(CHILD, turnStart + pending("c"));
    expect((await t.read(A)).lastTurn).toBe("turn_end");
    expect(ids(await t.read(CHILD))).toEqual(["c"]);
    expect(ids(await t.read(A))).toEqual([]);
  });
  it("a child leaving its group deletes its entry", async () => {
    const f = fakeLogFs();
    const t = createLogTracker({ fs: f.fs, yieldNow: noYield });
    f.write(A, turnStart);
    f.write(CHILD, turnStart);
    await t.read(A);
    await t.read(CHILD);
    expect(t.tracked()).toEqual([A, CHILD].sort());
    t.retain([A]);
    expect(t.tracked()).toEqual([A]);
    t.forget(A);
    expect(t.tracked()).toEqual([]);
  });
  it("concurrent reads of one path share one read", async () => {
    const f = fakeLogFs();
    const t = createLogTracker({ fs: f.fs, yieldNow: noYield });
    f.write(A, turnStart + pending("a"));
    const [x, y] = await Promise.all([t.read(A), t.read(A)]);
    expect(ids(x)).toEqual(["a"]);
    expect(y).toBe(x);
    expect(f.reads.length).toBe(1);
  });
});
describe("createNodeCliFs readRange", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });
  it("reads ranges of a real file and refuses a symlink", async () => {
    dir = mkdtempSync(join(tmpdir(), "pd-log-"));
    const file = join(dir, "messages.jsonl");
    writeFileSync(file, turnStart);
    const fs = createNodeCliFs();
    const t = createLogTracker({ fs, chunkBytes: 7 });
    expect((await t.read(file)).lastTurn).toBe("turn_start");
    appendFileSync(file, pending("n1"));
    expect(ids(await t.read(file))).toEqual(["n1"]);
    const link = join(dir, "link.jsonl");
    symlinkSync(file, link);
    await expect(fs.readRange(link, 0, 4)).rejects.toThrow();
    expect((await t.read(link)).lastTurn).toBeNull();
  });
});
