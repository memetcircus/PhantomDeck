import { createSilentLogger, type Logger } from "@phantomdeck/core";
import { describe, expect, it, vi } from "vitest";
import { createCliLog } from "../src/drawer/logging";
import { ExecError, type ExecOptions, type ExecPort } from "../src/io/exec";
import {
  createProcessResolver,
  PS_ARGS,
  PS_MAX_BUFFER,
  PS_PATH,
  PS_RETRY_MS,
  PS_TIMEOUT_MS,
  PS_WARN_INTERVAL_MS,
} from "../src/io/process-resolver";

/** A `ps` table: lease pid -> bun -> kiro-cli (with tty) -> shell. */
function table(chains: { lease: number; tty: string }[]): string {
  const lines: string[] = ["    1     0 ??       /sbin/launchd"];
  for (const c of chains) {
    lines.push(`${c.lease + 3}     1 ${c.tty} -zsh`);
    lines.push(`${c.lease + 2} ${c.lease + 3} ${c.tty} /Users/someone/.local/bin/kiro-cli`);
    lines.push(`${c.lease + 1} ${c.lease + 2} ${c.tty} bun`);
    lines.push(`${c.lease} ${c.lease + 1} ${c.tty} node`);
  }
  return `${lines.join("\n")}\n`;
}

interface Call {
  file: string;
  args: readonly string[];
  options: ExecOptions;
}

function fakeExec(stdout: () => string | Error) {
  const calls: Call[] = [];
  const exec: ExecPort = async (file, args, options) => {
    calls.push({ file, args, options });
    const out = stdout();
    if (out instanceof Error) throw out;
    return { stdout: out, stderr: "" };
  };
  return { exec, calls };
}

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

function recordingLog() {
  const base = createSilentLogger();
  const warn = vi.fn();
  const logger: Logger = { ...base, warn };
  return { log: createCliLog(logger), warn };
}

const A = { sessionId: "sess_a", pid: 100 };
const B = { sessionId: "sess_b", pid: 200 };
const C = { sessionId: "sess_c", pid: 300 };

