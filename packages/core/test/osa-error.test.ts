import { describe, expect, it } from "vitest";
import { classifyOsaError, KiroNotRunning, PermissionError, Unknown } from "../src/automation/osa-error";

describe("classifyOsaError", () => {
  it("classifies Accessibility", () => {
    const e = classifyOsaError(1, "execution error: osascript is not allowed to send keystrokes. (1002)");
    expect(e).toBeInstanceOf(PermissionError);
    expect((e as PermissionError).kind).toBe("accessibility");
  });
  it("classifies Automation", () => {
    const e = classifyOsaError(1, "execution error: Not authorized to send Apple events to System Events. (-1743)");
    expect((e as PermissionError).kind).toBe("automation");
  });
  it("classifies Screen Recording", () => {
    const e = classifyOsaError(1, "screencapture: could not create image from display 1");
    expect((e as PermissionError).kind).toBe("screen-recording");
  });
  it("classifies Kiro not running", () => {
    expect(classifyOsaError(1, "execution error: Application isn’t running. (-600)")).toBeInstanceOf(KiroNotRunning);
    expect(classifyOsaError(1, "Application isn't running")).toBeInstanceOf(KiroNotRunning);
  });
  it("never leaks stderr into an unknown error message", () => {
    const secret = "keystroke \"my secret prompt text\" failed weirdly";
    const e = classifyOsaError(7, secret);
    expect(e).toBeInstanceOf(Unknown);
    expect(e.message).not.toContain("secret");
    expect(e.message).toContain("7");
    expect(JSON.stringify(e)).not.toContain("secret");
  });
});
