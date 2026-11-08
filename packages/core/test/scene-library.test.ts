import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { createSceneLibrary, sceneFrame, tilePath } from "../src/scene/library";
import type { SceneReader } from "../src/scene/library";
import { createSilentLogger } from "../src/logger";
import type { Col, Row } from "../src/layout/types";
import type { Mood } from "../src/store";

const enc = (s: string) => new TextEncoder().encode(s);

/** F = n stored frames, no hold. A single frame is also valid through the library's fallback. */
const entryOf = (n: number) => ({ F: n, H: 0, N: n, holdAfter: [0, Math.max(n - 1, 0)] });

function fakeReader(counts: Record<Mood, number>, missing: Set<string> = new Set()) {
  const reads = new Map<string, number>();
  const reader: SceneReader = {
    read(p) {
      reads.set(p, (reads.get(p) ?? 0) + 1);
      if (missing.has(p)) return undefined;
      if (p === "scenes.json") return enc(JSON.stringify(Object.fromEntries(Object.entries(counts).map(([m, n]) => [m, entryOf(n)]))));
      return enc(p);
    },
  };
  return { reader, reads };
}

/** A fake scheduler: deferred steps queue up until drained or run one at a time. */
const queue: (() => void)[] = [];
const defer = (fn: () => void): void => void queue.push(fn);
const drain = (): void => {
  for (let guard = 0; queue.length > 0 && guard < 100000; guard += 1) queue.shift()!();
};
describe("scene library", () => {
  // Validates: Requirements 14.1
  it("SC-1: tile(f) equals tile(f + n) and the wrapped index is in [0, n)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: -1000, max: 1000 }),
        (n, f) => {
          const i = sceneFrame(f, n);
          expect(i).toBeGreaterThanOrEqual(0);
          expect(i).toBeLessThan(n);
          expect(sceneFrame(f + n, n)).toBe(i);
          const { reader } = fakeReader({ normal: n, worried: n, onfire: n });
          const lib = createSceneLibrary(reader, createSilentLogger());
          expect(lib.tile("normal", 1, 2, f)).toBe(lib.tile("normal", 1, 2, f + n));
        },
      ),
    );
  });

  // Validates: Requirements 14.7
  it("reads each file once, including repeated and wrapped requests", () => {
    const { reader, reads } = fakeReader({ normal: 6, worried: 5, onfire: 6 });
    const lib = createSceneLibrary(reader, createSilentLogger(), defer);
    expect(lib.frameCount("worried")).toBe(5);
    for (let i = 0; i < 3; i += 1) lib.tile("normal", 0, 0, 0);
    lib.tile("normal", 0, 0, 6);
    expect(reads.get(tilePath("normal", 0, 0))).toBe(1);
    lib.preload();
    lib.preload();
    drain();
    expect(reads.get("scenes.json")).toBe(1);
    expect(reads.size).toBe(1 + (6 + 5 + 6) * 15);
    expect([...reads.values()].every((c) => c === 1)).toBe(true);
  });

  it("uses tile index row * 5 + col and returns a data URI", () => {
    const { reader } = fakeReader({ normal: 2, worried: 1, onfire: 1 });
    const lib = createSceneLibrary(reader, createSilentLogger());
    const uri = lib.tile("normal", 2 as Row, 3 as Col, 1);
    const expected = Buffer.from("normal/frame-01-tile-13.png").toString("base64");
    expect(uri).toBe(`data:image/png;base64,${expected}`);
  });

  it("returns undefined for a missing tile and does not re-read it", () => {
    const missing = new Set([tilePath("normal", 0, 0)]);
    const { reader, reads } = fakeReader({ normal: 1, worried: 1, onfire: 1 }, missing);
    const lib = createSceneLibrary(reader, createSilentLogger());
    expect(lib.tile("normal", 0, 0, 0)).toBeUndefined();
    expect(lib.tile("normal", 0, 0, 0)).toBeUndefined();
    expect(reads.get(tilePath("normal", 0, 0))).toBe(1);
  });

  it("falls back to one frame when scenes.json is missing", () => {
    const lib = createSceneLibrary({ read: () => undefined }, createSilentLogger());
    expect(lib.frameCount("onfire")).toBe(1);
  });

  // Validates: Requirements 14.1
  it("preloads the current mood first, then the others, one frame per yield", () => {
    queue.length = 0;
    const { reader, reads } = fakeReader({ normal: 3, worried: 2, onfire: 2 });
    const lib = createSceneLibrary(reader, createSilentLogger(), defer);
    lib.preload("onfire");
    expect(reads.size).toBe(1); // only scenes.json: no tile is read before the first yield
    queue.shift()!();
    expect(reads.size).toBe(1 + 15); // scenes.json + frame 0 of onfire
    expect([...reads.keys()].every((k) => k === "scenes.json" || k.startsWith("onfire/frame-00"))).toBe(true);
    drain();
    const order = [...reads.keys()].filter((k) => k !== "scenes.json").map((k) => k.split("/")[0]);
    const firstOther = order.findIndex((m) => m !== "onfire");
    expect(order.slice(0, firstOther).every((m) => m === "onfire")).toBe(true);
    expect(order.slice(firstOther).includes("onfire")).toBe(false);
    expect(reads.size).toBe(1 + (3 + 2 + 2) * 15);
  });
  // Validates: Requirements 14.6
  it("a missing tile during preload never throws and is read once", () => {
    queue.length = 0;
    const missing = new Set([tilePath("normal", 1, 4)]);
    const { reader, reads } = fakeReader({ normal: 2, worried: 1, onfire: 1 }, missing);
    const lib = createSceneLibrary(reader, createSilentLogger(), defer);
    lib.preload();
    drain();
    expect(lib.tile("normal", 0, 4, 1)).toBeUndefined();
    expect(reads.get(tilePath("normal", 1, 4))).toBe(1);
  });

  // Validates: Requirements 13.18, 13.19, 14.1, 14.15
  it("LP-8: holds add no files; N = F + 2H; held positions show the clean frame", () => {
    const entry = { F: 6, H: 10, N: 26, holdAfter: [0, 3] };
    const reads = new Map<string, number>();
    const reader: SceneReader = {
      read(p) {
        reads.set(p, (reads.get(p) ?? 0) + 1);
        return enc(p === "scenes.json" ? JSON.stringify({ normal: entry, worried: entry, onfire: entry }) : p);
      },
    };
    queue.length = 0;
    const lib = createSceneLibrary(reader, createSilentLogger(), defer);
    expect(lib.frameCount("normal")).toBe(26);
    lib.preload();
    drain();
    expect(reads.size).toBe(1 + 3 * 6 * 15); // stored frames only, no extra file per hold
    const uri = (p: number) => lib.tile("normal", 0, 0, p);
    for (let p = 1; p <= 10; p += 1) expect(uri(p)).toBe(uri(0)); // hold after the clean frame a = 0
    expect(uri(11)).not.toBe(uri(0)); // first in-between run to the next pass
    for (let p = 14; p <= 23; p += 1) expect(uri(p)).toBe(uri(13)); // hold after b = 3 (position b + H)
    expect(uri(24)).toBe(uri(24 + 26)); // wrap
    expect(uri(25)).toBe(lib.tile("normal", 0, 0, -1));
    expect(uri(11)).toBe(`data:image/png;base64,${Buffer.from("normal/frame-01-tile-00.png").toString("base64")}`);
    expect(uri(25)).toBe(`data:image/png;base64,${Buffer.from("normal/frame-05-tile-00.png").toString("base64")}`);
  });

  it("refuses a mood whose entry has F + 2H != N and treats it as one frame", () => {
    const bad = { F: 6, H: 10, N: 25, holdAfter: [0, 3] };
    const good = { F: 6, H: 10, N: 26, holdAfter: [0, 3] };
    const warns: string[] = [];
    const logger = { ...createSilentLogger(), warn: (m: string) => void warns.push(m) };
    const reader: SceneReader = {
      read: (p) => (p === "scenes.json" ? enc(JSON.stringify({ normal: bad, worried: good, onfire: 7 })) : enc(p)),
    };
    const lib = createSceneLibrary(reader, logger);
    expect(lib.frameCount("normal")).toBe(1);
    expect(lib.frameCount("worried")).toBe(26);
    expect(lib.frameCount("onfire")).toBe(1); // old plain-number shape is refused too
    expect(warns.length).toBe(2);
  });

  it("refuses a mood whose holdAfter entry is out of range or not ordered", () => {
    const mk = (holdAfter: unknown) => ({ F: 6, H: 10, N: 26, holdAfter });
    const file = { normal: mk([3, 5]), worried: mk([0, 6]), onfire: mk([0, 3]) };
    const reader: SceneReader = {
      read: (p) => (p === "scenes.json" ? enc(JSON.stringify(file)) : enc(p)),
    };
    const lib = createSceneLibrary(reader, createSilentLogger());
    expect(lib.frameCount("normal")).toBe(1); // a != 0: the scene must open on the clean frame
    expect(lib.frameCount("worried")).toBe(1); // b >= F
    expect(lib.frameCount("onfire")).toBe(26);
  });
});
