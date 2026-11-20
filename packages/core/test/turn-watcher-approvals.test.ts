import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createTurnWatcher, parsePermissionLine, type TurnWatcherFs } from "../src/work/turn-watcher";
import type { FileStat } from "../src/health/reader";
const KIND = "tool_approval";
const ROOT = "/sessions";
const enc = new TextEncoder();
class FakeFs implements TurnWatcherFs {
  files = new Map<string, { text: string; mtimeMs: number }>();
  write(path: string, text: string, mtimeMs: number): void {
    this.files.set(path, { text, mtimeMs });
  }
  append(path: string, text: string, mtimeMs: number): void {
    this.write(path, (this.files.get(path)?.text ?? "") + text, mtimeMs);
  }
  remove(dir: string): void {
    for (const p of [...this.files.keys()]) if (p.startsWith(dir + "/")) this.files.delete(p);
  }
  listDir(path: string): string[] | null {
    const prefix = path + "/";
    const names = new Set<string>();
    for (const p of this.files.keys()) if (p.startsWith(prefix)) names.add(p.slice(prefix.length).split("/")[0]!);
    return names.size > 0 ? [...names] : null;
  }
  stat(path: string): FileStat | null {
    const f = this.files.get(path);
    return f ? { mtimeMs: f.mtimeMs, size: enc.encode(f.text).length } : null;
  }
  read(path: string, offset: number, length: number): Uint8Array {
    return enc.encode(this.files.get(path)?.text ?? "").subarray(offset, offset + length);
  }
}
const line = (payload: object, timestamp?: string) => JSON.stringify({ ...(timestamp ? { timestamp } : {}), payload }) + "\n";
const pend = (id: string, ts?: string, interactionType = "tool_approval") =>
  line({ type: "pending_interaction", interactionType, toolCallId: id }, ts);
