/**
 * Crew_Drawer wiring (crew-sessions-drawer task 3) against a mocked Gateway
 * (fetch) and a mocked ExecPort. Fake timers drive the poll loop. No live
 * Gateway, no real `kirocrew` run.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawerContribution, DrawerNav, KeySurface, OpenerSurface } from "@phantomdeck/core";
import { createSilentLogger } from "@phantomdeck/core";
import type { ExecPort } from "@phantomdeck/cli-drawer";
import { createPluginDrawers, pluginLayout } from "../src/cli-wiring";
import { CREW_DRAWER, installCrewDrawer, resolveKirocrew } from "../src/crew-wiring";
import { CREW_DRAWER_PAGE, CREW_SLOT_IDS } from "../src/crew/drawer";
import type { FetchFn } from "../src/crew/gateway-client";
import { SLOTS_POLL_MS, STATUS_RETRY_MS } from "../src/crew/poller";

const HERE = dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = join(HERE, "../../../assets/icons");
const SRC = join(HERE, "../src");
const KIROCREW = "/Users/test/.local/bin/kirocrew";

interface Row {
  key: string;
  title?: string;
  mode?: string;
  running: boolean;
  needs_input: boolean;
  pending_approval: boolean;
}

const row = (key: string, over: Partial<Row> = {}): Row => ({
  key,
  title: key,
  running: false,
  needs_input: false,
  pending_approval: false,
  ...over,
});

const nav: DrawerNav = { close: () => {}, openSub: () => {}, closeSub: () => {} };

function world() {
  const state = { online: true, rows: [] as Row[] };
  const requests: { method: string; path: string }[] = [];
  const execCalls: string[][] = [];
  const exec: ExecPort = vi.fn(async (file: string, args: readonly string[]) => {
    expect(file).toBe(KIROCREW);
    execCalls.push([...args]);
    return { stdout: args[0] === "token" ? "http://localhost:5476/?token=T1\n" : "", stderr: "" };
  });
  const fetchFn: FetchFn = async (url, init) => {
    const u = new URL(url);
    requests.push({ method: init.method ?? "GET", path: u.pathname });
    if (!state.online) throw new Error("ECONNREFUSED");
    if (u.pathname === "/") return new Response(null, { status: 200, headers: [["set-cookie", "mc_access=C1; Path=/"]] });
    if (u.pathname === "/api/status") return new Response(JSON.stringify({ version: "0.12.2" }), { status: 200 });
    if (u.pathname === "/api/chat/slots") return new Response(JSON.stringify(state.rows), { status: 200 });
    if (/^\/api\/chat\/slots\/[^/]+\/stop$/.test(u.pathname) && init.method === "POST") return new Response(null, { status: 200 });
    return new Response(null, { status: 404 });
  };
  const registry = createPluginDrawers(ICONS_DIR);
  const setAlert = vi.fn();
  const handle = installCrewDrawer({
    registry,
    host: { setAlert },
    logger: createSilentLogger(),
    timer: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    now: () => Date.now(),
    resolveTool: (name) => ({ status: "found", path: KIROCREW, source: "extra-dir" }),
    exec,
    fetch: fetchFn,
  });
  const drawer = registry.contribution(CREW_DRAWER) as DrawerContribution;
  const count = (method: string, path: string | RegExp) =>
    requests.filter((r) => r.method === method && (typeof path === "string" ? r.path === path : path.test(r.path))).length;
  return { state, requests, execCalls, exec, setAlert, handle, drawer, count };
}

function fakeSurface(): KeySurface & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    isLive: () => true,
    setImage: (id) => void calls.push(`set ${id}`),
    play: (id) => void calls.push(`play ${id}`),
    stop: (id) => void calls.push(id === undefined ? "stop all" : `stop ${id}`),
  };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("Crew poll loop (Requirement 2.4)", () => {
  it("checks status once, polls the slot list every 2.5 s and never GETs a single slot", async () => {
    const w = world();
    w.state.rows = [row("a"), row("b", { running: true })];
    w.handle.start();
    await flush();
    expect(w.count("GET", "/api/status")).toBe(1);
    expect(w.count("GET", "/api/chat/slots")).toBe(1);
    await vi.advanceTimersByTimeAsync(SLOTS_POLL_MS - 1);
    expect(w.count("GET", "/api/chat/slots")).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(w.count("GET", "/api/chat/slots")).toBe(2);
    await vi.advanceTimersByTimeAsync(SLOTS_POLL_MS * 4);
    expect(w.count("GET", "/api/chat/slots")).toBe(6);
    expect(w.count("GET", /^\/api\/chat\/slots\/./)).toBe(0);
    expect(w.handle.poller.snapshot().cards.map((c) => c.slotKey)).toEqual(["b", "a"]);
    w.handle.stop();
    await vi.advanceTimersByTimeAsync(SLOTS_POLL_MS * 4);
    expect(w.count("GET", "/api/chat/slots")).toBe(6);
  });

  it("goes offline on a connection error and retries status every 15 s", async () => {
    const w = world();
    w.handle.start();
    await flush();
    w.state.online = false;
    await vi.advanceTimersByTimeAsync(SLOTS_POLL_MS);
    expect(w.handle.poller.snapshot().online).toBe(false);
    const slotsBefore = w.count("GET", "/api/chat/slots");
    const statusBefore = w.count("GET", "/api/status");
    await vi.advanceTimersByTimeAsync(STATUS_RETRY_MS * 2);
    expect(w.count("GET", "/api/status")).toBe(statusBefore + 2);
    expect(w.count("GET", "/api/chat/slots")).toBe(slotsBefore);
    w.state.online = true;
    await vi.advanceTimersByTimeAsync(STATUS_RETRY_MS);
    expect(w.handle.poller.snapshot().online).toBe(true);
    w.handle.stop();
  });
});

describe("Crew key live on the working screen", () => {
  it("raises the crew alert at start and keeps it through approval changes", async () => {
    const w = world();
    w.state.rows = [row("a"), row("bot", { mode: "member", pending_approval: true })];
    w.handle.start();
    await flush();
    expect(w.setAlert).toHaveBeenCalledWith(CREW_DRAWER, true);
    w.state.rows = [row("a", { pending_approval: true })];
    await vi.advanceTimersByTimeAsync(SLOTS_POLL_MS);
    w.state.rows = [row("a")];
    await vi.advanceTimersByTimeAsync(SLOTS_POLL_MS);
    // Never switched off, and only the crew drawer is touched (the Kiro CLI opener is not).
    expect(w.setAlert.mock.calls.every(([d, on]) => d === CREW_DRAWER && on === true)).toBe(true);
    w.handle.stop();
  });
});
describe("Crew cards: press and Hold_Stop (Requirements 3.4, 3.5)", () => {
  it("a press runs kirocrew open <slot_key> and keeps the drawer open", async () => {
    const w = world();
    w.state.rows = [row("s1")];
    w.handle.start();
    await flush();
    const close = vi.fn();
    const result = await w.drawer.onRelease!(CREW_SLOT_IDS[0]!, { ...nav, close }, { heldMs: 100, held: false });
    expect(result).toEqual({ feedback: "ok" });
    expect(w.execCalls.at(-1)).toEqual(["open", "s1"]);
    expect(close).not.toHaveBeenCalled();
    w.handle.stop();
  });

  it("a hold on a working card sends one POST stop, a second hold within 3 s sends none", async () => {
    const w = world();
    w.state.rows = [row("s1", { running: true })];
    w.handle.start();
    await flush();
    const slot = CREW_SLOT_IDS[0]!;
    expect(w.drawer.holdMsFor!(slot)).toBe(1000);
    expect(await w.drawer.onHold!(slot, nav)).toEqual({ feedback: "ignored" });
    expect(await w.drawer.onRelease!(slot, nav, { heldMs: 1100, held: true })).toEqual({ feedback: "ignored" });
    expect(w.count("POST", "/api/chat/slots/s1/stop")).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await w.drawer.onHold!(slot, nav)).toEqual({ feedback: "alert" });
    await w.drawer.onRelease!(slot, nav, { heldMs: 1100, held: true });
    expect(w.count("POST", "/api/chat/slots/s1/stop")).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    await w.drawer.onHold!(slot, nav);
    expect(w.count("POST", "/api/chat/slots/s1/stop")).toBe(2);
    // A consumed hold never opens the session.
    expect(w.execCalls.filter((a) => a[0] === "open")).toEqual([]);
    w.handle.stop();
  });

  it("a hold on an idle card is not consumed and acts as a press", async () => {
    const w = world();
    w.state.rows = [row("idle1")];
    w.handle.start();
    await flush();
    const slot = CREW_SLOT_IDS[0]!;
    await w.drawer.onHold!(slot, nav);
    expect(await w.drawer.onRelease!(slot, nav, { heldMs: 1200, held: true })).toEqual({ feedback: "ok" });
    expect(w.count("POST", /\/stop$/)).toBe(0);
    expect(w.execCalls.at(-1)).toEqual(["open", "idle1"]);
    w.handle.stop();
  });
});

describe("Crew offline (Requirement 1.4)", () => {
  it("offline presses and holds make no Gateway call and run no kirocrew command", async () => {
    const w = world();
    w.state.online = false;
    w.handle.start();
    await flush();
    expect(w.handle.poller.snapshot().online).toBe(false);
    const requests = w.requests.length;
    const execs = w.execCalls.length;
    const slot = CREW_SLOT_IDS[0]!;
    expect(await w.drawer.onHold!(slot, nav)).toEqual({ feedback: "ignored" });
    expect(await w.drawer.onRelease!(slot, nav, { heldMs: 1200, held: true })).toEqual({ feedback: "ignored" });
    expect(await w.drawer.onRelease!(slot, nav, { heldMs: 50, held: false })).toEqual({ feedback: "ignored" });
    expect(w.requests.length).toBe(requests);
    expect(w.execCalls.length).toBe(execs);
    w.handle.stop();
  });

  it("the opener plays the offline image and the drawer shows one offline card", async () => {
    const w = world();
    w.state.online = false;
    w.handle.start();
    await flush();
    const frames: string[] = [];
    const opener: OpenerSurface = {
      isLive: () => true,
      play: (anim) => void frames.push(anim.frame(0)),
      stop: () => {},
    };
    w.drawer.onOpenerShow!(opener);
    expect(frames).toHaveLength(1);
    const offlineSvg = Buffer.from(frames[0]!.split(",")[1]!, "base64").toString("utf8");
    expect(offlineSvg).not.toContain("offline");
    expect(offlineSvg).toContain(`fill-opacity="0.7"`);
    const surface = fakeSurface();
    w.drawer.onShow!({ sub: null }, surface);
    // Running animations stop first, before any card is drawn.
    expect(surface.calls[0]).toBe("stop all");
    expect(surface.calls).toContain(`play ${CREW_SLOT_IDS[0]}`);
    expect(surface.calls).toContain(`set ${CREW_SLOT_IDS[1]}`);
    w.handle.stop();
  });
});

describe("Crew layout and plugin wiring", () => {
  it("the frozen plugin layout holds the Crew_Drawer page and lists it as contributed", () => {
    const built = pluginLayout(ICONS_DIR);
    expect(built.contributedDrawers).toContain(CREW_DRAWER);
    expect(built.layout.drawers.crew.map((k) => k.id)).toEqual(CREW_DRAWER_PAGE.map((k) => k.id));
    expect(built.layout.drawers.crew[0]!.kind).toBe("back");
  });

  it("plugin.ts installs the Crew_Drawer before the store and starts its poller after", () => {
    const src = readFileSync(join(SRC, "plugin.ts"), "utf8");
    const install = src.indexOf("installPluginCrewDrawer({");
    const store = src.indexOf("new DeckStore(");
    const start = src.indexOf("crewDrawer.start()");
    expect(install).toBeGreaterThan(0);
    expect(install).toBeLessThan(store);
    expect(store).toBeLessThan(start);
    expect(src).toContain("crewDrawer.stop()");
  });

  it("crew code has no approve, reject, steer or prompt path", () => {
    const files = ["crew-wiring.ts", "crew/drawer.ts", "crew/poller.ts", "crew/gateway-client.ts", "crew/commands.ts", "crew/new-session.ts"];
    for (const f of files) {
      const text = readFileSync(join(SRC, f), "utf8");
      // Only /api/chat/slots (list, create) and /api/chat/slots/<key>/stop may appear; never POST /api/chat.
      expect(text, f).not.toMatch(/\/api\/chat(?!\/slots)/);
      expect(text, f).not.toMatch(/\/(approve|reject|steer|prompt|messages|send)\b/i);
    }
  });
});

describe("resolveKirocrew", () => {
  it("asks for the known locations first, with the permission check, and logs one fixed line on a refusal", () => {
    const info = vi.fn();
    const logger = { ...createSilentLogger(), info };
    const resolveTool = vi.fn((name: string, options?: { onRejected?: () => void }) => {
      options?.onRejected?.();
      return { status: "found", path: "/usr/local/bin/kirocrew", source: "known-dir" } as const;
    });
    expect(resolveKirocrew(resolveTool, "/Users/test", logger)).toBe("/usr/local/bin/kirocrew");
    expect(resolveTool.mock.calls[0]![1]).toMatchObject({
      knownDirs: ["/Users/test/.local/bin", "/opt/homebrew/bin", "/usr/local/bin"],
      rejectWritable: true,
    });
    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith("crew: kirocrew candidate refused (writable location)");
  });
});
