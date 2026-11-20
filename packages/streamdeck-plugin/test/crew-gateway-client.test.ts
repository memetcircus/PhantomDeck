/**
 * GatewayClient and CrewCommands units against a mocked Gateway (fetch) and a
 * mocked ExecPort. No live Gateway and no real `kirocrew` run.
 */
import { describe, expect, it } from "vitest";
import type { Logger } from "@phantomdeck/core";
import type { ExecPort } from "@phantomdeck/cli-drawer";
import { createCrewCommands } from "../src/crew/commands";
import {
  GATEWAY_ORIGIN,
  createGatewayClient,
  parseSetCookie,
  ticketFromStdout,
  type FetchFn,
} from "../src/crew/gateway-client";
import { crewCards, parseSlotList } from "../src/crew/model";

const KIROCREW = "/opt/homebrew/bin/kirocrew";
const TICKETS = ["TICKET-one-SECRET", "TICKET-two-SECRET", "TICKET-three-SECRET"];
const COOKIE_VALUES = ["COOKIE-access-SECRET", "COOKIE-access2-SECRET", "COOKIE-access3-SECRET"];

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
}

function spyLogger(): Logger & { lines: string[] } {
  const lines: string[] = [];
  const rec = (level: string) => (message: string, ...meta: unknown[]) => {
    lines.push(`${level} ${message} ${JSON.stringify(meta)}`);
  };
  return { lines, debug: rec("debug"), info: rec("info"), warn: rec("warn"), error: rec("error") };
}

