import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

  it("converts screenshots with a maximum width and JPEG quality", async () => {
    const calls: string[][] = [];
    const auto = new MacAutomation({
      scriptsDir: DIR,
      execFile: async (_file, args) => {
        calls.push(args);
        return {
          stdout: args[0] === "-g" ? "pixelWidth: 2400\\n" : "",
          stderr: "",
        };
      },
    });

    await auto.toJpeg("/capture.png", "/capture.jpg", 1920, 80);

    expect(calls).toEqual([
      ["-g", "pixelWidth", "/capture.png"],
      [
        "--setProperty", "format", "jpeg",
        "--setProperty", "formatOptions", "80",
        "--resampleWidth", "1920", "--out", "/capture.jpg", "/capture.png",
      ],
    ]);
  });

  it("unimplemented members throw", () => {
    const { auto } = setup(ok());
    expect(() => auto.captureFrame("/x")).toThrow(/not implemented/);
  });

  it("KiroNotRunning is exported by core", () => {
    expect(new KiroNotRunning().message).toMatch(/not running/);
  });
});

describe("MacAutomation pasteboard", () => {
  const SNAP = JSON.stringify({
    version: 1,
    items: [{ types: [{ type: "public.png", base64: "AAEC/w==" }] }],
  });
  function withInputs(reply: (args: string[]) => string) {
    const calls: { args: string[]; input?: string }[] = [];
    const execFile: ExecFile = async (_f, args, options) => {
      calls.push({ args, input: options?.input });
      return { stdout: reply(args), stderr: "" };
    };
    return { auto: new MacAutomation({ execFile, scriptsDir: DIR }), calls };
  }
  it("writeText sends the text only on stdin", async () => {
    const { auto, calls } = withInputs(() => "ok");
    await auto.pasteboard.writeText("secret $(rm -rf) \"x\"");
    expect(calls).toEqual([
      { args: ["-l", "JavaScript", "/scripts/jxa/pb-write-text.js"], input: "secret $(rm -rf) \"x\"" },
    ]);
  });
  it("writeFileRefs passes paths as arguments without stdin", async () => {
    const { auto, calls } = withInputs(() => "ok");
    await auto.pasteboard.writeFileRefs(["/tmp/a b.jpg", "/tmp/c.jpg"]);
    expect(calls).toEqual([
      {
        args: ["-l", "JavaScript", "/scripts/jxa/pb-write-file-refs.js", "/tmp/a b.jpg", "/tmp/c.jpg"],
        input: undefined,
      },
    ]);
  });
  it("readText keeps whitespace except one trailing newline", async () => {
    const { auto } = withInputs(() => "  hi \n\n");
    expect(await auto.pasteboard.readText()).toBe("  hi \n");
  });
  it("snapshot then restore sends the snapshot on stdin", async () => {
    const { auto, calls } = withInputs((args) => (args[2]!.endsWith("pb-snapshot.js") ? SNAP + "\n" : "ok"));
    const snap = await auto.pasteboard.snapshot();
    await auto.pasteboard.restore(snap);
    expect(calls[0]!.args).toEqual(["-l", "JavaScript", "/scripts/jxa/pb-snapshot.js"]);
    expect(calls[1]!.args).toEqual(["-l", "JavaScript", "/scripts/jxa/pb-restore.js"]);
    expect(JSON.parse(calls[1]!.input!)).toEqual(JSON.parse(SNAP));
  });
  it("restore rejects a malformed snapshot without running a script", async () => {
    const { auto, calls } = withInputs(() => "ok");
    await expect(auto.pasteboard.restore({ kind: "pasteboard-snapshot", data: "{}" })).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});

describe("MacAutomation screenshot capture", () => {
  it("accepts a new image with a non-English name from the configured folder", async () => {
    const folder = await mkdtemp(join(tmpdir(), "phantomdeck-screenshot-test-"));
    try {
      const calls: { file: string; args: string[]; timeout?: number }[] = [];
      const auto = new MacAutomation({
        screenshotFolder: folder,
        screenshotPollIntervalMs: 1,
        screenshotTimeoutMs: 100,
        sleep: async () => {},
        execFile: async (file, args, options) => {
          calls.push({ file, args, timeout: options?.timeout });
          if (file === "/usr/sbin/screencapture") {
            await writeFile(join(folder, "スクリーンショット.jpg"), "image");
          }
          return { stdout: "", stderr: "" };
        },
      });

      await expect(auto.captureRegion()).resolves.toBe(join(folder, "スクリーンショット.jpg"));
      expect(calls).toEqual([
        { file: "/usr/sbin/screencapture", args: ["-i"], timeout: 100 },
      ]);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("returns cancelled when capture creates no new supported image", async () => {
    const folder = await mkdtemp(join(tmpdir(), "phantomdeck-screenshot-test-"));
    try {
      const auto = new MacAutomation({
        screenshotFolder: folder,
        screenshotPollIntervalMs: 1,
        screenshotTimeoutMs: 100,
        sleep: async () => {},
        execFile: async () => ({ stdout: "", stderr: "" }),
      });

      await expect(auto.captureRegion()).resolves.toBe("cancelled");
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("reads the system screenshot folder and falls back to Desktop when unavailable", async () => {
    const calls: string[][] = [];
    const auto = new MacAutomation({
      screenshotPollIntervalMs: 1,
      screenshotTimeoutMs: 10,
      sleep: async () => {},
      execFile: async (_file, args) => {
        calls.push(args);
        return args[0] === "read"
          ? { stdout: "/tmp/screenshot-test\n", stderr: "" }
          : { stdout: "", stderr: "" };
      },
    });

    await expect(auto.captureRegion()).resolves.toBe("cancelled");
    expect(calls[0]).toEqual(["read", "com.apple.screencapture", "location"]);
    expect(calls[1]).toEqual(["-i"]);
  });
});