describe("ProcessResolver", () => {
  it("runs /bin/ps with the fixed argv, timeout and output cap, and no shell option", async () => {
    const { exec, calls } = fakeExec(() => table([{ lease: 100, tty: "ttys001" }]));
    const r = createProcessResolver({ now: clock().now, exec });
    await r.resolve([A]);
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.file).toBe(PS_PATH);
    expect(call?.file).toBe("/bin/ps");
    expect(call?.args).toEqual(["-axo", "pid=,ppid=,tty=,comm="]);
    expect(call?.args).toEqual(PS_ARGS);
    expect(call?.options).toEqual({ timeoutMs: PS_TIMEOUT_MS, maxBuffer: PS_MAX_BUFFER });
    expect(PS_TIMEOUT_MS).toBe(3000);
    expect(PS_MAX_BUFFER).toBe(4 * 1024 * 1024);
    expect(call?.options).not.toHaveProperty("shell");
  });

  it("reads ps once for many new pids and resolves each tty", async () => {
    const { exec, calls } = fakeExec(() =>
      table([
        { lease: 100, tty: "ttys001" },
        { lease: 200, tty: "ttys002" },
        { lease: 300, tty: "ttys003" },
      ]),
    );
    const r = createProcessResolver({ now: clock().now, exec });
    const out = await r.resolve([A, B, C]);
    expect(calls).toHaveLength(1);
    expect(out).toEqual(
      new Map([
        ["sess_a", { tty: "ttys001", ambiguous: false }],
        ["sess_b", { tty: "ttys002", ambiguous: false }],
        ["sess_c", { tty: "ttys003", ambiguous: false }],
      ]),
    );
  });

  it("does not read ps when no pair is new, and reads again for a new pair or a new pid", async () => {
    const { exec, calls } = fakeExec(() =>
      table([
        { lease: 100, tty: "ttys001" },
        { lease: 200, tty: "ttys002" },
        { lease: 500, tty: "ttys005" },
      ]),
    );
    const c = clock();
    const r = createProcessResolver({ now: c.now, exec });
    await r.resolve([A]);
    c.advance(PS_RETRY_MS * 5);
    const again = await r.resolve([A]);
    expect(calls).toHaveLength(1);
    expect(again.get("sess_a")).toEqual({ tty: "ttys001", ambiguous: false });

    await r.resolve([A, B]);
    expect(calls).toHaveLength(2);
    const moved = await r.resolve([A, { sessionId: "sess_b", pid: 500 }]);
    expect(calls).toHaveLength(3);
    expect(moved.get("sess_b")).toEqual({ tty: "ttys005", ambiguous: false });
  });

  it("makes no read for an empty session list", async () => {
    const { exec, calls } = fakeExec(() => "");
    const r = createProcessResolver({ now: clock().now, exec });
    expect(await r.resolve([])).toEqual(new Map());
    expect(calls).toHaveLength(0);
  });

  it("retries an unresolved pair at most every 10 s", async () => {
    let text = table([]); // lease pid not in the table yet
    const { exec, calls } = fakeExec(() => text);
    const c = clock();
    const r = createProcessResolver({ now: c.now, exec });
    expect((await r.resolve([A])).get("sess_a")).toEqual({ tty: null, ambiguous: false });
    expect(calls).toHaveLength(1);

    text = table([{ lease: 100, tty: "ttys001" }]);
    c.advance(PS_RETRY_MS - 1);
    expect((await r.resolve([A])).get("sess_a")).toEqual({ tty: null, ambiguous: false });
    expect(calls).toHaveLength(1);

    c.advance(1);
    expect((await r.resolve([A])).get("sess_a")).toEqual({ tty: "ttys001", ambiguous: false });
    expect(calls).toHaveLength(2);

    c.advance(PS_RETRY_MS * 3);
    await r.resolve([A]);
    expect(calls).toHaveLength(2);
  });

  it("keeps the previous cache on failure and warns once per 10 minutes", async () => {
    let fail = false;
    const { exec, calls } = fakeExec(() =>
      fail ? new ExecError("timeout", null, "") : table([{ lease: 100, tty: "ttys001" }, { lease: 200, tty: "ttys002" }]),
    );
    const { log, warn } = recordingLog();
    const c = clock();
    const r = createProcessResolver({ now: c.now, exec, log });
    await r.resolve([A]);

    fail = true;
    const out = await r.resolve([A, B]);
    expect(calls).toHaveLength(2);
    expect(out.get("sess_a")).toEqual({ tty: "ttys001", ambiguous: false });
    expect(out.get("sess_b")).toEqual({ tty: null, ambiguous: false });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("cli process table read failed");

    for (let i = 0; i < 5; i += 1) {
      c.advance(PS_RETRY_MS);
      expect((await r.resolve([A, B])).get("sess_a")).toEqual({ tty: "ttys001", ambiguous: false });
    }
    expect(calls).toHaveLength(7);
    expect(warn).toHaveBeenCalledTimes(1);

    c.advance(PS_WARN_INTERVAL_MS);
    await r.resolve([A, B]);
    expect(warn).toHaveBeenCalledTimes(2);

    fail = false;
    c.advance(PS_RETRY_MS);
    expect((await r.resolve([A, B])).get("sess_b")).toEqual({ tty: "ttys002", ambiguous: false });
  });

  it("runs one ps at a time: concurrent calls share the running read", async () => {
    let release: (v: { stdout: string; stderr: string }) => void = () => {};
    let count = 0;
    const exec: ExecPort = () => {
      count += 1;
      return new Promise((resolve) => {
        release = resolve;
      });
    };
    const r = createProcessResolver({ now: clock().now, exec });
    const first = r.resolve([A]);
    const second = r.resolve([B]);
    await Promise.resolve();
    expect(count).toBe(1);
    release({ stdout: table([{ lease: 100, tty: "ttys001" }, { lease: 200, tty: "ttys002" }]), stderr: "" });
    expect((await first).get("sess_a")?.tty).toBe("ttys001");
    expect((await second).get("sess_b")?.tty).toBe("ttys002");
    expect(count).toBe(1);
  });

  it("marks sessions on one tty ambiguous, also across cached and new pairs", async () => {
    const { exec } = fakeExec(() => table([{ lease: 100, tty: "ttys001" }, { lease: 200, tty: "ttys001" }]));
    const r = createProcessResolver({ now: clock().now, exec });
    expect((await r.resolve([A])).get("sess_a")).toEqual({ tty: "ttys001", ambiguous: false });
    const out = await r.resolve([A, B]);
    expect(out.get("sess_a")).toEqual({ tty: "ttys001", ambiguous: true });
    expect(out.get("sess_b")).toEqual({ tty: "ttys001", ambiguous: true });
    expect((await r.resolve([B])).get("sess_b")).toEqual({ tty: "ttys001", ambiguous: false });
  });
});
