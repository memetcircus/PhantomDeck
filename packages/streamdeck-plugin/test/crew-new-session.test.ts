/**
 * Crew New Session key (0,1) against a mocked Gateway (fetch) and a mocked
 * ExecPort. Fake timers drive the poll loop. No live Gateway, no real `kirocrew` run.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawerContribution, DrawerNav } from "@phantomdeck/core";
import { createSilentLogger } from "@phantomdeck/core";
import type { ExecPort } from "@phantomdeck/cli-drawer";
import { createPluginDrawers } from "../src/cli-wiring";
import { CREW_DRAWER, installCrewDrawer } from "../src/crew-wiring";
import { CREW_DRAWER_PAGE, CREW_NEW_SESSION_ID, CREW_SLOT_IDS } from "../src/crew/drawer";
import type { FetchFn } from "../src/crew/gateway-client";
import { CREW_CARD_COUNT, parseSlotRow } from "../src/crew/model";
import { NEW_SESSION_DEBOUNCE_MS } from "../src/crew/new-session";
const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const KIROCREW = "/Users/test/.local/bin/kirocrew";
const nav: DrawerNav = { close: () => {}, openSub: () => {}, closeSub: () => {} };
type Row = Record<string, unknown>;
const row = (key: string, over: Row = {}): Row => ({
  key,
  title: key,
  running: false,
  needs_input: false,
  pending_approval: false,
  ...over,
});
const emptyRow = (key: string, over: Row = {}): Row => row(key, { title: "New Session\u2026", messages: [], ...over });
interface Post {
  path: string;
  body: string | undefined;
  headers: Record<string, string>;
}
function world(opts: { createdBody?: unknown; createStatuses?: number[] } = {}) {
  const state = { online: true, rows: [] as Row[], createStatuses: [...(opts.createStatuses ?? [])] };
  const posts: Post[] = [];
  const execCalls: string[][] = [];
  const exec: ExecPort = vi.fn(async (file: string, args: readonly string[]) => {
    expect(file).toBe(KIROCREW);
    execCalls.push([...args]);
    return { stdout: args[0] === "token" ? "http://localhost:5476/?token=T1\n" : "", stderr: "" };
  });
  const fetchFn: FetchFn = async (url, init) => {
    const u = new URL(url);
    if (!state.online) throw new Error("ECONNREFUSED");
    if (init.method === "POST") {
      posts.push({ path: u.pathname, body: init.body as string | undefined, headers: init.headers as Record<string, string> });
      if (u.pathname === "/api/chat/slots") {
        const status = state.createStatuses.shift() ?? 200;
        if (status !== 200) return new Response(null, { status });
        return new Response(JSON.stringify(opts.createdBody ?? { key: "created-1" }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    }
    if (u.pathname === "/") return new Response(null, { status: 200, headers: [["set-cookie", "mc_access=C1; Path=/"]] });
    if (u.pathname === "/api/status") return new Response(JSON.stringify({ version: "0.12.2" }), { status: 200 });
    if (u.pathname === "/api/chat/slots") return new Response(JSON.stringify(state.rows), { status: 200 });
    return new Response(null, { status: 404 });
  };
  const registry = createPluginDrawers(ICONS_DIR);
  const logs: string[] = [];
  const base = createSilentLogger();
  const handle = installCrewDrawer({
    registry,
    host: { setAlert: vi.fn() },
    logger: { ...base, info: (m: string) => void logs.push(m), debug: () => {}, warn: (m: string) => void logs.push(m), error: (m: string) => void logs.push(m) },
    timer: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    now: () => Date.now(),
    resolveTool: () => ({ status: "found", path: KIROCREW, source: "extra-dir" }),
    exec,
    fetch: fetchFn,
  });
  const drawer = registry.contribution(CREW_DRAWER) as DrawerContribution;
  const opens = () => execCalls.filter((c) => c[0] === "open");
  const creates = () => posts.filter((p) => p.path === "/api/chat/slots");
  const press = async () => {
    const p = drawer.onPress(CREW_NEW_SESSION_ID, nav);
    await vi.advanceTimersByTimeAsync(0);
    return p;
  };
  return { state, posts, execCalls, handle, drawer, opens, creates, press, logs };
}
const flush = () => vi.advanceTimersByTimeAsync(0);
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 19, 18, 5, 9));
});
afterEach(() => {
  vi.useRealTimers();
});
describe("Crew drawer layout with the New Session key", () => {
  it("has BACK at 0, New Session at (0,1) and 13 session slots", () => {
    expect(CREW_CARD_COUNT).toBe(13);
    expect(CREW_SLOT_IDS).toHaveLength(13);
    expect(CREW_DRAWER_PAGE).toHaveLength(15);
    expect(CREW_DRAWER_PAGE[0]!.kind).toBe("back");
    expect(CREW_DRAWER_PAGE[1]).toMatchObject({ id: CREW_NEW_SESSION_ID, kind: "custom", art: "new_session" });
    expect(CREW_DRAWER_PAGE.slice(2).map((k) => k.id)).toEqual([...CREW_SLOT_IDS]);
  });
  it("keeps the message count of a row and nothing of its text", () => {
    const base = { key: "a", running: false, needs_input: false, pending_approval: false };
    expect(parseSlotRow({ ...base, messages: [{ content: "secret" }, { content: "x" }] })).toMatchObject({ messageCount: 2 });
    expect(parseSlotRow({ ...base, messages: 3 })).toMatchObject({ messageCount: 3 });
    expect(parseSlotRow({ ...base, total: 4 })).toMatchObject({ messageCount: 4 });
    expect(JSON.stringify(parseSlotRow({ ...base, messages: [{ content: "secret" }] }))).not.toContain("secret");
    expect(parseSlotRow({ ...base, orchestrating: true })).toMatchObject({ orchestrating: true });
  });
});
describe("Crew New Session press", () => {
  it("reuses an empty slot: no create, opens its key", async () => {
    const w = world();
    w.state.rows = [row("busy", { running: true }), emptyRow("e1")];
    w.handle.start();
    await flush();
    const result = await w.press();
    expect(result).toEqual({ feedback: "ok" });
    expect(w.creates()).toHaveLength(0);
    expect(w.opens()).toEqual([["open", "e1"]]);
    w.handle.stop();
  });
  it.each([
    ["another title", { title: "Fix the build" }],
    ["messages", { messages: [{ content: "x" }] }],
    ["running", { running: true }],
    ["orchestrating", { orchestrating: true }],
    ["pending approval", { pending_approval: true }],
  ])("does not reuse a slot with %s", async (_name, over) => {
    const w = world();
    w.state.rows = [emptyRow("e1", over)];
    w.handle.start();
    await flush();
    await w.press();
    expect(w.creates()).toHaveLength(1);
    expect(w.opens()).toEqual([["open", "created-1"]]);
    w.handle.stop();
  });
  it("creates a slot when none is empty: name format, one-field body, headers, then open with the response key", async () => {
    const w = world();
    w.handle.start();
    await flush();
    await w.press();
    const [post] = w.creates();
    expect(w.creates()).toHaveLength(1);
    expect(JSON.parse(post!.body!)).toEqual({ name: "phantomdeck-261119-180509" });
    expect(post!.headers["Content-Type"]).toBe("application/json");
    expect(post!.headers.Origin).toBe("http://localhost:5476");
    expect(post!.headers.Cookie).toContain("mc_access=C1");
    expect(w.opens()).toEqual([["open", "created-1"]]);
    expect(w.posts.every((p) => p.path === "/api/chat/slots")).toBe(true);
    w.handle.stop();
  });
  it("uses the name when the response has no key", async () => {
    const w = world({ createdBody: {} });
    w.handle.start();
    await flush();
    await w.press();
    expect(w.opens()).toEqual([["open", "phantomdeck-261119-180509"]]);
    w.handle.stop();
  });
  it("refuses an invalid key: no open, alert", async () => {
    const w = world({ createdBody: { key: "../etc/passwd" } });
    w.handle.start();
    await flush();
    const result = await w.press();
    expect(result).toEqual({ feedback: "alert" });
    expect(w.opens()).toEqual([]);
    expect(w.logs.join("\n")).not.toContain("passwd");
    w.handle.stop();
  });
  it("re-mints once on 401 and retries the create", async () => {
    const w = world({ createStatuses: [401] });
    w.handle.start();
    await flush();
    const result = await w.press();
    expect(result).toEqual({ feedback: "ok" });
    expect(w.creates()).toHaveLength(2);
    expect(w.execCalls.filter((c) => c[0] === "token")).toHaveLength(2);
    w.handle.stop();
  });
  it("alerts and does not open when the create fails", async () => {
    const w = world({ createStatuses: [500] });
    w.handle.start();
    await flush();
    const result = await w.press();
    expect(result).toEqual({ feedback: "alert" });
    expect(w.opens()).toEqual([]);
    w.handle.stop();
  });
  it("offline: the press does nothing", async () => {
    const w = world();
    w.state.online = false;
    w.handle.start();
    await flush();
    const result = await w.press();
    expect(result).toEqual({ feedback: "ignored" });
    expect(w.posts).toEqual([]);
    expect(w.opens()).toEqual([]);
    w.handle.stop();
  });
  it("ignores a second press within 3 s", async () => {
    const w = world();
    w.handle.start();
    await flush();
    await w.press();
    await vi.advanceTimersByTimeAsync(NEW_SESSION_DEBOUNCE_MS - 1);
    expect(await w.press()).toEqual({ feedback: "ignored" });
    expect(w.creates()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await w.press();
    expect(w.creates()).toHaveLength(2);
    w.handle.stop();
  });
});
