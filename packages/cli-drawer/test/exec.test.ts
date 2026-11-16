import { describe, expect, it } from "vitest";
import { createExec, ExecError, type ExecFileFn } from "../src/io/exec";

type Call = { file: string; args: string[]; options: Parameters<ExecFileFn>[2]; stdinEnded: boolean };
type Outcome = { error?: Error & { code?: unknown; killed?: boolean; signal?: unknown }; stdout?: string; stderr?: string };

/** A fake `execFile` that records each call and answers with `outcome`. Starts no process. */
function fakeExecFile(outcome: Outcome = {}): { fn: ExecFileFn; calls: Call[] } {
  const calls: Call[] = [];
  const fn: ExecFileFn = (file, args, options, callback) => {
    const call: Call = { file, args, options, stdinEnded: false };
    calls.push(call);
    queueMicrotask(() => callback(outcome.error ?? null, outcome.stdout ?? "", outcome.stderr ?? ""));
    return {
      stdin: {
        end: () => {
          call.stdinEnded = true;
        },
        on: () => undefined,
      },
    };
  };
  return { fn, calls };
}

function errorWith(fields: Record<string, unknown>, name = "Error"): Error & { code?: unknown } {
  const e = new Error("x") as Error & Record<string, unknown>;
  e.name = name;
  Object.assign(e, fields);
  return e;
}

async function failure(p: Promise<unknown>): Promise<ExecError> {
  const e = await p.then(
    () => undefined,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(ExecError);
  return e as ExecError;
}

describe("exec wrapper (R26.4, R27.2)", () => {
  it("passes the program and argv unchanged, with no shell", async () => {
    const { fn, calls } = fakeExecFile({ stdout: "out", stderr: "err" });
    const args = ["-axo", "pid=,ppid=,tty=,comm=", "it's; $(x) `y`"];
    const result = await createExec(fn)("/bin/ps", args, { timeoutMs: 3000, maxBuffer: 4 * 1024 * 1024 });
    expect(result).toEqual({ stdout: "out", stderr: "err" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.file).toBe("/bin/ps");
    expect(calls[0]!.args).toEqual(args);
    expect(calls[0]!.args).not.toBe(args);
    expect(calls[0]!.options.shell).toBe(false);
  });

  it("closes stdin at once", async () => {
    const { fn, calls } = fakeExecFile();
    await createExec(fn)("/usr/bin/true", [], { maxBuffer: 1024 });
    expect(calls[0]!.stdinEnded).toBe(true);
  });

  it("applies timeout, maxBuffer and cwd; no timeout means 0", async () => {
    const { fn, calls } = fakeExecFile();
    const exec = createExec(fn);
    await exec("/usr/local/bin/kiro-cli", ["chat", "--list-models", "-f", "json"], {
      timeoutMs: 8000,
      maxBuffer: 1024 * 1024,
      cwd: "/Users/someone",
    });
    await exec("/usr/bin/osascript", ["-l", "JavaScript"], { maxBuffer: 64 * 1024 });
    expect(calls[0]!.options).toMatchObject({ timeout: 8000, maxBuffer: 1024 * 1024, cwd: "/Users/someone", encoding: "utf8" });
    expect(calls[1]!.options).toMatchObject({ timeout: 0, maxBuffer: 64 * 1024 });
    expect(calls[1]!.options).not.toHaveProperty("cwd");
  });

  it("passes the abort signal and refuses an already aborted call without starting", async () => {
    const { fn, calls } = fakeExecFile();
    const exec = createExec(fn);
    const live = new AbortController();
    await exec("/bin/ps", [], { maxBuffer: 1024, signal: live.signal });
    expect(calls[0]!.options.signal).toBe(live.signal);

    const done = new AbortController();
    done.abort();
    expect((await failure(exec("/bin/ps", [], { maxBuffer: 1024, signal: done.signal }))).kind).toBe("aborted");
    expect(calls).toHaveLength(1);
  });

  it("rejects a relative program, NUL in an argument or a bad limit without starting", async () => {
    const { fn, calls } = fakeExecFile();
    const exec = createExec(fn);
    expect((await failure(exec("ps", [], { maxBuffer: 1024 }))).kind).toBe("invalid");
    expect((await failure(exec("/bin/ps", ["a\0b"], { maxBuffer: 1024 }))).kind).toBe("invalid");
    expect((await failure(exec("/bin/ps", [], { maxBuffer: 0 }))).kind).toBe("invalid");
    expect((await failure(exec("/bin/ps", [], { maxBuffer: 1024, timeoutMs: -1 }))).kind).toBe("invalid");
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["timeout", errorWith({ killed: true, signal: "SIGTERM", code: null }), 3000],
    ["output-cap", errorWith({ code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" }), 3000],
    ["aborted", errorWith({ code: "ABORT_ERR" }, "AbortError"), 3000],
    ["exit", errorWith({ code: 2 }), 3000],
    ["start", errorWith({ code: "ENOENT" }), 3000],
  ] as const)("maps a %s failure", async (kind, error, timeoutMs) => {
    const { fn } = fakeExecFile({ error, stderr: "boom" });
    const e = await failure(createExec(fn)("/bin/ps", [], { maxBuffer: 1024, timeoutMs }));
    expect(e.kind).toBe(kind);
    expect(e.stderr).toBe("boom");
  });
});
