import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkDocs,
  findBrokenLinks,
  findStopCancelClaims,
  findWindowsClaims,
  repoRoot,
} from "./check-docs";

describe("Windows claims in README", () => {
  it("flags a sentence that claims Windows support", () => {
    expect(findWindowsClaims("PhantomDeck works on macOS and Windows.")).toHaveLength(1);
    expect(findWindowsClaims("Windows support is available.")).toHaveLength(1);
  });

  it("accepts a negated mention of Windows", () => {
    expect(findWindowsClaims("PhantomDeck runs on macOS only. Windows is not supported.")).toEqual([]);
  });

  it("ignores Windows inside fenced code blocks", () => {
    const text = "```sh\necho Windows support\n```\n";
    expect(findWindowsClaims(text)).toEqual([]);
  });
});

describe("Stop described as cancelling IDE work", () => {
  it("flags a sentence where Stop cancels IDE work", () => {
    expect(findStopCancelClaims("Stop cancels the Kiro IDE generation.")).toHaveLength(1);
    expect(findStopCancelClaims("Press Stop to cancel the IDE turn.")).toHaveLength(1);
  });

  it("accepts an honest negated sentence", () => {
    expect(findStopCancelClaims("Stop does not cancel Kiro IDE work.")).toEqual([]);
    expect(findStopCancelClaims("Stop never cancels an IDE generation.")).toEqual([]);
  });

  it("accepts the CLI cancel path", () => {
    expect(findStopCancelClaims("For a Kiro CLI task, Stop sends a real session/cancel.")).toEqual([]);
  });
});

describe("relative links", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "phantomdeck-docs-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("resolves an existing file and an existing directory", () => {
    mkdirSync(path.join(dir, "docs"));
    writeFileSync(path.join(dir, "docs", "a.md"), "x");
    const readme = path.join(dir, "README.md");
    const text = "[a](docs/a.md) [dir](docs) [anchor](#top) [web](https://example.com/x)";
    expect(findBrokenLinks(readme, text)).toEqual([]);
  });

  it("reports a missing target with its line", () => {
    const readme = path.join(dir, "README.md");
    const broken = findBrokenLinks(readme, "first line\n[gone](missing/file.md)");
    expect(broken).toEqual([{ line: 2, target: "missing/file.md" }]);
  });

  it("ignores links inside fenced code blocks", () => {
    const readme = path.join(dir, "README.md");
    expect(findBrokenLinks(readme, "```md\n[x](nope.md)\n```\n")).toEqual([]);
  });
});

describe("checkDocs on fixtures", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "phantomdeck-docs-root-"));
    mkdirSync(path.join(root, "docs"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("passes a clean README and docs folder", () => {
    writeFileSync(path.join(root, "docs", "note.md"), "# Note\n");
    writeFileSync(
      path.join(root, "README.md"),
      "# Demo\n\nSee [the note](docs/note.md). Windows is not supported.\n",
    );
    expect(checkDocs(root)).toEqual([]);
  });

  it("fails on a README with a Windows claim, a Stop cancel claim and a broken link", () => {
    writeFileSync(
      path.join(root, "README.md"),
      "# Demo\n\nWindows support is included.\n\nStop cancels Kiro IDE work.\n\n[gone](docs/gone.md)\n",
    );
    const rules = checkDocs(root).map((v) => v.rule).sort();
    expect(rules).toEqual(["broken-link", "stop-cancels-ide", "windows-claim"]);
  });

  it("fails on a broken link inside docs", () => {
    writeFileSync(path.join(root, "README.md"), "# Demo\n");
    writeFileSync(path.join(root, "docs", "bad.md"), "[x](../nowhere.md)\n");
    const violations = checkDocs(root);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ file: "docs/bad.md", line: 1, rule: "broken-link" });
  });
});

describe("repository documentation", () => {
  it("README.md and docs/ pass the checks", () => {
    expect(checkDocs(repoRoot)).toEqual([]);
  });
});
