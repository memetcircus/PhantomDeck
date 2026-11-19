/**
 * The dimmed Crew key launches the Kiro Crew app. Mocked Gateway (fetch) and
 * ExecPort, fake timers and a real DeckStore. No live Gateway, no app launch.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSilentLogger, DeckStore } from "@phantomdeck/core";
import type { Pos } from "@phantomdeck/core";
import type { ExecPort } from "@phantomdeck/cli-drawer";
import { createPluginDrawers } from "../src/cli-wiring";
import { installCrewDrawer } from "../src/crew-wiring";
import type { FetchFn } from "../src/crew/gateway-client";
import { CREW_LAUNCH_COOLDOWN_MS, CREW_OPEN_ARGS, OPEN_BIN } from "../src/crew/launch";
import { STATUS_FAST_MS, STATUS_FAST_WINDOW_MS, STATUS_RETRY_MS } from "../src/crew/poller";
const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const KIROCREW = "/Users/test/.local/bin/kirocrew";
function world() {
  const state = { online: false };
  let statusCalls = 0;
  const launches: string[][] = [];
  const exec: ExecPort = vi.fn(async (file: string, args: readonly string[]) => {
    if (file === OPEN_BIN) {
      launches.push([...args]);
      return { stdout: "", stderr: "" };
    }
    return { stdout: args[0] === "token" ? "http://localhost:5476/?token=T1\n" : "", stderr: "" };
  });
  const fetchFn: FetchFn = async (url) => {
    const u = new URL(url);
    if (!state.online) throw new Error("ECONNREFUSED");
    if (u.pathname === "/") return new Response(null, { status: 200, headers: [["set-cookie", "mc_access=C1; Path=/"]] });
    if (u.pathname === "/api/status") {
      statusCalls += 1;
      return new Response(JSON.stringify({ version: "0.12.2" }), { status: 200 });
    }
    return new Response("[]", { status: 200 });
  };
  const registry = createPluginDrawers(ICONS_DIR);
  const handle = installCrewDrawer({
    registry,
    host: { setAlert: vi.fn() },
    logger: createSilentLogger(),
    timer: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    now: () => Date.now(),
    resolveTool: () => ({ status: "found", path: KIROCREW, source: "extra-dir" }),
    exec,
    fetch: fetchFn,
  });
  const store = new DeckStore({ registry, phase: 2, now: () => Date.now(), onEffect: () => {} });
  return { state, launches, handle, store, status: () => statusCalls };
}
const flush = () => vi.advanceTimersByTimeAsync(0);
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const CREW: Pos = { row: 2, col: 0 };
describe("Offline Crew key launches Kiro Crew", () => {
  it("launches once with open -b and does not open the drawer", async () => {
    const w = world();
    w.handle.start();
    await flush();
    w.store.press(CREW);
    await flush();
    expect(w.launches).toEqual([["-b", "com.amazon.kiro.crew"]]);
    expect(CREW_OPEN_ARGS).toEqual(["-b", "com.amazon.kiro.crew"]);
    expect(w.store.getSnapshot().router.drawer).toBeNull();
    w.handle.stop();
  });
  it("ignores a second press within 5 s and launches again after", async () => {
    const w = world();
    w.handle.start();
    await flush();
    w.store.press(CREW);
    await vi.advanceTimersByTimeAsync(CREW_LAUNCH_COOLDOWN_MS - 1);
    w.store.press(CREW);
    await flush();
    expect(w.launches).toHaveLength(1);
    expect(w.store.getSnapshot().router.drawer).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    w.store.press(CREW);
    await flush();
    expect(w.launches).toHaveLength(2);
    w.handle.stop();
  });
  it("works on the working screen too", async () => {
    const w = world();
    w.handle.start();
    w.store.setAlert("crew", true); // the plugin keeps the Crew key live on the working screen
    w.store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    await flush();
    w.store.press(CREW);
    await flush();
    expect(w.launches).toHaveLength(1);
    expect(w.store.getSnapshot().router).toMatchObject({ mode: "working", drawer: null });
    w.handle.stop();
  });
  it("online: opens the drawer and launches nothing", async () => {
    const w = world();
    w.state.online = true;
    w.handle.start();
    await flush();
    w.store.press(CREW);
    await flush();
    expect(w.launches).toEqual([]);
    expect(w.store.getSnapshot().router.drawer).toBe("crew");
    w.handle.stop();
  });
  it("polls status every 2 s for 30 s after a launch, then every 15 s", async () => {
    const w = world();
    w.handle.start();
    await flush();
    expect(w.status()).toBe(0); // offline: the fetch fails before any status request counts
    w.state.online = true;
    w.store.press(CREW);
    await flush();
    // The pending 15 s retry was replaced by a 2 s one: the key recovers within 2 s.
    await vi.advanceTimersByTimeAsync(STATUS_FAST_MS);
    expect(w.status()).toBe(1);
    expect(w.handle.poller.snapshot().online).toBe(true);
    w.handle.stop();
  });
  it("keeps the fast retry for the window only", async () => {
    const w = world();
    w.handle.start();
    await flush();
    w.store.press(CREW);
    await flush();
    await vi.advanceTimersByTimeAsync(STATUS_FAST_WINDOW_MS);
    w.state.online = true;
    // Past the window the retry is the slow one again.
    await vi.advanceTimersByTimeAsync(STATUS_FAST_MS);
    expect(w.status()).toBe(0);
    await vi.advanceTimersByTimeAsync(STATUS_RETRY_MS);
    expect(w.status()).toBe(1);
    w.handle.stop();
  });
});
