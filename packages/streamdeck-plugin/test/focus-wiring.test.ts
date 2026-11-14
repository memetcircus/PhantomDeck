import { describe, expect, it } from "vitest";
import { createNodeFocusExec } from "../src/focus-wiring";

describe("createNodeFocusExec", () => {
  it("passes the file and arguments to execFile as given, with no shell option", async () => {
    let seen: { file: string; args: readonly string[]; options: Record<string, unknown> } | undefined;
    const exec = createNodeFocusExec((file, args, options, cb) => {
      seen = { file, args, options };
      cb(null, "out");
    });
    await expect(exec("/usr/bin/sqlite3", ["-readonly", "x"], { timeout: 1000, maxBuffer: 10 })).resolves.toBe("out");
    expect(seen).toEqual({ file: "/usr/bin/sqlite3", args: ["-readonly", "x"], options: { encoding: "utf8", timeout: 1000, maxBuffer: 10 } });
    expect("shell" in seen!.options).toBe(false);
  });
  it("rejects when execFile fails", async () => {
    const exec = createNodeFocusExec((_f, _a, _o, cb) => cb(new Error("busy"), ""));
    await expect(exec("/usr/bin/sqlite3", [], { timeout: 1, maxBuffer: 1 })).rejects.toThrow("busy");
  });
});
