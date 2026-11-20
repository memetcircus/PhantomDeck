import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  ContributionHost,
  DeckStore,
  DrawerRegistry,
  KeyRegistry,
  LAYOUT,
  Renderer,
  createSceneScheduler,
  createSilentLogger,
  posIndex,
  posOfIndex,
} from "@phantomdeck/core";
import type { ContributionHostStore, OpenerSurface, PollTimer, Pos, SceneLibrary } from "@phantomdeck/core";
import { installCliDrawer } from "../src/index";
import type { CliDirent, CliFs, CliLogFs, CliStat } from "../src/io/cli-fs";
import type { ExecPort } from "../src/io/exec";
import { pulseImages } from "../src/install";
import { createApprovalPulse } from "../src/drawer/approval-pulse";
import { PULSE_DIM_FILL, PULSE_DIM_OPACITIES, PULSE_FRAME_MS, PULSE_GLOW_FILL, PULSE_GLOW_OPACITIES, pulseFrames } from "../src/drawer/card-renderer";
import { EMPTY_SNAPSHOT, type CliSnapshot, type CliWatcherChange } from "../src/drawer/watcher";
import { cliDeps, REGISTRY_OPTIONS } from "./helpers/deps";

const ART = "data:image/png;base64,QVJU";

describe("Approval_Pulse frames (R23)", () => {
  it("eight frames of 165 ms (a 1320 ms cycle): the art breathes from dim to bright with a white glow at the peak, no orange", () => {
    const frames = pulseFrames(ART, undefined);
    expect(frames).toHaveLength(8);
    expect(PULSE_FRAME_MS * frames.length).toBe(1320);
    expect([...PULSE_DIM_OPACITIES]).toEqual([0.55, 0.42, 0.2, 0.06, 0, 0.06, 0.2, 0.42]);
    expect([...PULSE_GLOW_OPACITIES]).toEqual([0, 0, 0, 0, 0.16, 0, 0, 0]);
    frames.forEach((svg, i) => {
      expect(svg).toContain(`href="${ART}"`);
      expect(svg).not.toContain("<tspan");
      expect(svg).not.toContain("clip-path");
      expect(svg.toLowerCase()).not.toContain("#ff6a00");
      const d = PULSE_DIM_OPACITIES[i]!;
      if (d === 0) expect(svg).not.toContain(PULSE_DIM_FILL);
      else expect(svg).toContain(`fill="${PULSE_DIM_FILL}" fill-opacity="${d}"`);
      const g = PULSE_GLOW_OPACITIES[i]!;
      if (g === 0) expect(svg).not.toContain(PULSE_GLOW_FILL);
      else expect(svg).toContain(`fill="${PULSE_GLOW_FILL}" fill-opacity="${g}"`);
    });
    // Low point (frame 0) is darker than the peak (frame 4); only the peak glows.
    expect(PULSE_DIM_OPACITIES[0]).toBeGreaterThan(PULSE_DIM_OPACITIES[4]);
    expect(Math.max(...PULSE_DIM_OPACITIES)).toBeLessThan(0.7);
    expect(frames[1]).toBe(frames[7]);
    expect(frames[2]).toBe(frames[6]);
    expect(frames[3]).toBe(frames[5]);
  });
  it("without the art the frames are a Kiro CLI tile", () => {
    const frames = pulseFrames(undefined, undefined);
    expect(frames).toHaveLength(8);
    for (const svg of frames) {
      expect(svg).toContain("Kiro CLI");
      expect(svg).not.toContain("<tspan");
      expect(svg).not.toContain("clip-path");
    }
  });

  it("pulseImages builds the data URIs once", () => {
    const art = vi.fn(() => ART);
    const images = pulseImages(art, () => undefined);
    const a = images();
    expect(images()).toBe(a);
    expect(art).toHaveBeenCalledTimes(1);
    expect(a.every((u) => u.startsWith("data:image/svg+xml;base64,"))).toBe(true);
  });
});

