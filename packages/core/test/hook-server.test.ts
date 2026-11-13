import http from "node:http";
import net from "node:net";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHookServer, HOOK_BODY_LIMIT_BYTES, HOOK_CWD_MAX_LENGTH, type HookServer } from "../src/hooks/server";
import type { Logger } from "../src/logger";

interface Reply {
  status: number | "reset";
  headers: http.IncomingHttpHeaders;
  body: string;
}

function recordingLogger(): Logger & { calls: { level: string; args: unknown[] }[] } {
  const calls: { level: string; args: unknown[] }[] = [];
  const mk = (level: string) => (...args: unknown[]) => void calls.push({ level, args });
  return { calls, debug: mk("debug"), info: mk("info"), warn: mk("warn"), error: mk("error") };
}

function send(
  port: number,
  opts: { method?: string; path?: string; headers?: Record<string, string>; body?: Buffer | string },
): Promise<Reply> {
  return new Promise((resolve) => {
    const req = http.request(
      { host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path ?? "/", headers: opts.headers, agent: false },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString() }));
        res.on("error", () => resolve({ status: res.statusCode ?? "reset", headers: res.headers, body: "" }));
      },
    );
    req.on("error", () => resolve({ status: "reset", headers: {}, body: "" }));
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

let events: string[];
let logger: ReturnType<typeof recordingLogger>;
let server: HookServer;
let port: number;

beforeEach(async () => {
  events = [];
  logger = recordingLogger();
  server = createHookServer({
    port: 0,
    logger,
    onSubmit: (id) => void events.push(`submit:${id}`),
    onStop: (id) => void events.push(`stop:${id}`),
  });
  expect(await server.start()).toBe(true);
  port = server.port()!;
});

afterEach(async () => {
  await server.stop();
});

const SUBMIT = "/v1/hook/prompt-submit";
const STOP = "/v1/hook/agent-stop";