const res = (id: string) => line({ type: "interaction_resolved", toolCallId: id });
const turnStart = (id: string) => line({ type: "turn_start", turnId: id });
const turnEnd = (id: string) => line({ type: "turn_end", turnId: id });
const dir = (name: string) => `${ROOT}/ws/${name}`;
function setup(fs: FakeFs, extra: { isExcludedSession?: (j: unknown) => boolean; clock?: { t: number } } = {}) {
  const clock = extra.clock ?? { t: 1000 };
  const calls: string[][] = [];
  const watcher = createTurnWatcher({
    fs,
    root: ROOT,
    now: () => clock.t,
    permissionKind: "tool_approval",
    onStart: () => {},
    onEnd: () => {},
    onPermissions: (ids) => calls.push([...ids]),
    ...(extra.isExcludedSession ? { isExcludedSession: extra.isExcludedSession } : {}),
  });
  return { watcher, calls, clock };
}
describe("parsePermissionLine", () => {
  it("reads tool_approval pendings and resolutions by toolCallId", () => {
    expect(parsePermissionLine(pend("c1", "2026-11-20T10:00:00.000Z").trim(), KIND)).toEqual({ kind: "pending", toolCallId: "c1", at: Date.parse("2026-11-20T10:00:00.000Z") });
    expect(parsePermissionLine(res("c1").trim(), KIND)).toEqual({ kind: "resolved", toolCallId: "c1" });
  });
  it("ignores user_input, other records and bad JSON", () => {
    expect(parsePermissionLine(pend("c1", undefined, "user_input").trim(), KIND)).toBeNull();
    expect(parsePermissionLine(line({ type: "assistant" }).trim(), KIND)).toBeNull();
    expect(parsePermissionLine('{"payload":{"type":"pending_interaction"', KIND)).toBeNull();
    expect(parsePermissionLine(line({ type: "pending_interaction", interactionType: "tool_approval" }).trim(), KIND)).toBeNull();
  });
});
describe("pending approvals", () => {
  it("reports a session while a tool approval is unresolved and clears it on resolution", () => {
    const fs = new FakeFs();
    fs.write(`${dir("sess_a")}/session.json`, "{}", 1000);
    fs.write(`${dir("sess_a")}/messages.jsonl`, pend("c1"), 1000);
    const { watcher, calls } = setup(fs);
    watcher.poll();
    watcher.poll();
    expect(calls).toEqual([["sess_a"]]);
    expect(watcher.permissions()).toEqual(["sess_a"]);
    fs.append(`${dir("sess_a")}/messages.jsonl`, res("c1"), 1001);
    watcher.poll();
    expect(calls).toEqual([["sess_a"], []]);
  });
  it("tracks nothing without a permission kind", () => {
    const fs = new FakeFs();
    fs.write(`${dir("sess_a")}/messages.jsonl`, pend("c1"), 1000);
    const watcher = createTurnWatcher({ fs, root: ROOT, now: () => 1000, onStart: () => {}, onEnd: () => {} });
    watcher.poll();
    expect(watcher.permissions()).toEqual([]);
  });
  it("ignores user_input pendings", () => {
    const fs = new FakeFs();
    fs.write(`${dir("sess_a")}/messages.jsonl`, pend("c1", undefined, "user_input"), 1000);
    const { watcher, calls } = setup(fs);
    watcher.poll();
    expect(calls).toEqual([]);
    expect(watcher.permissions()).toEqual([]);
  });
  it("skips terminal sessions and sessions the injected predicate matches", () => {
    const fs = new FakeFs();
    fs.write(`${dir("sess_cli")}/session.json`, JSON.stringify({ _meta: { kiro: { executionTarget: "x" } } }), 1000);
    fs.write(`${dir("sess_cli")}/messages.jsonl`, pend("c1"), 1000);
    fs.write(`${dir("sess_x")}/session.json`, JSON.stringify({ agentMode: "other" }), 1000);
    fs.write(`${dir("sess_x")}/messages.jsonl`, pend("c2"), 1000);
    fs.write(`${dir("sess_ok")}/session.json`, "{}", 1000);
    fs.write(`${dir("sess_ok")}/messages.jsonl`, pend("c3"), 1000);
    const { watcher } = setup(fs, { isExcludedSession: (j) => (j as { agentMode?: string }).agentMode === "other" });
    watcher.poll();
    expect(watcher.permissions()).toEqual(["sess_ok"]);
  });
  it("lists the session with the newest pending record first", () => {
    const fs = new FakeFs();
    fs.write(`${dir("sess_old")}/messages.jsonl`, pend("c1", "2026-11-20T10:00:00.000Z"), 1000);
    fs.write(`${dir("sess_new")}/messages.jsonl`, pend("c2", "2026-11-20T10:05:00.000Z"), 1000);
    const { watcher } = setup(fs);
    watcher.poll();
    expect(watcher.permissions()).toEqual(["sess_new", "sess_old"]);
  });
  it("stops when the log vanishes", () => {
    const fs = new FakeFs();
    fs.write(`${dir("sess_a")}/messages.jsonl`, pend("c1"), 1000);
    const { watcher, calls } = setup(fs);
    watcher.poll();
    fs.remove(dir("sess_a"));
    watcher.poll();
    expect(calls).toEqual([["sess_a"], []]);
  });
  it("clears a pending whose turn ended without a resolution", () => {
    const fs = new FakeFs();
    fs.write(`${dir("sess_a")}/messages.jsonl`, turnStart("t1") + pend("c1"), 1000);
    const { watcher } = setup(fs);
    watcher.poll();
    expect(watcher.permissions()).toEqual(["sess_a"]);
    fs.append(`${dir("sess_a")}/messages.jsonl`, turnEnd("t1"), 1001);
    watcher.poll();
    expect(watcher.permissions()).toEqual([]);
  });
  it("drops a pending in a log that has been quiet longer than the maximum age", () => {
    const fs = new FakeFs();
    fs.write(`${dir("sess_a")}/messages.jsonl`, pend("c1"), 1000);
    const { watcher, clock } = setup(fs);
    watcher.poll();
    clock.t = 1000 + 31 * 60_000;
    watcher.poll();
    expect(watcher.permissions()).toEqual([]);
  });
  it("counts unresolved toolCallIds in any order, with duplicates and a resolution before its pending", () => {
    const ev = fc.oneof(
      fc.record({ kind: fc.constant("pending" as const), id: fc.integer({ min: 0, max: 4 }) }),
      fc.record({ kind: fc.constant("resolved" as const), id: fc.integer({ min: 0, max: 4 }) }),
    );
    fc.assert(
      fc.property(fc.array(ev, { maxLength: 30 }), (events) => {
        const fs = new FakeFs();
        const text = events.map((e) => (e.kind === "pending" ? pend(`c${e.id}`) : res(`c${e.id}`))).join("");
        fs.write(`${dir("sess_a")}/messages.jsonl`, text, 1000);
        const { watcher } = setup(fs);
        watcher.poll();
        const resolved = new Set(events.filter((e) => e.kind === "resolved").map((e) => e.id));
        const expected = events.some((e) => e.kind === "pending" && !resolved.has(e.id));
        expect(watcher.permissions()).toEqual(expected ? ["sess_a"] : []);
      }),
    );
  });
});