/** A watcher stand-in with a settable snapshot. */
function fakeWatcher() {
  let snap: CliSnapshot = EMPTY_SNAPSHOT;
  const listeners = new Set<(c: CliWatcherChange) => void>();
  return {
    snapshot: () => snap,
    subscribe(l: (c: CliWatcherChange) => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    set(waiting: boolean) {
      const waitingChanged = waiting !== snap.waiting;
      snap = { ...snap, waiting };
      for (const l of listeners) l({ snapshot: snap, ended: [], waitingChanged });
    },
  };
}

function fakeSurface(live = true) {
  const calls: string[] = [];
  const surface: OpenerSurface = {
    isLive: () => live,
    play: (anim) => calls.push(`play:${anim.intervalMs}:${anim.frame(0)}:${anim.frame(7)}`),
    stop: () => calls.push("stop"),
  };
  return { surface, calls, kill: () => (live = false) };
}

describe("createApprovalPulse", () => {
  it("alerts once per waiting change, plays only while waiting and stops in the same change", () => {
    const w = fakeWatcher();
    const alerts: boolean[] = [];
    const p = createApprovalPulse({ watcher: w, frames: () => ["f0", "f1", "f2", "f3", "f4", "f5"], alert: (on) => alerts.push(on) });
    const s = fakeSurface();
    p.onOpenerShow(s.surface);
    expect(s.calls).toEqual([]);
    w.set(true);
    w.set(true);
    expect(alerts).toEqual([true]);
    expect(s.calls).toEqual(["play:165:f0:f1"]);
    w.set(false);
    expect(alerts).toEqual([true, false]);
    expect(s.calls).toEqual(["play:165:f0:f1", "stop"]);
  });

  it("onOpenerShow plays at once while waiting; after onOpenerHide nothing is drawn", () => {
    const w = fakeWatcher();
    const p = createApprovalPulse({ watcher: w, frames: () => ["a", "b"], alert: () => {} });
    w.set(true);
    const s = fakeSurface();
    p.onOpenerShow(s.surface);
    expect(s.calls).toEqual(["play:165:a:b"]);
    p.onOpenerHide();
    w.set(false);
    expect(s.calls).toEqual(["play:165:a:b"]);
  });
});

// ---- Integration: the real store, renderer, host and CLI drawer over a fake disk shaped like check C2.

const HOME = "/Users/tester";
const LEASES = join(HOME, ".kiro", "session-leases");
const SESSIONS = join(HOME, ".kiro", "sessions");
const WS = join(SESSIONS, "ws-hash-1");
const PARENT = "sess_11111111-1111-4111-8111-111111111111";
const CHILD = "sess_22222222-2222-4222-8222-222222222222";
const ORPHAN = "sess_55555555-5555-4555-8555-555555555555";
const PARENT_LOG = join(WS, PARENT, "messages.jsonl");
const CHILD_LOG = join(WS, CHILD, "messages.jsonl");
const ORPHAN_LOG = join(WS, ORPHAN, "messages.jsonl");

interface Node {
  dir?: boolean;
  text?: string;
  mtimeMs: number;
}

function fakeFs(files: Map<string, Node>): CliFs & CliLogFs {
  return {
    async readRange(path, position, length) {
      const n = files.get(path);
      if (n?.text === undefined) throw new Error("ENOENT");
      return new TextEncoder().encode(n.text).slice(position, position + length);
    },
    async readDir(path) {
      if (files.get(path)?.dir !== true) throw new Error("ENOENT");
      const out: CliDirent[] = [];
      for (const [p, n] of files) {
        if (p.startsWith(path + "/") && !p.slice(path.length + 1).includes("/")) {
          out.push({ name: p.slice(path.length + 1), isFile: n.dir !== true, isDirectory: n.dir === true });
        }
      }
      return out;
    },
    async lstat(path): Promise<CliStat> {
      const n = files.get(path);
      if (n === undefined) throw new Error("ENOENT");
      return { isFile: n.dir !== true, isDirectory: n.dir === true, size: n.text?.length ?? 0, mtimeMs: n.mtimeMs };
    },
    async readCapped(path, max) {
      const n = files.get(path);
      if (n?.text === undefined) throw new Error("ENOENT");
      return n.text.length > max ? null : n.text;
    },
  };
}

const lease = (pid: number) => JSON.stringify({ clientName: "kiro-cli", pid, parentPid: 1 });

/** Check C2: a parent with a Tangent_Child on its pid, and a tangent of an unknown parent (ignored). */
function c2Disk(): Map<string, Node> {
  const f = new Map<string, Node>();
  const marker = { kiro: { executionTarget: { kind: "local" } } };
  f.set(LEASES, { dir: true, mtimeMs: 1 });
  f.set(join(LEASES, `${PARENT}.lease`), { text: lease(500), mtimeMs: 1 });
  f.set(join(LEASES, `${CHILD}.lease`), { text: lease(500), mtimeMs: 1 });
  f.set(join(LEASES, `${ORPHAN}.lease`), { text: lease(500), mtimeMs: 1 });
  f.set(SESSIONS, { dir: true, mtimeMs: 1 });
  f.set(WS, { dir: true, mtimeMs: 1 });
  f.set(join(WS, PARENT), { dir: true, mtimeMs: 1 });
  f.set(join(WS, PARENT, "session.json"), { text: JSON.stringify({ title: "P", _meta: marker }), mtimeMs: 1 });
  f.set(PARENT_LOG, { text: "", mtimeMs: 1 });
  f.set(join(WS, CHILD), { dir: true, mtimeMs: 1 });
  f.set(join(WS, CHILD, "session.json"), { text: JSON.stringify({ parentSessionId: PARENT }), mtimeMs: 1 });
  f.set(CHILD_LOG, { text: "", mtimeMs: 1 });
  f.set(join(WS, ORPHAN), { dir: true, mtimeMs: 1 });
  f.set(join(WS, ORPHAN, "session.json"), {
    text: JSON.stringify({ parentSessionId: "sess_99999999-9999-4999-8999-999999999999" }),
    mtimeMs: 1,
  });
  f.set(ORPHAN_LOG, { text: "", mtimeMs: 1 });
  return f;
}

const PS_OUT = ["  1     0 ??       launchd", " 400     1 ttys001  kiro-cli", " 500   400 ttys001  kiro-cli-chat"].join("\n");
const turnStart = { payload: { type: "turn_start" } };
const pending = (id: string) => ({ payload: { type: "pending_interaction", interactionType: "tool_approval", toolCallId: id } });
const resolved = (id: string) => ({ payload: { type: "interaction_resolved", toolCallId: id } });

const OPENER_INDEX = LAYOUT.home.findIndex((k) => k.id === "home.kiro-cli");
const OPENER: Pos = posOfIndex(OPENER_INDEX);
const BACK: Pos = { row: 0, col: 0 };
const library: SceneLibrary = { frameCount: () => 1, tile: (_m, r, c) => `tile:${r}:${c}`, preload: () => {} };

function deck() {
  const files = c2Disk();
  const fs = fakeFs(files);
  const append = (path: string, ...records: object[]) => {
    const n = files.get(path)!;
    files.set(path, { text: (n.text ?? "") + records.map((r) => JSON.stringify(r) + "\n").join(""), mtimeMs: n.mtimeMs + 1 });
  };
  const timer: PollTimer = { setTimeout: vi.fn(), clearTimeout: vi.fn(), setInterval: vi.fn(() => 1), clearInterval: vi.fn() };
  const d = cliDeps();
  const registry = new DrawerRegistry(LAYOUT, REGISTRY_OPTIONS);
  let storeRef: DeckStore | undefined;
  const late: ContributionHostStore = {
    getSnapshot: () => storeRef!.getSnapshot(),
    closeDrawer: (dr) => storeRef!.closeDrawer(dr),
    openSub: (dr, sub) => storeRef!.openSub(dr, sub),
    closeSub: (dr) => storeRef!.closeSub(dr),
    setAlert: (dr, on) => storeRef!.setAlert(dr, on),
  };
  const host = new ContributionHost({ registry, store: late, logger: createSilentLogger() });
  const exec = vi.fn<ExecPort>(async () => ({ stdout: PS_OUT, stderr: "" }));
  const ports = {
    terminal: { running: vi.fn(), installed: vi.fn(), openWindow: vi.fn() },
    folder: { chooseFolder: vi.fn() },
    settings: { load: vi.fn(), save: vi.fn() },
    watch: { fs, logFs: fs, exec, isAlive: () => true },
  } as unknown as NonNullable<typeof d.ports>;
  const handle = installCliDrawer({ ...d, registry, host, timer, home: HOME, ports, kiroCliArtUri: () => ART });
  const layout = registry.freeze();

  const writes: { index: number; image: string }[] = [];
  const setImage = (pos: Pos, image: string): Promise<void> => {
    writes.push({ index: posIndex(pos), image });
    return Promise.resolve();
  };
  const keyTicks: (() => void)[] = [];
  const keys = new KeyRegistry();
  const renderer = new Renderer({
    deck: { setImage, setTitle: () => Promise.resolve() },
    registry: keys,
    layout,
    phase: 2,
    library,
    getMood: () => "normal",
    imageFor: (key, available) => ({ image: `${key.id}:${available}`, title: "" }),
    contribution: (id) => registry.contribution(id),
    keyClock: {
      setInterval: (fn) => {
        keyTicks.push(fn);
        return keyTicks.length - 1;
      },
      clearInterval: (h) => {
        keyTicks[h as number] = () => {};
      },
    },
    logger: createSilentLogger(),
  });
  renderer.attachScheduler(
    createSceneScheduler({
      clock: { setInterval: () => 1, clearInterval: () => {} },
      library,
      deck: { setImage },
      getView: () => renderer.getView(),
      getMood: () => "normal",
      logger: createSilentLogger(),
    }),
  );
  let lastEpoch = 0;
  const store = new DeckStore({
    registry,
    phase: 2,
    now: () => 0,
    onEffect: () => {},
    onChange: (snapshot) => {
      if (snapshot.epoch === lastEpoch) return;
      lastEpoch = snapshot.epoch;
      renderer.applyView(snapshot.router);
    },
  });
  storeRef = store;
  for (let i = 0; i < 15; i += 1) {
    keys.register(`k${i}`, posOfIndex(i));
    store.keyAppeared(posOfIndex(i));
  }
  renderer.applyView(store.getSnapshot().router);
  const workSpies = [vi.spyOn(store, "hookEvent"), vi.spyOn(store, "stopKey"), vi.spyOn(store, "tick")];
  handle.start();
  const pulse = pulseImages(() => ART, () => undefined)();
  const tick = async (): Promise<void> => {
    await Promise.resolve();
    for (const fn of [...keyTicks]) fn();
  };
  /** Images written to (2,3) since the last call. */
  const opener = (): string[] => {
    const out = writes.filter((w) => w.index === OPENER_INDEX).map((w) => w.image);
    writes.length = 0;
    return out;
  };
  const sceneAtOpener = (): boolean => renderer.getView().sceneCells.some((p) => posIndex(p) === OPENER_INDEX);
  return { sceneAtOpener, handle, store, renderer, append, pulse, tick, opener, workSpies, poll: () => handle.watcher!.poll() };
}

describe("Approval_Pulse on the deck (R23, R24.1)", () => {
  it("home: an Open_Approval with an Open_Turn pulses the opener within two polls; resolving stops it within one poll", async () => {
    const t = deck();
    await t.poll();
    t.opener();
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(false);

    t.append(PARENT_LOG, turnStart, pending("a"));
    await t.poll();
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(true);
    await t.tick();
    expect(t.opener()).toEqual([t.pulse[0], t.pulse[1]]);
    expect(t.store.getSnapshot().router.mode).toBe("idle");

    // The press still opens the drawer during the pulse; BACK returns home and the pulse resumes.
    t.store.press(OPENER);
    expect(t.store.getSnapshot().router.drawer).toBe("kiro-cli");
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(false);
    t.store.press(BACK);
    expect(t.store.getSnapshot().router.drawer).toBeNull();
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(true);
    t.opener();

    t.append(PARENT_LOG, resolved("a"));
    await t.poll();
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(false);
    expect(t.opener()).toEqual(["home.kiro-cli:true"]);
    for (const spy of t.workSpies) expect(spy).not.toHaveBeenCalled();
    t.handle.stop();
  });

  it("working screen: (0,0) always shows the Kiro CLI key, pulses while waiting, and the press opens the drawer", async () => {
    const t = deck();
    await t.poll();
    t.store.hookEvent({ type: "SUBMIT", id: "sess_ide" });
    t.workSpies[0]!.mockClear();
    t.opener();
    // The opener is live on the Working_Screen with no approval (owner decision 2026-11-18).
    expect(t.sceneAtOpener()).toBe(false);
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(false);

    t.append(PARENT_LOG, turnStart, pending("w"));
    await t.poll();
    expect(t.sceneAtOpener()).toBe(false);
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(true);
    expect(OPENER_INDEX).toBe(0);
    expect(t.opener()).toContain(t.pulse[0]);

    t.store.press(OPENER);
    expect(t.store.getSnapshot().router).toMatchObject({ mode: "working", drawer: "kiro-cli" });
    t.store.press(BACK);
    expect(t.store.getSnapshot().router).toMatchObject({ mode: "working", drawer: null });
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(true);
    t.opener();

    t.append(PARENT_LOG, resolved("w"));
    await t.poll();
    expect(t.sceneAtOpener()).toBe(false);
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(false);
    const after = t.opener();
    expect(after.some((img) => t.pulse.includes(img))).toBe(false);
    expect(after.at(-1)).toBe("home.kiro-cli:true");
    for (const spy of t.workSpies) expect(spy).not.toHaveBeenCalled();
    t.handle.stop();
  });

  it("tangent: a Tangent_Child approval with the drawer closed starts the pulse within two polls and resolving it ends it", async () => {
    const t = deck();
    await t.poll();
    t.append(CHILD_LOG, turnStart);
    await t.poll();
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(false);
    t.append(CHILD_LOG, pending("c"));
    await t.poll();
    await t.poll();
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(true);
    expect(t.store.getSnapshot().router.alerts).toEqual(["kiro-cli"]);

    t.append(CHILD_LOG, resolved("c"));
    await t.poll();
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(false);
    // The opener stays live on the Working_Screen; only the pulse follows the approval.
    expect(t.store.getSnapshot().router.alerts).toEqual(["kiro-cli"]);
    expect(t.store.getSnapshot().router.mode).toBe("idle");
    t.handle.stop();
  });

  it("tangent: the alert lasts while another group member still waits", async () => {
    const t = deck();
    t.append(PARENT_LOG, turnStart, pending("p"));
    t.append(CHILD_LOG, turnStart, pending("c"));
    await t.poll();
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(true);
    t.append(CHILD_LOG, resolved("c"));
    await t.poll();
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(true);
    t.append(PARENT_LOG, resolved("p"));
    await t.poll();
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(false);
    t.handle.stop();
  });

  it("an approval in an ignored Tangent_Dir starts no alert", async () => {
    const t = deck();
    t.append(ORPHAN_LOG, turnStart, pending("o"));
    await t.poll();
    await t.poll();
    expect(t.handle.watcher!.snapshot().waiting).toBe(false);
    expect(t.renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(false);
    // The opener stays live on the Working_Screen; only the pulse follows the approval.
    expect(t.store.getSnapshot().router.alerts).toEqual(["kiro-cli"]);
    t.handle.stop();
  });
});
