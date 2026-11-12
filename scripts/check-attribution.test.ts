import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkAttribution,
  findAttributions,
  listAdaptedFiles,
  parseNotice,
  repoRoot,
} from "./check-attribution";

describe("header detection", () => {
  it("reads every project named in the header", () => {
    const source = [
      "/*",
      " * Attribution: adapted from kirocan-streamdeck (Apache-2.0).",
      " * Attribution: adapted from musedeck (Apache-2.0).",
      " */",
      "export {};",
    ].join("\n");
    expect(findAttributions(source)).toEqual(["kirocan-streamdeck", "musedeck"]);
  });

  it("ignores a marker below the header window", () => {
    const filler = Array.from({ length: 20 }, () => "const x = 1;").join("\n");
    expect(findAttributions(`${filler}\n// Attribution: adapted from musedeck`)).toEqual([]);
  });

  it("returns nothing for a file without a header", () => {
    expect(findAttributions("export const a = 1;")).toEqual([]);
  });
});

describe("NOTICE parsing", () => {
  it("maps each Project line to the lines before the next blank line", () => {
    const notice = [
      "PhantomDeck",
      "",
      "Project: kirocan-streamdeck",
      "Copyright 2026 Example Holder",
      "",
      "Project: musedeck",
      "Copyright 2026 Other Holder",
      "",
    ].join("\n");
    const entries = parseNotice(notice);
    expect([...entries.keys()]).toEqual(["kirocan-streamdeck", "musedeck"]);
    expect(entries.get("musedeck")).toContain("Copyright 2026 Other Holder");
    expect(entries.get("kirocan-streamdeck")).not.toContain("Other Holder");
  });
});

describe("checkAttribution on fixtures", () => {
  let root: string;
  const header = "/*\n * Attribution: adapted from kirocan-streamdeck (Apache-2.0).\n */\nexport {};\n";

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "phantomdeck-attribution-"));
    mkdirSync(path.join(root, "packages", "core", "src"), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("fails when NOTICE has no entry for a referenced project", () => {
    writeFileSync(path.join(root, "packages", "core", "src", "a.ts"), header);
    writeFileSync(path.join(root, "NOTICE"), "PhantomDeck\n");
    expect(checkAttribution(root)).toEqual([
      {
        file: "packages/core/src/a.ts",
        project: "kirocan-streamdeck",
        rule: "missing-notice-entry",
        message: expect.any(String),
      },
    ]);
  });

  it("passes when NOTICE has an entry with a copyright line", () => {
    writeFileSync(path.join(root, "packages", "core", "src", "a.ts"), header);
    writeFileSync(
      path.join(root, "NOTICE"),
      "Project: kirocan-streamdeck\nCopyright 2026 Example Holder\n",
    );
    expect(checkAttribution(root)).toEqual([]);
  });

  it("fails when the NOTICE entry has no copyright line", () => {
    writeFileSync(path.join(root, "packages", "core", "src", "a.ts"), header);
    writeFileSync(path.join(root, "NOTICE"), "Project: kirocan-streamdeck\nLicense: Apache-2.0\n");
    expect(checkAttribution(root).map((v) => v.rule)).toEqual(["notice-entry-without-copyright"]);
  });

  it("ignores generated and dependency folders", () => {
    mkdirSync(path.join(root, "packages", "core", "node_modules"), { recursive: true });
    writeFileSync(path.join(root, "packages", "core", "node_modules", "dep.ts"), header);
    expect(listAdaptedFiles(root)).toEqual([]);
  });
});

describe("repository", () => {
  it("every file that declares an adapted project has a NOTICE entry with a copyright line", () => {
    expect(checkAttribution(repoRoot)).toEqual([]);
  });

  it("finds the files adapted from the reference projects", () => {
    const files = listAdaptedFiles(repoRoot).map((adapted) => adapted.file);
    expect(files).toEqual(
      expect.arrayContaining([
        "packages/core/src/catalogue/prompts.ts",
        "packages/core/src/flows/basket.ts",
        "packages/core/src/flows/screen-rec.ts",
        "packages/core/src/health/parser.ts",
        "packages/streamdeck-plugin/src/profile-manager.ts",
      ]),
    );
  });
});
