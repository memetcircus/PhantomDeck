import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createSilentLogger } from "../src/logger";
import { scanSources } from "./helpers/hygiene-scan";

const repoRoot = resolve(__dirname, "../../..");
let fixture: string | undefined;
afterEach(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true });
  fixture = undefined;
});

function plant(content: string): string {
  fixture = mkdtempSync(join(tmpdir(), "pd-hygiene-"));
  const src = join(fixture, "packages", "demo", "src");
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, "bad.ts"), content);
  return fixture;
}

describe("source hygiene", () => {
  it("passes on the current tree", () => {
    expect(scanSources(repoRoot)).toEqual([]);
  });

  it("flags console calls", () => {
    const v = scanSources(plant("console.log('x');\n"));
    expect(v.map((x) => x.rule)).toEqual(["console"]);
  });

  it("flags /tmp literals", () => {
    const v = scanSources(plant("const p = '/tmp/out.log';\n"));
    expect(v.map((x) => x.rule)).toEqual(["tmp-literal"]);
  });

  it("flags exec with a template string, including an imported exec", () => {
    const code = [
      "import { exec } from 'node:child_process';",
      "exec(`ls ${dir}`);",
      "child_process.exec(`rm ${f}`);",
    ].join("\n");
    const v = scanSources(plant(code));
    expect(v.map((x) => x.line)).toEqual([2, 3]);
  });

  it("does not flag execFile with an argument array", () => {
    expect(scanSources(plant("execFile('ls', ['-la']);\n"))).toEqual([]);
  });
});

describe("silent logger", () => {
  it("accepts all levels and returns nothing", () => {
    const log = createSilentLogger();
    expect(log.debug("a")).toBeUndefined();
    expect(log.info("a")).toBeUndefined();
    expect(log.warn("a")).toBeUndefined();
    expect(log.error("a", { x: 1 })).toBeUndefined();
  });
});
