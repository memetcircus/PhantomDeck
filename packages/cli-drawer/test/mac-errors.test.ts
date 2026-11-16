import { describe, expect, it } from "vitest";
import { mapOsaFailure } from "../src/mac/errors";
import { ExecError } from "../src/io/exec";

const exit = (stderr: string, code = 1) => new ExecError("exit", code, stderr);

describe("mapOsaFailure", () => {
  it("Accessibility maps to System Events", () => {
    const e = exit("execution error: System Events got an error: osascript is not allowed to send keystrokes. (1002)");
    expect(mapOsaFailure(e, "iTerm2")).toEqual({ kind: "permission", permission: "accessibility", app: "System Events" });
  });

  it("Automation names the app from stderr, else the addressed app", () => {
    expect(mapOsaFailure(exit("execution error: Not authorized to send Apple events to iTerm2. (-1743)"), "Terminal.app")).toEqual({
      kind: "permission",
      permission: "automation",
      app: "iTerm2",
    });
    expect(mapOsaFailure(exit("Error: Not authorized to send Apple events to System Events. (-1743)"), "iTerm2")).toEqual({
      kind: "permission",
      permission: "automation",
      app: "System Events",
    });
    expect(mapOsaFailure(exit("execution error: Error: (-1743)"), "Terminal.app")).toEqual({
      kind: "permission",
      permission: "automation",
      app: "Terminal.app",
    });
  });

  it("cancel -128", () => {
    expect(mapOsaFailure(exit("execution error: Error: User canceled. (-128)"), "System Events")).toEqual({ kind: "cancelled" });
  });

  it("not running (-600) and not installed", () => {
    expect(mapOsaFailure(exit("execution error: Error: Application isn't running. (-600)"), "iTerm2")).toEqual({
      kind: "not-running",
      app: "iTerm2",
    });
    expect(mapOsaFailure(exit("execution error: Error: Application can't be found. (-2700)"), "iTerm2")).toEqual({
      kind: "app-missing",
      app: "iTerm2",
    });
  });

  it("timeout, other exec failures and foreign errors carry no stderr", () => {
    expect(mapOsaFailure(new ExecError("timeout", null, ""), "iTerm2")).toEqual({ kind: "timeout" });
    expect(mapOsaFailure(new ExecError("start", "ENOENT", ""), "iTerm2")).toEqual({ kind: "failed" });
    expect(mapOsaFailure(new Error("x"), "iTerm2")).toEqual({ kind: "failed" });
    const r = mapOsaFailure(exit("secret /Users/me/project text"), "iTerm2");
    expect(r).toEqual({ kind: "failed" });
    expect(JSON.stringify(r)).not.toContain("secret");
  });
});
