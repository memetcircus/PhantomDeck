import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { createSceneLibrary, sceneFrame, tilePath } from "../src/scene/library";
import type { SceneReader } from "../src/scene/library";
import { createSilentLogger } from "../src/logger";
import type { Col, Row } from "../src/layout/types";
import type { Mood } from "../src/store";

const enc = (s: string) => new TextEncoder().encode(s);

function fakeReader(counts: Record<Mood, number>, missing: Set<string> = new Set()) {
  const reads = new Map<string, number>();
  const reader: SceneReader = {
    read(p) {
      reads.set(p, (reads.get(p) ?? 0) + 1);
      if (missing.has(p)) return undefined;
      if (p === "scenes.json") return enc(JSON.stringify(counts));
      return enc(p);
    },
  };
  return { reader, reads };
}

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
    const lib = createSceneLibrary(reader, createSilentLogger());
    expect(lib.frameCount("worried")).toBe(5);
    for (let i = 0; i < 3; i += 1) lib.tile("normal", 0, 0, 0);
    lib.tile("normal", 0, 0, 6);
    expect(reads.get(tilePath("normal", 0, 0))).toBe(1);
    lib.preload();
    lib.preload();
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
});
