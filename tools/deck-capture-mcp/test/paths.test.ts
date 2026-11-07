import { describe, expect, it } from "vitest";
import { buildOutputPath, SHOT_DIR } from "../src/paths.ts";

describe("buildOutputPath", () => {
  const now = new Date(2026, 10, 7, 9, 5, 3);

  it("builds a name inside the fixed directory", () => {
    expect(buildOutputPath(now, "a1b2c3d4")).toBe(`${SHOT_DIR}/deck-20261107-090503-a1b2c3d4.png`);
  });

  it("stays inside the directory and ends with .png", () => {
    const p = buildOutputPath(now, "deadbeef");
    expect(p.startsWith(`${SHOT_DIR}/`)).toBe(true);
    expect(p.slice(SHOT_DIR.length + 1)).not.toContain("/");
    expect(p.endsWith(".png")).toBe(true);
  });

  it("rejects a suffix that could escape the directory", () => {
    expect(() => buildOutputPath(now, "../../etc")).toThrow();
    expect(() => buildOutputPath(now, "ab")).toThrow();
  });
});
