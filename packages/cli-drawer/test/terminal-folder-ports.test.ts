import { describe, expect, it } from "vitest";
import { ExecError, type ExecOptions, type ExecPort, type ExecResult } from "../src/io/exec";
import { createFolderPort } from "../src/mac/folder-port";
import { OsaPortError } from "../src/mac/osascript";
import { CHOOSE_FOLDER, FOCUS_TTY, LIST_TTYS, OPEN_WINDOW, type TerminalApp } from "../src/mac/scripts";
import { AUTOMATION_PAUSE_MS, createListTabs, createTerminalPort, parseRunningApps } from "../src/mac/terminal-port";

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

const PS_BOTH = [
  "  812   1 ??  /Applications/iTerm.app/Contents/MacOS/iTerm2",
  "  813   1 ??  /System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal",
  "",
].join("\n");
const PS_CALL = { file: "/bin/ps", args: ["-axo", "pid=,ppid=,tty=,comm="], options: { timeoutMs: 3000, maxBuffer: 4 * 1024 * 1024 } };
const osaCall = (script: string, ...args: string[]) => ({
  file: "/usr/bin/osascript",
  args: ["-l", "JavaScript", "-e", script, ...args],
  options: { timeoutMs: 5000, maxBuffer: 64 * 1024 },
});
const AUTOMATION_DENIED = (app: string) =>
  new ExecError("exit", 1, `execution error: Error: Not authorized to send Apple events to ${app}. (-1743)`);

/** A fake exec that answers `ps` with `psOut` and osascript with `osa`. */
function terminalExec(psOut: string, osa: (call: Call) => ExecResult | Error) {
  return fakeExec((call) => (call.file === "/bin/ps" ? ok(psOut) : osa(call)));
}

describe("TerminalPort.listTtys", () => {
  it.each(["iterm2", "terminal"] as const)("%s: ps first, then LIST_TTYS with no argv; ttys normalized", async (app) => {
    const { exec, calls } = terminalExec(PS_BOTH, () =>
      ok('{"ttys":["/dev/ttys003","ttys004","/dev/ttys003","??","",7,"/dev/console"]}\n'),
    );
    expect(await createTerminalPort({ exec }).listTtys(app)).toEqual(["ttys003", "ttys004"]);
    expect(calls).toEqual([PS_CALL, osaCall(LIST_TTYS[app])]);
  });

  it("an app that is not running gets no AppleScript call (R26.3)", async () => {
    const { exec, calls } = terminalExec(PS_OUT, () => ok('{"ttys":["ttys001"]}'));
    expect(await createTerminalPort({ exec }).listTtys("terminal")).toEqual([]);
    expect(calls).toEqual([PS_CALL]);
  });

  it("bad-argv, a missing ttys array and non-JSON output reject with a fixed failure", async () => {
    for (const stdout of ['{"ok":false,"error":"bad-argv"}', '{"ttys":"ttys001"}', "nope"]) {
      const { exec } = terminalExec(PS_BOTH, () => ok(stdout));
      expect((await rejection(createTerminalPort({ exec }).listTtys("iterm2"))).failure).toEqual({ kind: "failed" });
    }
  });

  it("an Automation error pauses tab listing for that app for 60 s, not for the other app", async () => {
    let t = 1000;
    const deny = new Set<TerminalApp>(["terminal"]);
    const { exec, calls } = terminalExec(PS_BOTH, (call) => {
      const app = call.args[3] === LIST_TTYS.terminal ? "terminal" : "iterm2";
      return deny.has(app) ? AUTOMATION_DENIED("Terminal") : ok('{"ttys":["ttys009"]}');
    });
    const port = createTerminalPort({ exec, now: () => t });
    const denied = { kind: "permission", permission: "automation", app: "Terminal.app" };
    expect((await rejection(port.listTtys("terminal"))).failure).toEqual(denied);
    const osaCalls = () => calls.filter((c) => c.file === "/usr/bin/osascript").length;
    expect(osaCalls()).toBe(1);

    t += AUTOMATION_PAUSE_MS - 1;
    const before = calls.length;
    expect((await rejection(port.listTtys("terminal"))).failure).toEqual(denied);
    expect(calls.length).toBe(before); // no ps and no osascript during the pause
    expect(await port.listTtys("iterm2")).toEqual(["ttys009"]);

    t += 1;
    deny.clear();
    expect(await port.listTtys("terminal")).toEqual(["ttys009"]);
    expect(osaCalls()).toBe(3);
  });

  it("a non-permission failure starts no pause", async () => {
    let fail = true;
    const { exec } = terminalExec(PS_BOTH, () => (fail ? new ExecError("timeout", null, "") : ok('{"ttys":[]}')));
    const port = createTerminalPort({ exec, now: () => 0 });
    expect((await rejection(port.listTtys("iterm2"))).failure).toEqual({ kind: "timeout" });
    fail = false;
    expect(await port.listTtys("iterm2")).toEqual([]);
  });
});