/** A scripted Gateway. `api` answers every `/api/*` call; the exchange sets one cookie per ticket. */
function world(api: (call: Call, n: number) => Response | Error) {
  const calls: Call[] = [];
  const execCalls: string[][] = [];
  let minted = 0;
  let apiCount = 0;
  const exec: ExecPort = async (file, args) => {
    expect(file).toBe(KIROCREW);
    execCalls.push([...args]);
    const t = TICKETS[minted++] ?? "TICKET-x";
    return { stdout: `Open: http://localhost:5476/?token=${t}\n`, stderr: "warning: config SECRET-STDERR\n" };
  };
  const fetchFn: FetchFn = async (url, init) => {
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    const call = { url, method: init.method ?? "GET", headers };
    calls.push(call);
    const u = new URL(url);
    if (u.pathname === "/" && u.searchParams.has("token")) {
      const i = TICKETS.indexOf(u.searchParams.get("token")!);
      return new Response(null, {
        status: 200,
        headers: [
          ["set-cookie", `mc_access=${COOKIE_VALUES[i]}; Path=/; HttpOnly`],
          ["set-cookie", `mc_refresh_5476=REFRESH-SECRET; Path=/api/auth; HttpOnly`],
        ],
      });
    }
    const r = api(call, apiCount++);
    if (r instanceof Error) throw r;
    return r;
  };
  return { calls, execCalls, exec, fetchFn, apiCalls: () => calls.filter((c) => c.url.includes("/api/")) };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("ticket and cookie parsing", () => {
  it("takes the token query value of the printed URL", () => {
    expect(ticketFromStdout("Dashboard link:\nhttp://localhost:5476/?token=abc.DEF-1\n")).toBe("abc.DEF-1");
    expect(ticketFromStdout("no url here")).toBeNull();
  });
  it("reads name, value and Path of a Set-Cookie line", () => {
    expect(parseSetCookie("a=b; Path=/api/auth; HttpOnly")).toEqual({ name: "a", value: "b", path: "/api/auth" });
    expect(parseSetCookie("a=b")).toEqual({ name: "a", value: "b", path: "/" });
    expect(parseSetCookie("=b")).toBeNull();
  });
});

describe("GatewayClient", () => {
  it("mints with kirocrew token --ttl 15m, exchanges the ticket and sends Origin and Cookie on every /api call", async () => {
    const w = world((c) => (c.url.endsWith("/api/status") ? json({ version: "0.12.2" }) : json([])));
    const client = createGatewayClient({ kirocrewPath: KIROCREW, exec: w.exec, logger: spyLogger(), fetch: w.fetchFn });
    expect(await client.status()).toEqual({ ok: true, value: { version: "0.12.2" } });
    expect(await client.slots()).toEqual({ ok: true, value: [] });
    expect(w.execCalls).toEqual([["token", "--ttl", "15m"]]);
    const exchange = w.calls[0]!;
    expect(exchange.url).toBe(`${GATEWAY_ORIGIN}/?token=${TICKETS[0]}`);
    expect(exchange.headers.origin).toBe(GATEWAY_ORIGIN);
    expect(w.apiCalls()).toHaveLength(2);
    for (const c of w.apiCalls()) {
      expect(c.headers.origin).toBe(GATEWAY_ORIGIN);
      // The refresh cookie is scoped to /api/auth and is not sent to other routes.
      expect(c.headers.cookie).toBe(`mc_access=${COOKIE_VALUES[0]}`);
      expect(c.url).not.toContain("token=");
    }
  });

  it("ignores stderr of the mint (the ticket comes from stdout only)", async () => {
    const exec: ExecPort = async () => ({ stdout: "", stderr: "http://localhost:5476/?token=FROM-STDERR" });
    const fetchFn: FetchFn = async () => {
      throw new Error("must not fetch");
    };
    const client = createGatewayClient({ kirocrewPath: KIROCREW, exec, logger: spyLogger(), fetch: fetchFn });
    expect(await client.slots()).toEqual({ ok: false, reason: "auth" });
  });

  it.each([401, 403])("re-mints once on %i and retries the call", async (code) => {
    const w = world((_c, n) => (n === 0 ? new Response(null, { status: code }) : json([])));
    const client = createGatewayClient({ kirocrewPath: KIROCREW, exec: w.exec, logger: spyLogger(), fetch: w.fetchFn });
    expect(await client.slots()).toEqual({ ok: true, value: [] });
    expect(w.execCalls).toHaveLength(2);
    expect(w.apiCalls()[1]!.headers.cookie).toBe(`mc_access=${COOKIE_VALUES[1]}`);
  });

  it("reports auth after a second 403 with no third mint", async () => {
    const w = world(() => new Response(null, { status: 403 }));
    const client = createGatewayClient({ kirocrewPath: KIROCREW, exec: w.exec, logger: spyLogger(), fetch: w.fetchFn });
    expect(await client.slots()).toEqual({ ok: false, reason: "auth" });
    expect(w.execCalls).toHaveLength(2);
    expect(w.apiCalls()).toHaveLength(2);
  });

  it("backs off minting after auth failures: 30 s, doubling to 5 min, reset on success", async () => {
    let clock = 0;
    let healthy = false;
    const w = world(() => (healthy ? json([]) : new Response(null, { status: 403 })));
    const client = createGatewayClient({ kirocrewPath: KIROCREW, exec: w.exec, logger: spyLogger(), fetch: w.fetchFn, now: () => clock });
    expect(await client.slots()).toEqual({ ok: false, reason: "auth" });
    expect(w.execCalls).toHaveLength(2); // the single re-mint stays
    clock = 29_000;
    expect(await client.slots()).toEqual({ ok: false, reason: "auth" });
    expect(w.execCalls).toHaveLength(2); // cooldown: no mint
    clock = 30_000;
    await client.slots();
    expect(w.execCalls).toHaveLength(4); // login plus the single re-mint, then refused again
    clock = 30_000 + 59_000;
    await client.slots();
    expect(w.execCalls).toHaveLength(4); // doubled to 60 s
    for (let i = 0; i < 12; i += 1) {
      clock += 400_000;
      await client.slots();
    }
    const before = w.execCalls.length;
    clock += 299_000; // capped at 5 min
    await client.slots();
    expect(w.execCalls).toHaveLength(before);
    clock += 1_000;
    healthy = true;
    expect(await client.slots()).toEqual({ ok: true, value: [] });
    healthy = false;
    clock += 1_000_000;
    await client.slots();
    clock += 29_000; // reset: back to 30 s
    const after = w.execCalls.length;
    await client.slots();
    expect(w.execCalls).toHaveLength(after);
  });
  it.each([
    ["connection error", () => new TypeError("fetch failed")],
    ["404", () => new Response(null, { status: 404 })],
    ["400", () => new Response(null, { status: 400 })],
  ])("goes offline on %s", async (_name, answer) => {
    const w = world(() => answer());
    const client = createGatewayClient({ kirocrewPath: KIROCREW, exec: w.exec, logger: spyLogger(), fetch: w.fetchFn });
    expect(await client.slots()).toEqual({ ok: false, reason: "offline" });
    expect(await client.status()).toEqual({ ok: false, reason: "offline" });
  });

  it("goes offline when the request times out", async () => {
    const exec: ExecPort = async () => ({ stdout: "http://localhost:5476/?token=T", stderr: "" });
    const fetchFn: FetchFn = (_url, init) =>
      new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
    const client = createGatewayClient({ kirocrewPath: KIROCREW, exec, logger: spyLogger(), fetch: fetchFn, timeoutMs: 20 });
    expect(await client.slots()).toEqual({ ok: false, reason: "offline" });
  });

  it.each(["0.11.9", "0.12", "garbage"])("rejects version %s", async (version) => {
    const w = world(() => json({ version }));
    const client = createGatewayClient({ kirocrewPath: KIROCREW, exec: w.exec, logger: spyLogger(), fetch: w.fetchFn });
    expect(await client.status()).toEqual({ ok: false, reason: "version" });
  });

  it("fails with auth and fetches nothing when kirocrew is missing", async () => {
    const w = world(() => json([]));
    const client = createGatewayClient({ kirocrewPath: undefined, exec: w.exec, logger: spyLogger(), fetch: w.fetchFn });
    expect(await client.slots()).toEqual({ ok: false, reason: "auth" });
    expect(w.calls).toHaveLength(0);
  });

  it("parses slot rows to the read fields and keeps only the message count", async () => {
    const row = {
      key: "s1",
      title: "Fix login",
      mode: "session",
      running: true,
      needs_input: false,
      pending_approval: false,
      last_activity_ts: null,
      messages: [{ text: "PROMPT-SECRET" }],
      last_message: "PROMPT-SECRET",
    };
    const w = world(() => json({ slots: [row, { key: 1 }] }));
    const client = createGatewayClient({ kirocrewPath: KIROCREW, exec: w.exec, logger: spyLogger(), fetch: w.fetchFn });
    expect(await client.slots()).toEqual({
      ok: true,
      value: [{ key: "s1", title: "Fix login", mode: "session", running: true, needs_input: false, pending_approval: false, messageCount: 1 }],
    });
  });

  it("stops with one POST and no body", async () => {
    const w = world(() => json({ ok: true, info: "not running" }));
    const client = createGatewayClient({ kirocrewPath: KIROCREW, exec: w.exec, logger: spyLogger(), fetch: w.fetchFn });
    expect(await client.stop("Grid_Session_1")).toEqual({ ok: true, value: undefined });
    const posts = w.apiCalls();
    expect(posts).toHaveLength(1);
    expect(posts[0]!.method).toBe("POST");
    expect(posts[0]!.url).toBe(`${GATEWAY_ORIGIN}/api/chat/slots/Grid_Session_1/stop`);
  });

  it("never logs the ticket, cookies or kirocrew output", async () => {
    const logger = spyLogger();
    const answers: (Response | Error)[] = [
      new Response(null, { status: 403 }),
      new Response(null, { status: 403 }),
      new TypeError(`fetch failed ${GATEWAY_ORIGIN}/?token=${TICKETS[0]}`),
      json({ version: "0.12.2" }),
      new Response(null, { status: 500 }),
    ];
    const w = world((_c, n) => answers[n] ?? json([]));
    const client = createGatewayClient({ kirocrewPath: KIROCREW, exec: w.exec, logger, fetch: w.fetchFn });
    await client.slots();
    await client.slots();
    await client.status();
    await client.stop("a1");
    await client.slots();
    const commands = createCrewCommands({
      kirocrewPath: KIROCREW,
      exec: async () => ({ stdout: "OPEN-STDOUT-SECRET", stderr: "OPEN-STDERR-SECRET" }),
      logger,
    });
    await commands.open("a1");
    const text = logger.lines.join("\n");
    expect(logger.lines.length).toBeGreaterThan(0);
    expect(text).not.toMatch(/SECRET|token=/);
  });
});

describe("CrewCommands", () => {
  it("runs kirocrew open <slot_key> through the ExecPort", async () => {
    const calls: [string, string[]][] = [];
    const commands = createCrewCommands({
      kirocrewPath: KIROCREW,
      exec: async (file, args) => {
        calls.push([file, [...args]]);
        return { stdout: "", stderr: "" };
      },
      logger: spyLogger(),
    });
    expect(await commands.open("member-x.y:z")).toBe(true);
    expect(calls).toEqual([[KIROCREW, ["open", "member-x.y:z"]]]);
  });

  it("returns false when the command fails", async () => {
    const commands = createCrewCommands({
      kirocrewPath: KIROCREW,
      exec: async () => {
        throw new Error("exit 1");
      },
      logger: spyLogger(),
    });
    expect(await commands.open("a1")).toBe(false);
  });
});

describe("crewCards", () => {
  it("reads the Crew app sort key: last_turn_ts, else last_ts, else created", () => {
    const rows = parseSlotList([
      { key: "a", running: false, needs_input: false, pending_approval: false, last_turn_ts: "2026-11-07T11:18:40Z", last_ts: "2026-01-01T00:00:00Z" },
      { key: "b", running: false, needs_input: false, pending_approval: false, last_ts: "2026-11-06T00:00:00Z", created: "2026-01-01T00:00:00Z" },
      { key: "c", running: false, needs_input: false, pending_approval: false, created: "2026-10-07T09:56:22+03:00" },
      { key: "d", running: false, needs_input: false, pending_approval: false, last_ts: "nope" },
    ])!;
    expect(rows.map((r) => r.activityMs)).toEqual([Date.parse("2026-11-07T11:18:40Z"), Date.parse("2026-11-06T00:00:00Z"), Date.parse("2026-10-07T09:56:22+03:00"), undefined]);
  });
  it("orders approval rows, then running rows, then only the 6 newest other rows", () => {
    const base = { running: false, needs_input: false, pending_approval: false };
    const rows = parseSlotList([
      ...Array.from({ length: 8 }, (_, i) => ({ key: `r${i}`, ...base, last_ts: `2026-11-1${i}T00:00:00Z` })),
      { key: "old-run", ...base, running: true, last_ts: "2026-01-01T00:00:00Z" },
      { key: "old-appr", ...base, pending_approval: true, running: true, last_ts: "2026-01-01T00:00:00Z" },
    ])!;
    expect(crewCards(rows).map((c) => c.slotKey)).toEqual(["old-appr", "old-run", "r7", "r6", "r5", "r4", "r3", "r2"]);
  });
  it("hides Bot threads and names untitled rows Crew", () => {
    const rows = parseSlotList([
      { key: "m", mode: "member", running: true, needs_input: false, pending_approval: true },
      { key: "b", title: "  ", running: false, needs_input: false, pending_approval: false, created: "2026-11-18T00:00:00Z" },
      { key: "a", title: "Ship it", running: true, needs_input: false, pending_approval: false },
      { key: "c", title: "Ask", running: false, needs_input: false, pending_approval: true },
    ])!;
    expect(crewCards(rows)).toEqual([
      { slotKey: "c", name: "Ask", state: "waiting" },
      { slotKey: "a", name: "Ship it", state: "working" },
      { slotKey: "b", name: "Crew", state: "idle", activityMs: Date.parse("2026-11-18T00:00:00Z") },
    ]);
  });
});
