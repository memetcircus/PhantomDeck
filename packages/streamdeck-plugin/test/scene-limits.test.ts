import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { EDGE_BAND_PX, FAINT_FLOOR, SCENE_SCALE, SOFT_SEAM_ENABLED } from "@phantomdeck/core";
import {
  EDGE_CUT_RUN_MIN,
  EDGE_CUT_TOLERANCE,
  GROUP_FOREGROUND_THRESHOLD,
  GROUP_HEIGHT_TOLERANCE_PERCENT,
  scenePerMille,
  SEAM_STEP_FACTOR,
  SEAM_STEP_FLOOR,
  TOP_CLEARANCE_PX,
} from "../scripts/scenes/limits";

const repoRoot = resolve(__dirname, "../../..");
const NAMES = [
  "SCENE_SCALE",
  "SOFT_SEAM_ENABLED",
  "EDGE_BAND_PX",
  "FAINT_FLOOR",
  "TOP_CLEARANCE_PX",
  "EDGE_CUT_TOLERANCE",
  "EDGE_CUT_RUN_MIN",
  "SEAM_STEP_FACTOR",
  "SEAM_STEP_FLOOR",
  "GROUP_FOREGROUND_THRESHOLD",
  "GROUP_HEIGHT_TOLERANCE_PERCENT",
];

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name === "generated") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (full.endsWith(".ts")) out.push(full);
  }
  return out;
}

describe("scene look constants (task 8.18)", () => {
  it("core constants have the specified values", () => {
    expect(SCENE_SCALE).toEqual({ normal: 1.0, worried: 1.0, onfire: 0.8 });
    expect(SOFT_SEAM_ENABLED).toEqual({ normal: false, worried: false, onfire: true });
    expect(EDGE_BAND_PX).toBe(40);
    expect(FAINT_FLOOR).toBe(12);
  });

  it("build limits have the specified values", () => {
    expect(TOP_CLEARANCE_PX).toBe(8);
    expect(EDGE_CUT_TOLERANCE).toBe(8);
    expect(EDGE_CUT_RUN_MIN).toBe(24);
    expect(SEAM_STEP_FACTOR).toBe(2.0);
    expect(SEAM_STEP_FLOOR).toBe(6);
    expect(GROUP_FOREGROUND_THRESHOLD).toBe(120);
    expect(GROUP_HEIGHT_TOLERANCE_PERCENT).toBe(10);
  });

  it("scenePerMille accepts valid scales and returns integers", () => {
    expect(scenePerMille(0.001)).toBe(1);
    expect(scenePerMille(0.8)).toBe(800);
    expect(scenePerMille(1)).toBe(1000);
    expect(scenePerMille(0.333)).toBe(333);
    for (const s of Object.values(SCENE_SCALE)) expect(Number.isInteger(scenePerMille(s))).toBe(true);
  });

  it("scenePerMille rejects out-of-range, non-finite and over-precise scales", () => {
    for (const s of [0, -0.5, 1.001, 2, Number.NaN, Number.POSITIVE_INFINITY, 0.8001, 0.0005, 0.1234]) {
      expect(() => scenePerMille(s), String(s)).toThrow();
    }
  });

  it("no other file declares these numbers as scene settings", () => {
    const owners = new Set([
      join(repoRoot, "packages/core/src/scene/constants.ts"),
      join(repoRoot, "packages/streamdeck-plugin/scripts/scenes/limits.ts"),
    ]);
    const decl = new RegExp(`\\b(?:const|let|var)\\s+(${NAMES.join("|")})\\b`);
    const roots = [join(repoRoot, "packages/core/src"), join(repoRoot, "packages/streamdeck-plugin/src"), join(repoRoot, "packages/streamdeck-plugin/scripts")];
    const offenders: string[] = [];
    for (const root of roots) {
      for (const file of sourceFiles(root)) {
        if (owners.has(file)) continue;
        if (decl.test(readFileSync(file, "utf8"))) offenders.push(relative(repoRoot, file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
