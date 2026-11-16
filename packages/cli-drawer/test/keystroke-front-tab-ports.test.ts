/**
 * `TerminalPort.frontTab` and `KeystrokePort.sendFixed` over a fake
 * `ExecPort`. No osascript runs and nothing is typed.
 */
import { describe, expect, it } from "vitest";
import { ExecError, type ExecOptions, type ExecPort, type ExecResult } from "../src/io/exec";
import { createKeystrokePort } from "../src/mac/keystroke-port";
import { OsaPortError } from "../src/mac/osascript";
import { FRONT_TAB, SEND_FIXED, SEND_INTERRUPT, TERMINAL_BUNDLE_IDS } from "../src/mac/scripts";
import { createTerminalPort } from "../src/mac/terminal-port";
import { buildKeystrokes, type FixedCommand, type ModelId } from "../src/model/commands";

type Call = { file: string; args: readonly string[]; options: ExecOptions };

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
const OSA = { timeoutMs: 5000, maxBuffer: 64 * 1024 };
const ITERM_PS = "  812   1 ??  /Applications/iTerm.app/Contents/MacOS/iTerm2\n";
const TERM_PS = "  77 1 ??  /System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal\n";

async function rejection(p: Promise<unknown>): Promise<OsaPortError> {
  const e = await p.then(
    () => undefined,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(OsaPortError);
  return e as OsaPortError;
}

describe("TerminalPort.frontTab", () => {
  it("runs FRONT_TAB of the running app with no argv and normalizes the tty", async () => {
    const { exec, calls } = fakeExec((c) =>
      c.file === "/bin/ps" ? ok(ITERM_PS) : ok(JSON.stringify({ bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: "/dev/ttys004" })),
    );
    expect(await createTerminalPort({ exec }).frontTab()).toEqual({ bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: "ttys004" });
    expect(calls[1]).toEqual({ file: "/usr/bin/osascript", args: ["-l", "JavaScript", "-e", FRONT_TAB.iterm2], options: OSA });
    expect(calls).toHaveLength(2);
  });

  it("asks the other running app for the tty when that app is in front", async () => {
    const { exec, calls } = fakeExec((c) => {
      if (c.file === "/bin/ps") return ok(ITERM_PS + TERM_PS);
      if (c.args[3] === FRONT_TAB.iterm2) return ok(JSON.stringify({ bundleId: TERMINAL_BUNDLE_IDS.terminal, tty: null }));
      return ok(JSON.stringify({ bundleId: TERMINAL_BUNDLE_IDS.terminal, tty: "/dev/ttys007" }));
    });
    expect(await createTerminalPort({ exec }).frontTab()).toEqual({ bundleId: TERMINAL_BUNDLE_IDS.terminal, tty: "ttys007" });
    expect(calls.map((c) => c.args[3] ?? c.file)).toEqual(["/bin/ps", FRONT_TAB.iterm2, FRONT_TAB.terminal]);
  });

  it("another app in front: one script, null tty", async () => {
    const { exec, calls } = fakeExec((c) =>
      c.file === "/bin/ps" ? ok(ITERM_PS + TERM_PS) : ok(JSON.stringify({ bundleId: "com.apple.finder", tty: null })),
    );
    expect(await createTerminalPort({ exec }).frontTab()).toEqual({ bundleId: "com.apple.finder", tty: null });
    expect(calls).toHaveLength(2);
  });

  it("no Terminal_App running: no AppleScript at all (R26.3)", async () => {
    const { exec, calls } = fakeExec(() => ok("  1 0 ?? /sbin/launchd\n"));
    expect(await createTerminalPort({ exec }).frontTab()).toEqual({ bundleId: null, tty: null });
    expect(calls.map((c) => c.file)).toEqual(["/bin/ps"]);
  });

  it("bad output and permission errors reject with the fixed failure", async () => {
    const bad = fakeExec((c) => (c.file === "/bin/ps" ? ok(TERM_PS) : ok('{"bundleId":7}')));
    expect((await rejection(createTerminalPort({ exec: bad.exec }).frontTab())).failure).toEqual({ kind: "failed" });
    const denied = fakeExec((c) =>
      c.file === "/bin/ps"
        ? ok(TERM_PS)
        : new ExecError("exit", 1, "execution error: Not authorized to send Apple events to System Events. (-1743)"),
    );
    expect((await rejection(createTerminalPort({ exec: denied.exec }).frontTab())).failure).toEqual({
      kind: "permission",
      permission: "automation",
      app: "System Events",
    });
  });
});

const COMMANDS: FixedCommand[] = [
  { name: "voice" },
  { name: "compact" },
  { name: "tangent" },
  { name: "model", id: "claude-sonnet-5.5" as ModelId },
  { name: "enter" },
];

describe("KeystrokePort.sendFixed", () => {
  it.each(["iterm2", "terminal"] as const)("%s: exact argv, values only after the script, text from buildKeystrokes", async (app) => {
    for (const cmd of COMMANDS) {
      const { exec, calls } = fakeExec(() => ok('{"result":"sent"}\n'));
      const port = createKeystrokePort({ exec });
      expect(await port.sendFixed(cmd, { bundleId: TERMINAL_BUNDLE_IDS[app], tty: "/dev/ttys004" })).toBe("sent");
      expect(calls).toEqual([
        {
          file: "/usr/bin/osascript",
          args: ["-l", "JavaScript", "-e", SEND_FIXED[app], TERMINAL_BUNDLE_IDS[app], "ttys004", buildKeystrokes(cmd).text],
          options: OSA,
        },
      ]);
    }
  });

  it("maps guard-failed results to GuardFailures", async () => {
    for (const reason of ["not-terminal", "wrong-app", "wrong-tab"] as const) {
      const { exec } = fakeExec(() => ok(JSON.stringify({ result: `guard-failed:${reason}` })));
      expect(await createKeystrokePort({ exec }).sendFixed({ name: "voice" }, { bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: "ttys004" })).toBe(reason);
    }
  });

  it("an unknown bundle id or a bad tty runs nothing", async () => {
    const { exec, calls } = fakeExec(() => ok('{"result":"sent"}'));
    const port = createKeystrokePort({ exec });
    expect(await port.sendFixed({ name: "voice" }, { bundleId: "com.apple.finder", tty: "ttys004" })).toBe("not-terminal");
    expect(await port.sendFixed({ name: "voice" }, { bundleId: TERMINAL_BUNDLE_IDS.terminal, tty: "??" })).toBe("no-tty");
    expect(calls).toEqual([]);
  });

  it("a value that is not a Fixed_Command runs nothing", async () => {
    const { exec, calls } = fakeExec(() => ok('{"result":"sent"}'));
    const port = createKeystrokePort({ exec });
    for (const bad of [{ name: "prompt", text: "hi" }, { name: "model", id: "a b" }, { name: "voice", text: "x" }]) {
      const e = await rejection(port.sendFixed(bad as unknown as FixedCommand, { bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: "ttys004" }));
      expect(e.failure).toEqual({ kind: "failed" });
    }
    expect(calls).toEqual([]);
  });

  it("maps Accessibility and Automation errors (R17.5) and rejects bad output", async () => {
    const access = fakeExec(() => new ExecError("exit", 1, "System Events got an error: osascript is not allowed to send keystrokes. (1002)"));
    expect(
      (await rejection(createKeystrokePort({ exec: access.exec }).sendFixed({ name: "voice" }, { bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: "ttys004" }))).failure,
    ).toEqual({ kind: "permission", permission: "accessibility", app: "System Events" });
    const auto = fakeExec(() => new ExecError("exit", 1, "Not authorized to send Apple events to iTerm. (-1743)"));
    expect(
      (await rejection(createKeystrokePort({ exec: auto.exec }).sendFixed({ name: "voice" }, { bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: "ttys004" }))).failure,
    ).toEqual({ kind: "permission", permission: "automation", app: "iTerm2" });
    const bad = fakeExec(() => ok('{"result":"guard-failed:lol"}'));
    expect(
      (await rejection(createKeystrokePort({ exec: bad.exec }).sendFixed({ name: "voice" }, { bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: "ttys004" }))).failure,
    ).toEqual({ kind: "failed" });
  });
});

describe("KeystrokePort.sendInterrupt", () => {
  it.each(["iterm2", "terminal"] as const)("%s: exact argv, only the bundle id and the tty after the script", async (app) => {
    const { exec, calls } = fakeExec(() => ok('{"result":"sent"}\n'));
    expect(await createKeystrokePort({ exec }).sendInterrupt({ bundleId: TERMINAL_BUNDLE_IDS[app], tty: "/dev/ttys004" })).toBe("sent");
    expect(calls).toEqual([
      {
        file: "/usr/bin/osascript",
        args: ["-l", "JavaScript", "-e", SEND_INTERRUPT[app], TERMINAL_BUNDLE_IDS[app], "ttys004"],
        options: OSA,
      },
    ]);
  });

  it("maps guard-failed results, runs nothing for a bad bundle id or tty, maps permissions", async () => {
    for (const reason of ["not-terminal", "wrong-app", "wrong-tab"] as const) {
      const { exec } = fakeExec(() => ok(JSON.stringify({ result: `guard-failed:${reason}` })));
      expect(await createKeystrokePort({ exec }).sendInterrupt({ bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: "ttys004" })).toBe(reason);
    }
    const none = fakeExec(() => ok('{"result":"sent"}'));
    const port = createKeystrokePort({ exec: none.exec });
    expect(await port.sendInterrupt({ bundleId: "com.apple.finder", tty: "ttys004" })).toBe("not-terminal");
    expect(await port.sendInterrupt({ bundleId: TERMINAL_BUNDLE_IDS.terminal, tty: "??" })).toBe("no-tty");
    expect(none.calls).toEqual([]);
    const access = fakeExec(() => new ExecError("exit", 1, "System Events got an error: osascript is not allowed to send keystrokes. (1002)"));
    expect(
      (await rejection(createKeystrokePort({ exec: access.exec }).sendInterrupt({ bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: "ttys004" }))).failure,
    ).toEqual({ kind: "permission", permission: "accessibility", app: "System Events" });
    const bad = fakeExec(() => ok("{}"));
    expect(
      (await rejection(createKeystrokePort({ exec: bad.exec }).sendInterrupt({ bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: "ttys004" }))).failure,
    ).toEqual({ kind: "failed" });
  });
});
