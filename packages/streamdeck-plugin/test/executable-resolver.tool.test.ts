import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { DefaultExecutableResolver, TOOL_NAME_PATTERN } from "../src/executable-resolver";

// Requirements: phantomdeck-cli 27.9, 31.9 (design X8).
describe("DefaultExecutableResolver.resolveTool", () => {
  const temps: string[] = [];
  afterEach(async () => {
    await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("refuses invalid names without checking any candidate", () => {
    const checked: string[] = [];
    const resolver = new DefaultExecutableResolver({
      pathValue: "/custom/bin",
      isExecutable: (candidate) => {
        checked.push(candidate);
        return true;
      },
    });
    for (const name of ["", "a/b", "../kiro-cli", "kiro cli", "x;rm", ".", "..", "a".repeat(65)]) {
      expect(resolver.resolveTool(name)).toEqual({ status: "invalid", name });
    }
    expect(checked).toEqual([]);
  });

  it("refuses every name outside the allowed pattern", () => {
    const resolver = new DefaultExecutableResolver({ pathValue: "/custom/bin", isExecutable: () => true });
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }).filter((name) => !TOOL_NAME_PATTERN.test(name)), (name) => {
        expect(resolver.resolveTool(name).status).toBe("invalid");
      }),
    );
  });

  it("searches PATH, then extraDirs, then Homebrew defaults, removing duplicates", () => {
    const checked: string[] = [];
    const resolver = new DefaultExecutableResolver({
      pathValue: "/custom/first:/opt/homebrew/bin",
      isExecutable: (candidate) => {
        checked.push(candidate);
        return false;
      },
    });

    expect(
      resolver.resolveTool("kiro-cli", {
        extraDirs: ["/home/me/.local/bin", "/custom/first", "relative/bin", "/home/me/.local/bin/"],
      }),
    ).toEqual({ status: "missing", name: "kiro-cli" });
    expect(checked).toEqual([
      "/custom/first/kiro-cli",
      "/opt/homebrew/bin/kiro-cli",
      "/home/me/.local/bin/kiro-cli",
      "/usr/local/bin/kiro-cli",
    ]);
  });

  it("reports extra-dir as the source when only an extra directory has the tool", () => {
    const resolver = new DefaultExecutableResolver({
      pathValue: "/custom/bin",
      isExecutable: (candidate) => candidate === "/extra/bin/kiro-cli" || candidate === "/usr/local/bin/kiro-cli",
    });
    expect(resolver.resolveTool("kiro-cli", { extraDirs: ["/extra/bin"] })).toEqual({
      status: "found",
      path: "/extra/bin/kiro-cli",
      source: "extra-dir",
    });
  });

  it("skips a non-executable file and finds the next executable one", async () => {
    const first = await mkdtemp(join(tmpdir(), "pd-resolver-a-"));
    const second = await mkdtemp(join(tmpdir(), "pd-resolver-b-"));
    temps.push(first, second);
    await writeFile(join(first, "pd-tool"), "#!/bin/sh\n");
    await chmod(join(first, "pd-tool"), 0o644);
    await writeFile(join(second, "pd-tool"), "#!/bin/sh\n");
    await chmod(join(second, "pd-tool"), 0o755);

    const resolver = new DefaultExecutableResolver({ pathValue: first });
    expect(resolver.resolveTool("pd-tool", { extraDirs: [second] })).toEqual({
      status: "found",
      path: join(second, "pd-tool"),
      source: "extra-dir",
    });
  });
});

describe("DefaultExecutableResolver.resolveTool with knownDirs", () => {
  const known = ["/home/me/.local/bin", "/opt/homebrew/bin", "/usr/local/bin"];
  it("searches the known directories in order before PATH", () => {
    const checked: string[] = [];
    const resolver = new DefaultExecutableResolver({
      pathValue: "/custom/bin",
      isExecutable: (candidate) => {
        checked.push(candidate);
        return false;
      },
    });
    resolver.resolveTool("kirocrew", { knownDirs: known });
    expect(checked).toEqual(["/home/me/.local/bin/kirocrew", "/opt/homebrew/bin/kirocrew", "/usr/local/bin/kirocrew", "/custom/bin/kirocrew"]);
  });
  it("refuses a candidate whose file or parent directory is group- or world-writable and reports it once", () => {
    const rejected: string[] = [];
    const resolver = new DefaultExecutableResolver({
      pathValue: "/custom/bin",
      isExecutable: () => true,
      isWritableByOthers: (candidate) => candidate.startsWith("/home/me") || candidate.startsWith("/opt/homebrew"),
    });
    const found = resolver.resolveTool("kirocrew", { knownDirs: known, rejectWritable: true, onRejected: () => rejected.push("x") });
    expect(found).toEqual({ status: "found", path: "/usr/local/bin/kirocrew", source: "known-dir" });
    expect(rejected).toEqual(["x"]);
  });
  it("is missing when every candidate is writable", () => {
    const resolver = new DefaultExecutableResolver({ pathValue: "/custom/bin", isExecutable: () => true, isWritableByOthers: () => true });
    expect(resolver.resolveTool("kirocrew", { knownDirs: known, rejectWritable: true })).toEqual({ status: "missing", name: "kirocrew" });
  });
  it("keeps the old order and skips the permission check without the options", () => {
    const resolver = new DefaultExecutableResolver({ pathValue: "/custom/bin", isExecutable: () => true, isWritableByOthers: () => true });
    expect(resolver.resolveTool("kiro-cli", { extraDirs: ["/home/me/.local/bin"] })).toEqual({ status: "found", path: "/custom/bin/kiro-cli", source: "process-path" });
  });
});
