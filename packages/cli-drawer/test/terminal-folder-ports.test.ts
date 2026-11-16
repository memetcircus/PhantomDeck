import { describe, expect, it } from "vitest";
import { ExecError, type ExecOptions, type ExecPort, type ExecResult } from "../src/io/exec";
import { createFolderPort } from "../src/mac/folder-port";
import { OsaPortError } from "../src/mac/osascript";
import { CHOOSE_FOLDER, OPEN_WINDOW } from "../src/mac/scripts";
import { createTerminalPort, parseRunningApps } from "../src/mac/terminal-port";

type Call = { file: string; args: readonly string[]; options: ExecOptions };

/** A fake `ExecPort` that records each call and answers with `answer`. Starts no process. */
function fakeExec(answer: (call: Call) => ExecResult | Error): { exec: ExecPort; calls: Call[] } {
  const calls: Call[] = [];
  const exec: ExecPort = async (file, args, options) => {
    const call = { file, args: [...args], options };
    calls.push(call);
    const r = answer(call);
    if (r instanceof Error) throw r;
    return r;
  };
  return { exec, calls };
}
const ok = (stdout: string): ExecResult => ({ stdout, stderr: "" });

async function rejection(p: Promise<unknown>): Promise<OsaPortError> {
  const e = await p.then(
    () => undefined,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(OsaPortError);
  return e as OsaPortError;
}

const NASTY = "cd '/Users/me/a b' && '/opt/kiro-cli' \"$(rm -rf ~)\" `x` ${HOME}\n";

const PS_OUT = [
  "  1     0 ??       /sbin/launchd",
  "  812   1 ??       /Applications/iTerm.app/Contents/MacOS/iTerm2",
  "  900 812 ttys003  -zsh",
  "  950   1 ??       /Applications/My Tools/NotTerminal.app/Contents/MacOS/Helper",
  "",
].join("\n");

describe("TerminalPort.running", () => {
  it("reads the process table with the fixed /bin/ps argv, no AppleScript", async () => {
    const { exec, calls } = fakeExec(() => ok(PS_OUT));
    const running = await createTerminalPort({ exec }).running();
    expect([...running]).toEqual(["iterm2"]);
    expect(calls).toEqual([
      { file: "/bin/ps", args: ["-axo", "pid=,ppid=,tty=,comm="], options: { timeoutMs: 3000, maxBuffer: 4 * 1024 * 1024 } },
    ]);
  });

  it("finds Terminal.app from a system path and a comm with spaces", () => {
    const out = "  77 1 ??  /System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal\n" +
      "  78 1 ??  /Users/me/Apps Dir/iTerm.app/Contents/MacOS/iTerm2  \n";
    expect([...parseRunningApps(out)].sort()).toEqual(["iterm2", "terminal"]);
  });

  it("a failed process table read means nothing is running", async () => {
    const { exec } = fakeExec(() => new ExecError("timeout", null, ""));
    expect([...(await createTerminalPort({ exec }).running())]).toEqual([]);
  });
});

describe("TerminalPort.installed", () => {
  it("checks /Applications and ~/Applications bundles, with no child process", async () => {
    const { exec, calls } = fakeExec(() => ok(""));
    const seen: string[] = [];
    const dirs = new Set(["/Users/me/Applications/iTerm.app"]);
    const port = createTerminalPort({
      exec,
      home: "/Users/me",
      isDirectory: async (p) => {
        seen.push(p);
        return dirs.has(p);
      },
    });
    expect(await port.installed("iterm2")).toBe(true);
    expect(seen).toEqual(["/Applications/iTerm.app", "/Users/me/Applications/iTerm.app"]);
    dirs.clear();
    expect(await port.installed("iterm2")).toBe(false);
    dirs.add("/System/Applications/Utilities/Terminal.app");
    expect(await port.installed("terminal")).toBe(true);
    expect(calls).toEqual([]);
  });
});

describe("TerminalPort.openWindow", () => {
  it.each(["iterm2", "terminal"] as const)("%s: exact argv, command only as the last argv item", async (app) => {
    const { exec, calls } = fakeExec(() => ok('{"ok":true}\n'));
    await createTerminalPort({ exec }).openWindow(app, NASTY);
    expect(calls).toEqual([
      {
        file: "/usr/bin/osascript",
        args: ["-l", "JavaScript", "-e", OPEN_WINDOW[app], NASTY],
        options: { timeoutMs: 5000, maxBuffer: 64 * 1024 },
      },
    ]);
    expect(OPEN_WINDOW[app]).not.toContain(NASTY);
  });

  it("refuses an empty command without a call", async () => {
    const { exec, calls } = fakeExec(() => ok('{"ok":true}'));
    expect((await rejection(createTerminalPort({ exec }).openWindow("iterm2", ""))).failure).toEqual({ kind: "failed" });
    expect(calls).toEqual([]);
  });

  it("bad-argv, non-JSON output and an Automation error reject with a fixed failure", async () => {
    const port = (stdout: string | Error) => createTerminalPort({ exec: fakeExec(() => (typeof stdout === "string" ? ok(stdout) : stdout)).exec });
    expect((await rejection(port('{"ok":false,"error":"bad-argv"}').openWindow("terminal", "x"))).failure).toEqual({ kind: "failed" });
    expect((await rejection(port("not json").openWindow("terminal", "x"))).failure).toEqual({ kind: "failed" });
    expect((await rejection(port("[1]").openWindow("terminal", "x"))).failure).toEqual({ kind: "failed" });
    const denied = new ExecError("exit", 1, "execution error: Error: Not authorized to send Apple events to Terminal. (-1743)");
    expect((await rejection(port(denied).openWindow("terminal", "x"))).failure).toEqual({
      kind: "permission",
      permission: "automation",
      app: "Terminal.app",
    });
  });
});

describe("FolderPort.chooseFolder", () => {
  it("exact argv, default location only as argv, no timeout", async () => {
    const { exec, calls } = fakeExec(() => ok('{"path":"/Users/me/pick ed"}\n'));
    expect(await createFolderPort({ exec }).chooseFolder("/Users/me/last $(x)")).toBe("/Users/me/pick ed");
    expect(calls).toEqual([
      {
        file: "/usr/bin/osascript",
        args: ["-l", "JavaScript", "-e", CHOOSE_FOLDER, "/Users/me/last $(x)"],
        options: { maxBuffer: 64 * 1024 },
      },
    ]);
    expect(calls[0]!.options).not.toHaveProperty("timeoutMs");
  });

  it("cancel from the script JSON or from error -128", async () => {
    const json = fakeExec(() => ok('{"cancelled":true}'));
    expect(await createFolderPort({ exec: json.exec }).chooseFolder("")).toBe("cancelled");
    const exit = fakeExec(() => new ExecError("exit", 1, "execution error: Error: User canceled. (-128)"));
    expect(await createFolderPort({ exec: exit.exec }).chooseFolder("")).toBe("cancelled");
  });

  it("other output and errors reject", async () => {
    for (const stdout of ['{"path":""}', '{"path":3}', "{}", "oops"]) {
      const { exec } = fakeExec(() => ok(stdout));
      expect((await rejection(createFolderPort({ exec }).chooseFolder(""))).failure).toEqual({ kind: "failed" });
    }
    const denied = fakeExec(() => new ExecError("exit", 1, "Not authorized to send Apple events to System Events. (-1743)"));
    expect((await rejection(createFolderPort({ exec: denied.exec }).chooseFolder(""))).failure).toEqual({
      kind: "permission",
      permission: "automation",
      app: "System Events",
    });
  });
});