describe("hook server", () => {
  it("HS-1: binds 127.0.0.1 only", () => {
    expect(server.address()).toBe("127.0.0.1");
  });

  it("accepts a valid submit and stop with 204", async () => {
    const a = await send(port, { method: "POST", path: SUBMIT, body: JSON.stringify({ session_id: "sess_abc-1", prompt: "secret" }) });
    const b = await send(port, { method: "POST", path: STOP, headers: { Host: `localhost:${port}` }, body: "{}" });
    expect(a.status).toBe(204);
    expect(b.status).toBe(204);
    expect(events).toEqual(["submit:sess_abc-1", "stop:unknown"]);
  });

  it("allows an empty body and uses 'unknown'", async () => {
    expect((await send(port, { method: "POST", path: SUBMIT })).status).toBe(204);
    expect(events).toEqual(["submit:unknown"]);
  });

  it("health returns only the status flag", async () => {
    const r = await send(port, { path: "/v1/health" });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ status: "ok" });
  });

  it("returns 404 for unknown routes", async () => {
    expect((await send(port, { path: "/nope" })).status).toBe(404);
    expect((await send(port, { method: "POST", path: "/v1/hook/other" })).status).toBe(404);
    expect((await send(port, { path: "/v1/hook/__proto__" })).status).toBe(404);
  });

  it("HS-2: non-POST on a state route gives 405 with Allow: POST and no event", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("GET", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"),
        fc.constantFrom(SUBMIT, STOP),
        async (method, path) => {
          const r = await send(port, { method, path });
          expect(r.status).toBe(405);
          expect(r.headers.allow).toBe("POST");
        },
      ),
      { numRuns: 30 },
    );
    expect(events).toEqual([]);
  });

  it("GET never changes state on any route", async () => {
    for (const p of [SUBMIT, STOP, "/v1/health", "/", "/v1/hook/prompt-submit?session_id=x"]) {
      await send(port, { path: p });
    }
    expect(events).toEqual([]);
  });

  it("HS-3: any Origin header gives 403 on every route and method, no event", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ maxLength: 40 }).map((s) => s.replace(/[^\x21-\x7e]/g, "")),
        fc.constantFrom("GET", "POST", "PUT", "DELETE"),
        fc.constantFrom(SUBMIT, STOP, "/v1/health", "/unknown"),
        async (origin, method, path) => {
          const r = await send(port, { method, path, headers: { Origin: origin }, body: method === "POST" ? "{}" : undefined });
          expect(r.status).toBe(403);
        },
      ),
      { numRuns: 40 },
    );
    expect((await send(port, { method: "POST", path: SUBMIT, headers: { Origin: "" } })).status).toBe(403);
    expect(events).toEqual([]);
  });

  it("HS-4: any Host other than the two allowed values gives 403", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 30 }).map((s) => s.replace(/[^\x21-\x7e]/g, "a")),
        async (host) => {
          fc.pre(host !== `127.0.0.1:${port}` && host !== `localhost:${port}`);
          const r = await send(port, { method: "POST", path: SUBMIT, headers: { Host: host } });
          expect(r.status).toBe(403);
        },
      ),
      { numRuns: 30 },
    );
    for (const host of ["evil.example", `evil.example:${port}`, "127.0.0.1", `localhost:${port + 1}`, `[::1]:${port}`]) {
      expect((await send(port, { method: "POST", path: SUBMIT, headers: { Host: host } })).status).toBe(403);
    }
    expect(events).toEqual([]);
  });

  it("answers 400 for malformed JSON", async () => {
    const r = await send(port, { method: "POST", path: SUBMIT, body: "{not json" });
    expect(r.status).toBe(400);
    expect(events).toEqual([]);
  });

  it("rejects a body over the cap and keeps serving", async () => {
    const big = Buffer.alloc(HOOK_BODY_LIMIT_BYTES + 1, 0x61);
    const r = await send(port, { method: "POST", path: SUBMIT, body: big });
    expect([413, "reset"]).toContain(r.status);
    expect(events).toEqual([]);
    expect((await send(port, { path: "/v1/health" })).status).toBe(200);
  });

  it("rejects an oversized chunked body without content-length", async () => {
    const r = await new Promise<number | string>((resolve) => {
      const sock = net.connect(port, "127.0.0.1", () => {
        sock.write(`POST ${SUBMIT} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nTransfer-Encoding: chunked\r\n\r\n`);
        const chunk = Buffer.alloc(HOOK_BODY_LIMIT_BYTES, 0x61);
        for (let i = 0; i < 3; i++) sock.write(`${chunk.length.toString(16)}\r\n`), sock.write(chunk), sock.write("\r\n");
      });
      let data = "";
      sock.on("data", (d) => (data += d.toString()));
      sock.on("close", () => resolve(data.split(" ")[1] ?? "reset"));
      sock.on("error", () => resolve("reset"));
    });
    expect(["413", "reset"]).toContain(r);
    expect(events).toEqual([]);
  });

  it("HS-6: invalid session ids give 400 and no event", async () => {
    const invalid = fc.oneof(
      fc.string().filter((s) => !/^[A-Za-z0-9_-]{1,128}$/.test(s)),
      fc.constantFrom("../etc/passwd", "a/b", "", "x".repeat(129)),
      fc.oneof(fc.integer(), fc.constant(null), fc.boolean(), fc.constant({}), fc.constant([])),
    );
    await fc.assert(
      fc.asyncProperty(invalid, fc.constantFrom(SUBMIT, STOP), async (id, path) => {
        const r = await send(port, { method: "POST", path, body: JSON.stringify({ session_id: id }) });
        expect(r.status).toBe(400);
      }),
      { numRuns: 60 },
    );
    expect(events).toEqual([]);
  });

  it("HS-5: arbitrary bodies never crash the server", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.uint8Array({ maxLength: 2000 }).map((a) => Buffer.from(a)),
          fc.constant(Buffer.alloc(HOOK_BODY_LIMIT_BYTES + 100, 1)),
          fc.json().map((s) => Buffer.from(s)),
        ),
        fc.constantFrom(SUBMIT, STOP),
        async (body, path) => {
          const r = await send(port, { method: "POST", path, body });
          if (r.status !== "reset") expect([204, 400, 413]).toContain(r.status);
          expect((await send(port, { path: "/v1/health" })).status).toBe(200);
        },
      ),
      { numRuns: 40 },
    );
  });

  it("survives a garbage request line", async () => {
    await new Promise<void>((resolve) => {
      const sock = net.connect(port, "127.0.0.1", () => sock.write("G\x00T / HTTP/1.1\r\nHost: x\r\n\r\n"));
      sock.resume(); // an unread socket never emits "close"
      sock.on("close", () => resolve());
      sock.on("error", () => resolve());
    });
    expect((await send(port, { path: "/v1/health" })).status).toBe(200);
  });

  it("answers 500 when a callback throws, without logging the body", async () => {
    const log = recordingLogger();
    const s = createHookServer({
      port: 0,
      logger: log,
      onSubmit: () => {
        throw new Error("boom");
      },
      onStop: () => {},
    });
    await s.start();
    const r = await send(s.port()!, { method: "POST", path: SUBMIT, body: JSON.stringify({ session_id: "ok", prompt: "TOP-SECRET-PROMPT" }) });
    await s.stop();
    expect(r.status).toBe(500);
    expect(log.calls.some((c) => c.level === "warn")).toBe(true);
    expect(JSON.stringify(log.calls)).not.toContain("TOP-SECRET-PROMPT");
  });

  it("never logs prompt text, even at debug level", async () => {
    await send(port, { method: "POST", path: SUBMIT, body: JSON.stringify({ session_id: "s1", prompt: "TOP-SECRET-PROMPT" }) });
    expect(JSON.stringify(logger.calls)).not.toContain("TOP-SECRET-PROMPT");
  });

  it("logs port-in-use once and does not throw", async () => {
    const log = recordingLogger();
    const second = createHookServer({ port, logger: log, onSubmit: () => {}, onStop: () => {} });
    await expect(second.start()).resolves.toBe(false);
    expect(log.calls.filter((c) => c.level === "error")).toHaveLength(1);
    expect(second.port()).toBeUndefined();
    await expect(second.stop()).resolves.toBeUndefined();
    // The first server is unaffected.
    expect((await send(port, { path: "/v1/health" })).status).toBe(200);
  });
});
describe("hook server cwd forwarding", () => {
  it("passes an absolute cwd to the callback and ignores relative or control-character values", async () => {
    const seen: Array<string | undefined> = [];
    const s = createHookServer({ port: 0, logger: recordingLogger(), onSubmit: (_id, cwd) => void seen.push(cwd), onStop: () => {} });
    expect(await s.start()).toBe(true);
    const p = s.port()!;
    try {
      for (const cwd of ["/work/repo", "relative/path", "/bad\npath"]) {
        const r = await send(p, { method: "POST", path: SUBMIT, body: JSON.stringify({ session_id: "sess_abc-1", cwd }) });
        expect(r.status).toBe(204);
      }
    } finally {
      await s.stop();
    }
    expect(seen).toEqual(["/work/repo", undefined, undefined]);
  });

  it("drops a cwd longer than HOOK_CWD_MAX_LENGTH or of a non-string type, still accepts the event, and never logs cwd", async () => {
    const seen: Array<[string, string | undefined]> = [];
    const log = recordingLogger();
    const s = createHookServer({ port: 0, logger: log, onSubmit: (id, cwd) => void seen.push([id, cwd]), onStop: () => {} });
    expect(await s.start()).toBe(true);
    const p = s.port()!;
    const atLimit = "/" + "a".repeat(HOOK_CWD_MAX_LENGTH - 1);
    const overLimit = "/" + "b".repeat(HOOK_CWD_MAX_LENGTH);
    try {
      for (const cwd of [atLimit, overLimit, 42, null]) {
        const r = await send(p, { method: "POST", path: SUBMIT, body: JSON.stringify({ session_id: "sess_abc-1", cwd }) });
        expect(r.status).toBe(204);
      }
    } finally {
      await s.stop();
    }
    expect(seen).toEqual([
      ["sess_abc-1", atLimit],
      ["sess_abc-1", undefined],
      ["sess_abc-1", undefined],
      ["sess_abc-1", undefined],
    ]);
    expect(JSON.stringify(log.calls)).not.toContain("aaaa");
  });
});