describe("TerminalPort.focusTty", () => {
  it.each(["iterm2", "terminal"] as const)("%s: ps first, then FOCUS_TTY with the normalized tty as the only argv", async (app) => {
    const { exec, calls } = terminalExec(PS_BOTH, () => ok('{"result":"focused"}\n'));
    expect(await createTerminalPort({ exec }).focusTty(app, "/dev/ttys012")).toBe("focused");
    expect(calls).toEqual([PS_CALL, osaCall(FOCUS_TTY[app], "ttys012")]);
    expect(FOCUS_TTY[app]).not.toContain("ttys012");
  });

  it("not-found from the script, and for an app that is not running with no AppleScript call", async () => {
    const found = terminalExec(PS_BOTH, () => ok('{"result":"not-found"}'));
    expect(await createTerminalPort({ exec: found.exec }).focusTty("terminal", "ttys001")).toBe("not-found");
    const idle = terminalExec(PS_OUT, () => ok('{"result":"focused"}'));
    expect(await createTerminalPort({ exec: idle.exec }).focusTty("terminal", "ttys001")).toBe("not-found");
    expect(idle.calls).toEqual([PS_CALL]);
  });

  it("refuses a tty that does not normalize without any call", async () => {
    const { exec, calls } = terminalExec(PS_BOTH, () => ok('{"result":"focused"}'));
    for (const tty of ["", "??", "ttys1; rm -rf ~", "/dev/console"]) {
      expect((await rejection(createTerminalPort({ exec }).focusTty("iterm2", tty))).failure).toEqual({ kind: "failed" });
    }
    expect(calls).toEqual([]);
  });

  it("unknown output rejects; an Automation error maps to the app and pauses its tab listing", async () => {
    const odd = terminalExec(PS_BOTH, () => ok('{"result":"maybe"}'));
    expect((await rejection(createTerminalPort({ exec: odd.exec }).focusTty("iterm2", "ttys001"))).failure).toEqual({ kind: "failed" });
    const denied = terminalExec(PS_BOTH, () => AUTOMATION_DENIED("iTerm2"));
    const port = createTerminalPort({ exec: denied.exec, now: () => 0 });
    const failure = { kind: "permission", permission: "automation", app: "iTerm2" };
    expect((await rejection(port.focusTty("iterm2", "ttys001"))).failure).toEqual(failure);
    const before = denied.calls.length;
    expect((await rejection(port.listTtys("iterm2"))).failure).toEqual(failure);
    expect(denied.calls.length).toBe(before);
  });
});

describe("createListTabs", () => {
  it("maps each tty to its app over both apps; a failing app adds nothing", async () => {
    const answers: Record<TerminalApp, string[] | Error> = { iterm2: ["ttys001", "ttys002"], terminal: ["ttys002", "ttys003"] };
    const listTabs = createListTabs({
      listTtys: async (app) => {
        const a = answers[app];
        if (a instanceof Error) throw a;
        return a;
      },
    });
    expect([...(await listTabs())]).toEqual([
      ["ttys001", "iterm2"],
      ["ttys002", "iterm2"],
      ["ttys003", "terminal"],
    ]);
    answers.iterm2 = new OsaPortError({ kind: "timeout" });
    expect([...(await listTabs())]).toEqual([
      ["ttys002", "terminal"],
      ["ttys003", "terminal"],
    ]);
  });
});
