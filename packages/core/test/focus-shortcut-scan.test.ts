import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { scanFocusShortcuts } from "./helpers/hygiene-scan";

const repoRoot = resolve(__dirname, "../../..");
let fixture: string | undefined;

afterEach(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true });
  fixture = undefined;
});

function plant(content: string): string {
  fixture = mkdtempSync(join(tmpdir(), "pd-focus-shortcut-"));
  const src = join(fixture, "packages", "demo", "src");
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, "bad-focus.ts"), content);
  return fixture;
}

describe("focus shortcut source policy", () => {
  // **Validates: Requirements 15.6, 16.7**
  it("passes on the current source tree", () => {
    expect(scanFocusShortcuts(repoRoot)).toEqual([]);
  });

  it("flags Cmd+L and Cmd+Shift+L built in a planted module", () => {
    const source = `
      const cmdL = {
        modifiers: ["cmd"],
        key: "l",
      };
      const cmdShiftL = {
        key: "l",
        modifiers: [
          "cmd",
          "shift",
        ],
      };
    `;

    const violations = scanFocusShortcuts(plant(source));

    expect(violations.map(({ shortcut }) => shortcut)).toEqual(["cmdL", "cmdShiftL"]);
    expect(violations.every(({ file }) => file.endsWith("bad-focus.ts"))).toBe(true);
  });
});
