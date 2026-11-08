import { describe, expect, it } from "vitest";
import fc from "fast-check";
import sharp from "sharp";
import { createSceneLibrary, buildLoopLayout, sceneFrame, storedFrame } from "@phantomdeck/core";
import type { Col, Row } from "@phantomdeck/core";
import { buildLoopDetailed } from "../scripts/scenes/loop";

const silent = { debug() {}, info() {}, warn() {}, error() {} };

async function syntheticFrames(s: number): Promise<Buffer[]> {
  const out: Buffer[] = [];
  for (let i = 0; i < s; i += 1) {
    const base = sharp({
      create: { width: 8, height: 4, channels: 3, background: { r: 40 + i * 20, g: 30, b: 90 } },
    });
    // A bright pixel on the left makes every frame, and its mirror, non-uniform.
    const dot = await sharp({ create: { width: 2, height: 4, channels: 3, background: { r: 250, g: 250, b: 250 } } })
      .png()
      .toBuffer();
    out.push(await base.composite([{ input: dot, left: 0, top: 0 }]).png().toBuffer());
  }
  return out;
}

describe("scene loop junctions", () => {
  // Validates: Requirements 14.1, 14.13
  it("SC-9: every position, including holds, both junctions and the wrap, maps to a present non-blank tile", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 8 }), fc.integer({ min: 0, max: 12 }), async (s, h) => {
        const { frames: loop, counts } = await buildLoopDetailed(await syntheticFrames(s));
        const layout = buildLoopLayout(counts, h);
        const entry = { F: layout.F, H: layout.H, N: layout.N, holdAfter: layout.holdAfter };
        const f = layout.F;
        const n = entry.N;
        expect(loop.length).toBe(f);
        expect(n).toBe(f + 2 * h);
        const reader = {
          read(path: string) {
            if (path === "scenes.json") {
              return new TextEncoder().encode(JSON.stringify({ normal: entry, worried: entry, onfire: entry }));
            }
            const m = /frame-(\d+)-tile-/.exec(path);
            return m ? loop[Number(m[1])] : undefined;
          },
        };
        const lib = createSceneLibrary(reader, silent);
        expect(lib.frameCount("normal")).toBe(n);
        for (let i = 0; i < n + 3; i += 1) {
          const wrapped = sceneFrame(i, n);
          expect(wrapped).toBeGreaterThanOrEqual(0);
          expect(wrapped).toBeLessThan(n);
          const uri = lib.tile("normal", 1 as Row, 2 as Col, i);
          expect(uri).toBeDefined();
          expect(uri!.length).toBeGreaterThan("data:image/png;base64,".length);
          const stored = storedFrame(wrapped, entry);
          expect(stored).toBeGreaterThanOrEqual(0);
          expect(stored).toBeLessThan(f);
          const raw = await sharp(loop[stored]!).raw().toBuffer();
          expect(new Set(raw).size).toBeGreaterThan(1); // not a uniform (blank) frame
        }
      }),
      { numRuns: 15 },
    );
  });
});
