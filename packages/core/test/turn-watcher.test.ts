import { describe, expect, it } from "vitest";
import { createTurnWatcher, parseTurnLine, type TurnWatcherFs } from "../src/work/turn-watcher";
import type { FileStat } from "../src/health/reader";

const ROOT = "/sessions";
const DIR = `${ROOT}/ws1/sess_a`;
const LOG = `${DIR}/messages.jsonl`;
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

const start = (id: string) => JSON.stringify({ id: `${id}-turn-start`, payload: { type: "turn_start", turnId: id } }) + "\n";
const end = (id: string) => JSON.stringify({ id: `${id}-turn-end`, payload: { type: "turn_end", turnId: id, stopReason: "end_turn" } }) + "\n";
const other = JSON.stringify({ payload: { type: "assistant", content: "x" } }) + "\n";

function setup(fs: FakeFs, clock = { t: 1000 }, extra: { tailBytes?: number; isExcludedSession?: (json: unknown) => boolean } = {}) {
  const events: string[] = [];
  const watcher = createTurnWatcher({
    fs,
    root: ROOT,
    now: () => clock.t,
    onStart: (id) => events.push(`start:${id}`),
    onEnd: (id) => events.push(`end:${id}`),
    ...extra,
  });
  return { events, watcher, clock };
}

describe("parseTurnLine", () => {
  it("reads turn_start and turn_end with their turn id", () => {
    expect(parseTurnLine(start("t1").trim())).toEqual({ kind: "start", turnId: "t1" });
    expect(parseTurnLine(end("t1").trim())).toEqual({ kind: "end", turnId: "t1" });
  });
  it("ignores other records, bad JSON and missing ids", () => {
    expect(parseTurnLine(other.trim())).toBeNull();
    expect(parseTurnLine('{"payload":{"type":"turn_start"')).toBeNull();
    expect(parseTurnLine(JSON.stringify({ payload: { type: "turn_start" } }))).toBeNull();
  });
});

describe("createTurnWatcher", () => {
  it("reports an open turn once and its end once", () => {
    const fs = new FakeFs();
    fs.write(`${DIR}/session.json`, "{}", 1000);
    fs.write(LOG, other + start("t1"), 1000);
    const { events, watcher } = setup(fs);
    watcher.poll();
    watcher.poll();
    expect(events).toEqual(["start:sess_a"]);
    fs.append(LOG, other + end("t1"), 1001);
    watcher.poll();
    watcher.poll();
    expect(events).toEqual(["start:sess_a", "end:sess_a"]);
  });

  it("ends a reported open turn when its session directory is deleted (Crew helper sessions)", () => {
    const fs = new FakeFs();
    fs.write(`${DIR}/session.json`, "{}", 1000);
    fs.write(LOG, start("t1"), 1000);
    const { events, watcher } = setup(fs);
    watcher.poll();
    fs.remove(DIR);
    watcher.poll();
    watcher.poll();
    expect(events).toEqual(["start:sess_a", "end:sess_a"]);
  });
  it("reports nothing for a deleted session whose turn already ended", () => {
    const fs = new FakeFs();
    fs.write(LOG, start("t1") + end("t1"), 1000);
    const { events, watcher } = setup(fs);
    watcher.poll();
    fs.remove(DIR);
    watcher.poll();
    expect(events).toEqual([]);
  });
  it("does not report a turn again after it was reported (Stop key release holds)", () => {
    const fs = new FakeFs();
    fs.write(LOG, start("t1"), 1000);
    const { events, watcher } = setup(fs);
    watcher.poll();
    fs.append(LOG, other, 1001);
    watcher.poll();
    expect(events).toEqual(["start:sess_a"]);
    fs.append(LOG, end("t1") + start("t2"), 1002);
    watcher.poll();
    expect(events).toEqual(["start:sess_a", "start:sess_a"]);
  });

  it("reports nothing for a finished turn seen for the first time", () => {
    const fs = new FakeFs();
    fs.write(LOG, start("t1") + end("t1"), 1000);
    const { events, watcher } = setup(fs);
    watcher.poll();
    expect(events).toEqual([]);
  });

  it("ignores files that have been quiet longer than the active window", () => {
    const fs = new FakeFs();
    fs.write(LOG, start("t1"), 0);
    const { events, watcher } = setup(fs, { t: 120_000 });
    watcher.poll();
    expect(events).toEqual([]);
  });

  it("skips sessions whose session.json carries an execution target", () => {
    const fs = new FakeFs();
    fs.write(`${DIR}/session.json`, JSON.stringify({ _meta: { kiro: { executionTarget: { kind: "local" } } } }), 1000);
    fs.write(LOG, start("t1"), 1000);
    const { events, watcher } = setup(fs);
    watcher.poll();
    expect(events).toEqual([]);
  });

  it("skips sessions the injected predicate excludes and still reports the others", () => {
    const fs = new FakeFs();
    const isExcludedSession = (json: unknown) => (json as { agentMode?: string } | null)?.agentMode === "x-excluded";
    fs.write(`${DIR}/session.json`, JSON.stringify({ agentMode: "x-excluded" }), 1000);
    fs.write(LOG, start("t1"), 1000);
    fs.write(`${ROOT}/ws1/sess_b/session.json`, JSON.stringify({ agentMode: "vibe" }), 1000);
    fs.write(`${ROOT}/ws1/sess_b/messages.jsonl`, start("t2"), 1000);
    const { events, watcher } = setup(fs, { t: 1000 }, { isExcludedSession });
    watcher.poll();
    expect(events).toEqual(["start:sess_b"]);
  });
  it("drops the partial first line after a tail seek", () => {
    const fs = new FakeFs();
    const filler = JSON.stringify({ payload: { type: "assistant", content: "y".repeat(200) } }) + "\n";
    fs.write(LOG, start("old") + filler + start("t2"), 1000);
    const { events, watcher } = setup(fs, { t: 1000 }, { tailBytes: 150 });
    watcher.poll();
    expect(events).toEqual(["start:sess_a"]);
    fs.append(LOG, end("t2"), 1001);
    watcher.poll();
    expect(events).toEqual(["start:sess_a", "end:sess_a"]);
  });

  it("handles a record split across two polls", () => {
    const fs = new FakeFs();
    const line = start("t1");
    fs.write(LOG, line.slice(0, 10), 1000);
    const { events, watcher } = setup(fs);
    watcher.poll();
    expect(events).toEqual([]);
    fs.append(LOG, line.slice(10), 1001);
    watcher.poll();
    expect(events).toEqual(["start:sess_a"]);
  });

  it("never throws when the file system fails", () => {
    const fs = new FakeFs();
    fs.write(LOG, start("t1"), 1000);
    fs.read = () => {
      throw new Error("EIO");
    };
    const { events, watcher } = setup(fs);
    expect(() => watcher.poll()).not.toThrow();
    expect(events).toEqual([]);
  });
});
