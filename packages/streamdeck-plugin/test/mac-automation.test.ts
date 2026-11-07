import { describe, expect, it } from "vitest";
import { KiroNotRunning, PermissionError, Unknown } from "@phantomdeck/core";
import { MacAutomation, type ExecFile } from "../src/mac-automation";

const DIR = "/scripts/jxa";

function setup(reply: (args: string[]) => Promise<{ stdout: string; stderr: string }>) {
  const calls: { file: string; args: string[] }[] = [];
  const execFile: ExecFile = (file, args) => {
    calls.push({ file, args });
    return reply(args);
  };
  const slept: number[] = [];
  const auto = new MacAutomation({
    execFile,
    scriptsDir: DIR,
    sleep: async (ms) => void slept.push(ms),
  });
  return { auto, calls, slept };
}
const ok = (stdout = "ok") => async () => ({ stdout, stderr: "" });
const fail = (code: number, stderr: string) => async () => {
  throw { code, stderr };
};

describe("MacAutomation", () => {
  it("pressShortcut sends a character key as an argument array", async () => {
    const { auto, calls } = setup(ok());
    await auto.pressShortcut({ key: "d", modifiers: ["ctrl", "opt"] });
    expect(calls).toEqual([
      {
        file: "osascript",
        args: ["-l", "JavaScript", "/scripts/jxa/keystroke.js", "char", "d", "control", "option"],
      },
    ]);
  });

  it("pressShortcut sends named keys by key code", async () => {
    const { auto, calls } = setup(ok());
    await auto.pressShortcut({ key: "left", modifiers: ["cmd", "opt"] });
    expect(calls[0]!.args.slice(3)).toEqual(["code", "123", "command", "option"]);
  });

  it("activateKiro passes the bundle id and maps results", async () => {
    const a = setup(ok("ok"));
    expect(await a.auto.activateKiro()).toBe("ok");
    expect(a.calls[0]!.args).toEqual([
      "-l", "JavaScript", "/scripts/jxa/activate.js", "dev.kiro.desktop",
    ]);
    expect(await setup(ok("not-running")).auto.activateKiro()).toBe("not-running");
    expect(
      await setup(fail(1, "execution error: Application isn't running. (-600)")).auto.activateKiro(),
    ).toBe("not-running");
  });

  it("activateKiro rethrows other failures as classified errors", async () => {
    const { auto } = setup(fail(1, "Not authorized to send Apple events (-1743)"));
    await expect(auto.activateKiro()).rejects.toBeInstanceOf(PermissionError);
  });

  it("isKiroFrontmost compares the bundle id", async () => {
    expect(await setup(ok("dev.kiro.desktop")).auto.isKiroFrontmost()).toBe(true);
    expect(await setup(ok("com.apple.Terminal")).auto.isKiroFrontmost()).toBe(false);
    expect(await setup(ok("")).auto.isKiroFrontmost()).toBe(false);
  });

  it("notify passes text only as arguments, never inside a shell string", async () => {
    const { auto, calls } = setup(ok());
    const title = 'T"; rm -rf ~ #';
    const message = "it's `done` $(whoami)";
    await auto.notify(title, message);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.file).toBe("osascript");
    expect(calls[0]!.args).toEqual(["-l", "JavaScript", "/scripts/jxa/notify.js", title, message]);
    expect(calls[0]!.args[2]).not.toContain(message);
  });

  it("failures do not leak arguments or stderr", async () => {
    const { auto } = setup(fail(7, "boom secret-prompt-text"));
    const err = await auto.notify("t", "secret-prompt-text").catch((e) => e);
    expect(err).toBeInstanceOf(Unknown);
    expect(String(err.message)).not.toContain("secret-prompt-text");
  });

  it("delay uses the injected sleep", async () => {
    const { auto, slept, calls } = setup(ok());
    await auto.delay(250);
    expect(slept).toEqual([250]);
    expect(calls).toHaveLength(0);
  });

  it("unimplemented members throw", () => {
    const { auto } = setup(ok());
    expect(() => auto.pasteboard.readText()).toThrow(/not implemented/);
    expect(() => auto.captureFrame("/x")).toThrow(/not implemented/);
  });

  it("KiroNotRunning is exported by core", () => {
    expect(new KiroNotRunning().message).toMatch(/not running/);
  });
});
