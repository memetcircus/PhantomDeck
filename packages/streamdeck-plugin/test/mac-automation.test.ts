import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  KiroNotRunning,
  PermissionError,
  QrPresentationError,
  Unknown,
  type ExecutableResolver,
} from "@phantomdeck/core";
import { MacAutomation, PASTEBOARD_MAX_BUFFER, SCRIPT_MAX_BUFFER, type ExecFile, type ExecOptions } from "../src/mac-automation";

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
const mediaResolver = (ffprobe = "/custom/ffprobe", ffmpeg = "/custom/ffmpeg"): ExecutableResolver => ({
  resolve: (name) => ({
    status: "found",
    path: name === "ffprobe" ? ffprobe : ffmpeg,
    source: "process-path",
  }),
});

const fail = (code: number, stderr: string) => async () => {
  throw { code, stderr };
};

describe("MacAutomation", () => {
  it("pressShortcut sends a character key as an argument array", async () => {
    const { auto, calls } = setup(ok());
    await auto.pressShortcut({ key: "d", modifiers: ["ctrl", "opt"] });
    expect(calls).toEqual([
      {
        file: "/usr/bin/osascript",
        args: ["-l", "JavaScript", "/scripts/jxa/keystroke.js", "char", "d", "control", "option"],
      },
    ]);
  });

  it("pressShortcut sends named keys by key code", async () => {
    const { auto, calls } = setup(ok());
    await auto.pressShortcut({ key: "left", modifiers: ["cmd", "opt"] });
    expect(calls[0]!.args.slice(3)).toEqual(["code", "123", "command", "option"]);
  });

  it("detects the numeric input flag emitted by macOS system_profiler", async () => {
    const { auto, calls } = setup(async () => ({
      stdout: JSON.stringify({
        SPAudioDataType: [{ _items: [{ coreaudio_device_input: 1 }] }],
      }),
      stderr: "",
    }));

    await expect(auto.hasAudioInput()).resolves.toBe(true);
    expect(calls).toEqual([{ file: "/usr/sbin/system_profiler", args: ["SPAudioDataType", "-json"] }]);
  });

  it("also detects the legacy textual input flag", async () => {
    const { auto } = setup(async () => ({
      stdout: JSON.stringify({ SPAudioDataType: [{ _items: [{ coreaudio_device_input: "Yes" }] }] }),
      stderr: "",
    }));

    await expect(auto.hasAudioInput()).resolves.toBe(true);
  });

  it("reports no audio input only for a valid report with no input device", async () => {
    const { auto } = setup(async () => ({
      stdout: JSON.stringify({ SPAudioDataType: [{ _items: [{ coreaudio_device_input: "No" }] }] }),
      stderr: "",
    }));

    await expect(auto.hasAudioInput()).resolves.toBe(false);
  });

  it("does not block Voice when the audio check command fails", async () => {
    const { auto } = setup(fail(1, "temporary system_profiler failure"));

    await expect(auto.hasAudioInput()).resolves.toBe(true);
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
    expect(calls[0]!.file).toBe("/usr/bin/osascript");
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

  it("shows the screen-record dialog through the static script and maps the choice", async () => {
    const { auto, calls } = setup(ok("Long"));
    await expect(auto.chooseScreenRecordMode()).resolves.toBe("long");
    expect(calls).toEqual([
      { file: "/usr/bin/osascript", args: ["-l", "JavaScript", "/scripts/jxa/screen-record-dialog.js"] },
    ]);
  });

  it("extractFrames probes dimensions and invokes ffmpeg with fps, scaling and portrait rotation", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pd-phone-frames-"));
    const calls: { file: string; args: string[]; timeout?: number }[] = [];
    const auto = new MacAutomation({
      executableResolver: mediaResolver(),
      execFile: async (file, args, options) => {
        calls.push({ file, args, timeout: options?.timeout });
        if (file === "/custom/ffprobe") return { stdout: "720x1280\n", stderr: "" };
        await writeFile(join(dir, "frame-00001.jpg"), "jpeg");
        await writeFile(join(dir, "frame-00002.jpg"), "jpeg");
        return { stdout: "", stderr: "" };
      },
    });
    try {
      await expect(auto.extractFrames("/upload/video.mov", dir)).resolves.toEqual([
        join(dir, "frame-00001.jpg"),
        join(dir, "frame-00002.jpg"),
      ]);
      expect(calls).toEqual([
        {
          file: "/custom/ffprobe",
          args: ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", "/upload/video.mov"],
          timeout: 10_000,
        },
        {
          file: "/custom/ffmpeg",
          args: ["-y", "-i", "/upload/video.mov", "-vf", "transpose=1,fps=1,scale=1280:-2", "-q:v", "4", join(dir, "frame-%05d.jpg")],
          timeout: 30_000,
        },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("falls back to landscape extraction when ffprobe rejects", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pd-phone-frames-fallback-"));
    const calls: { file: string; args: string[]; timeout?: number }[] = [];
    const auto = new MacAutomation({
      executableResolver: mediaResolver(),
      execFile: async (file, args, options) => {
        calls.push({ file, args, timeout: options?.timeout });
        if (file === "/custom/ffprobe") throw { code: 1, stderr: "invalid media" };
        await writeFile(join(dir, "frame-00001.jpg"), "jpeg");
        return { stdout: "", stderr: "" };
      },
    });
    try {
      await expect(auto.extractFrames("/upload/video.mp4", dir)).resolves.toEqual([
        join(dir, "frame-00001.jpg"),
      ]);
      expect(calls).toEqual([
        {
          file: "/custom/ffprobe",
          args: ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", "/upload/video.mp4"],
          timeout: 10_000,
        },
        {
          file: "/custom/ffmpeg",
          args: ["-y", "-i", "/upload/video.mp4", "-vf", "fps=1,scale=1280:-2", "-q:v", "4", join(dir, "frame-%05d.jpg")],
          timeout: 30_000,
        },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("falls back to landscape extraction when ffprobe returns unusable dimensions", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pd-phone-frames-fallback-"));
    const auto = new MacAutomation({
      executableResolver: mediaResolver(),
      execFile: async (file) => {
        if (file === "/custom/ffprobe") return { stdout: "not dimensions", stderr: "" };
        await writeFile(join(dir, "frame-00001.jpg"), "jpeg");
        return { stdout: "", stderr: "" };
      },
    });
    try {
      await expect(auto.extractFrames("/upload/video.mp4", dir)).resolves.toEqual([
        join(dir, "frame-00001.jpg"),
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("maps missing ffmpeg to the named tool error", async () => {
    const auto = new MacAutomation({
      executableResolver: mediaResolver(),
      execFile: async (file) => {
        if (file === "/custom/ffprobe") return { stdout: "1920x1080", stderr: "" };
        throw { code: "ENOENT", stderr: "" };
      },
    });
    await expect(auto.extractFrames("/upload/video.mp4", "/tmp/frames")).rejects.toMatchObject({
      name: "MissingToolError",
      tool: "ffmpeg",
    });
  });

  it("classifies an inaccessible Homebrew fallback as a GUI PATH mismatch", async () => {
    const auto = new MacAutomation({
      executableResolver: {
        resolve: (name) => ({
          status: "found",
          path: `/opt/homebrew/bin/${name}`,
          source: "homebrew-default",
        }),
      },
      execFile: async () => {
        throw { code: "ENOENT", stderr: "private launch detail" };
      },
    });

    await expect(auto.extractFrames("/upload/video.mp4", "/tmp/frames")).rejects.toMatchObject({
      name: "MissingToolError",
      tool: "ffmpeg",
      reason: "gui-path-mismatch",
    });
  });

  it("presents QR PNGs with Preview through separated open arguments", async () => {
    const calls: { file: string; args: string[] }[] = [];
    const auto = new MacAutomation({
      execFile: async (file, args) => {
        calls.push({ file, args });
        return { stdout: "", stderr: "" };
      },
    });
    await auto.presentPng("/private/phantomdeck-qr-a/phone-rec-upload.png");
    expect(calls).toEqual([{
      file: "/usr/bin/open",
      args: ["-a", "Preview", "/private/phantomdeck-qr-a/phone-rec-upload.png"],
    }]);
  });

  it("sanitizes Preview failures", async () => {
    const auto = new MacAutomation({
      execFile: async () => { throw { code: 1, stderr: "secret path" }; },
    });
    await expect(auto.presentPng("/private/secret.png")).rejects.toBeInstanceOf(QrPresentationError);
  });

  it("reads LocalHostName with scutil through an argument array", async () => {
    const { auto, calls } = setup(ok("Phantom-Mac\n"));
    await expect(auto.localHostName()).resolves.toBe("Phantom-Mac");
    expect(calls).toEqual([{ file: "/usr/sbin/scutil", args: ["--get", "LocalHostName"] }]);
  });

  it("treats a failed scutil lookup as an unavailable hostname", async () => {
    await expect(new MacAutomation({ execFile: async () => { throw { code: 1, stderr: "secret" }; } }).localHostName()).resolves.toBeUndefined();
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
  async function outputPath(): Promise<{ folder: string; path: string }> {
    const folder = await mkdtemp(join(tmpdir(), "phantomdeck-screenshot-test-"));
    return { folder, path: join(folder, "capture.png") };
  }

  it("captures a non-empty frame with secure screencapture arguments", async () => {
    const output = await outputPath();
    try {
      const calls: { file: string; args: string[]; timeout?: number }[] = [];
      const auto = new MacAutomation({
        screenshotTimeoutMs: 100,
        execFile: async (file, args, options) => {
          calls.push({ file, args, timeout: options?.timeout });
          await writeFile(output.path, "image");
          return { stdout: "", stderr: "" };
        },
      });

      await expect(auto.captureFrame(output.path)).resolves.toBeUndefined();
      expect(calls).toEqual([
        { file: "/usr/sbin/screencapture", args: ["-x", output.path], timeout: 100 },
      ]);
    } finally {
      await rm(output.folder, { recursive: true, force: true });
    }
  });

  it("classifies an empty frame as missing Screen Recording permission", async () => {
    const output = await outputPath();
    try {
      const auto = new MacAutomation({ execFile: async () => ({ stdout: "", stderr: "" }) });
      await expect(auto.captureFrame(output.path)).rejects.toEqual(new PermissionError("screen-recording"));
    } finally {
      await rm(output.folder, { recursive: true, force: true });
    }
  });

  it("captures to the explicit output path when screencapture writes a non-empty file", async () => {
    const output = await outputPath();
    try {
      const calls: { file: string; args: string[]; timeout?: number }[] = [];
      const auto = new MacAutomation({
        screenshotTimeoutMs: 100,
        execFile: async (file, args, options) => {
          calls.push({ file, args, timeout: options?.timeout });
          if (file === "/usr/sbin/screencapture") await writeFile(output.path, "image");
          return { stdout: "", stderr: "" };
        },
      });

      await expect(auto.captureRegion(output.path)).resolves.toBe(output.path);
      expect(calls).toEqual([
        { file: "/usr/sbin/screencapture", args: ["-i", output.path], timeout: 100 },
      ]);
    } finally {
      await rm(output.folder, { recursive: true, force: true });
    }
  });

  it("treats Escape as cancellation when screencapture exits without output", async () => {
    const output = await outputPath();
    try {
      const calls: { file: string; args: string[]; timeout?: number }[] = [];
      const auto = new MacAutomation({
        screenshotTimeoutMs: 100,
        execFile: async (file, args, options) => {
          calls.push({ file, args, timeout: options?.timeout });
          return { stdout: "", stderr: "" };
        },
      });

      await expect(auto.captureRegion(output.path)).resolves.toBe("cancelled");
      expect(calls).toEqual([
        { file: "/usr/sbin/screencapture", args: ["-i", output.path], timeout: 100 },
      ]);
    } finally {
      await rm(output.folder, { recursive: true, force: true });
    }
  });

  it("treats an empty output file as cancellation", async () => {
    const output = await outputPath();
    try {
      const auto = new MacAutomation({
        execFile: async () => {
          await writeFile(output.path, "");
          return { stdout: "", stderr: "" };
        },
      });

      await expect(auto.captureRegion(output.path)).resolves.toBe("cancelled");
    } finally {
      await rm(output.folder, { recursive: true, force: true });
    }
  });

  it("preserves screen-recording permission errors", async () => {
    const output = await outputPath();
    try {
      const auto = new MacAutomation({
        execFile: async () => {
          throw { code: 1, stderr: "screencapture: could not create image from display 1" };
        },
      });

      await expect(auto.captureRegion(output.path)).rejects.toBeInstanceOf(PermissionError);
    } finally {
      await rm(output.folder, { recursive: true, force: true });
    }
  });

  it("preserves other capture errors without leaking stderr", async () => {
    const output = await outputPath();
    try {
      const secret = "secret screenshot prompt";
      const auto = new MacAutomation({
        execFile: async () => {
          throw { code: 7, stderr: secret };
        },
      });

      const error = await auto.captureRegion(output.path).catch((value) => value);
      expect(error).toBeInstanceOf(Unknown);
      expect(String((error as Error).message)).not.toContain(secret);
    } finally {
      await rm(output.folder, { recursive: true, force: true });
    }
  });
});

describe("MacAutomation output caps", () => {
  const record = () => {
    const calls: { file: string; options: ExecOptions | undefined }[] = [];
    const execFile: ExecFile = async (file, _args, options) => {
      calls.push({ file, options });
      return { stdout: "", stderr: "" };
    };
    return { calls, auto: new MacAutomation({ execFile, scriptsDir: "/scripts/jxa" }) };
  };
  it("uses a small cap for status scripts, open and scutil", async () => {
    const { auto, calls } = record();
    await auto.notify("t", "m");
    await auto.presentPng("/tmp/a.png");
    await auto.localHostName();
    expect(calls.map((c) => c.options?.maxBuffer)).toEqual([SCRIPT_MAX_BUFFER, SCRIPT_MAX_BUFFER, SCRIPT_MAX_BUFFER]);
    expect(SCRIPT_MAX_BUFFER).toBeLessThanOrEqual(1024 * 1024);
  });
  it("keeps the large cap only for pasteboard snapshot, restore and text read", async () => {
    const { auto, calls } = record();
    await auto.pasteboard.readText();
    await auto.pasteboard.snapshot().catch(() => undefined);
    await auto.pasteboard.writeText("x");
    expect(calls[0]!.options?.maxBuffer).toBe(PASTEBOARD_MAX_BUFFER);
    expect(calls[1]!.options?.maxBuffer).toBe(PASTEBOARD_MAX_BUFFER);
    expect(calls[2]!.options?.maxBuffer).toBe(SCRIPT_MAX_BUFFER);
  });
});

describe("fileUrlToPath", () => {
  it("decodes a file URL to an absolute path", async () => {
    const { fileUrlToPath } = await import("../src/mac-automation");
    expect(fileUrlToPath("file:///Users/me/My%20Project/a.ts")).toBe("/Users/me/My Project/a.ts");
  });
  it.each(["", "https://x/a.ts", "untitled:Untitled-1", "file://host/a.ts"])("returns null for %j", async (url) => {
    const { fileUrlToPath } = await import("../src/mac-automation");
    expect(fileUrlToPath(url)).toBeNull();
  });
});
describe("Kiro workspace window", () => {
  it("raiseKiroWorkspace opens the folder in Kiro without a shell or a key", async () => {
    const { auto, calls } = setup(ok(""));
    await auto.raiseKiroWorkspace("/Users/me/My Project");
    expect(calls).toEqual([{ file: "/usr/bin/open", args: ["-b", "dev.kiro.desktop", "/Users/me/My Project"] }]);
  });
  it.each(["relative/dir", "-a", ""])("raiseKiroWorkspace refuses %j", async (folder) => {
    const { auto, calls } = setup(ok(""));
    await expect(auto.raiseKiroWorkspace(folder)).rejects.toThrow();
    expect(calls).toEqual([]);
  });
  it("kiroFrontWindowTitle runs the read-only title script", async () => {
    const { auto, calls } = setup(ok("tasks.md — PhantomDeck\n"));
    expect(await auto.kiroFrontWindowTitle()).toBe("tasks.md — PhantomDeck");
    expect(calls[0]!.args).toEqual(["-l", "JavaScript", "/scripts/jxa/front-window-title.js", "dev.kiro.desktop"]);
  });
});
describe("titleShowsFolder", () => {
  it.each([
    ["video-creation.md — PhantomDeck", "/Users/me/Projects/PhantomDeck", true],
    ["PhantomDeck", "/Users/me/Projects/PhantomDeck/", true],
    ["a — b — My Project", "/x/My Project", true],
    ["video-creation.md — PhantomDeck", "/Users/me/Projects/grid", false],
    ["PhantomDeckX — other", "/Users/me/Projects/PhantomDeck", false],
    ["", "/Users/me/Projects/PhantomDeck", false],
    ["PhantomDeck", "/", false],
  ])("%j with %j is %s", async (title, folder, expected) => {
    const { titleShowsFolder } = await import("../src/mac-automation");
    expect(titleShowsFolder(title, folder)).toBe(expected);
  });
});
