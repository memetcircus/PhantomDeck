import { describe, expect, it, vi } from "vitest";
import type { KeySurface } from "@phantomdeck/core";
import { createCardRenderer, cardName, type CardSpec, stoppedSvg } from "../src/drawer/card-renderer";
import { createCliDrawer } from "../src/drawer/cli-drawer";
import { SLOT_KEY_IDS, CLI_KEY } from "../src/drawer/layout";
import { CARD_TICK_MS, EMPTY_SLOT_IMAGE, createSlotView, type SlotWatcher } from "../src/drawer/slot-view";
import type { CliSnapshot, CliWatcherChange, LiveSession } from "../src/drawer/watcher";

const WIDE = "a-very-long-session-title-that-scrolls";

function live(n: number, title: string | null, folder: string | null = null): LiveSession {
  return {
    sessionId: `sess_${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`,
    pid: 1000 + n,
    tty: `/dev/ttys00${n}`,
    ambiguous: false,
    app: "iterm2",
    state: "idle",
    activityMs: n,
    title,
    folder,
    modelId: null,
    children: [],
  };
}

const snap = (sessions: LiveSession[]): CliSnapshot => ({ live: sessions, past: [], waiting: false });

function fakeWatcher(initial: CliSnapshot) {
  let current = initial;
  const listeners = new Set<(c: CliWatcherChange) => void>();
  const watcher: SlotWatcher = {
    snapshot: () => current,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return {
    watcher,
    listeners,
    emit(next: CliSnapshot) {
      current = next;
      for (const l of [...listeners]) l({ snapshot: next, ended: [], waitingChanged: false });
    },
  };
}

type Call =
  | { op: "setImage"; keyId: string; image: string }
  | { op: "play"; keyId: string; intervalMs: number; frame: (tick: number) => string }
  | { op: "stop"; keyId: string | undefined };

function fakeSurface() {
  const calls: Call[] = [];
  const state = { live: true };
  const surface: KeySurface = {
    isLive: () => state.live,
    setImage: (keyId, image) => {
      calls.push({ op: "setImage", keyId, image });
    },
    play: (keyId, anim) => {
      calls.push({ op: "play", keyId, intervalMs: anim.intervalMs, frame: (t) => anim.frame(t) });
    },
    stop: (keyId) => {
      calls.push({ op: "stop", keyId });
    },
  };
  return { surface, calls, state };
}

const uri = (svg: string): string => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
const FRAME = "data:image/png;base64,Ym9uZQ==";

function setup(sessions: LiveSession[]) {
  const renderer = createCardRenderer({ frameUri: () => FRAME });
  const w = fakeWatcher(snap(sessions));
  const view = createSlotView({ watcher: w.watcher, renderer });
  const onDrawerOpen = vi.fn();
  const drawer = createCliDrawer({ slots: view, onDrawerOpen });
  const card = (s: LiveSession, tick = 0): string =>
    uri(renderer.frame({ name: cardName(s.title, s.folder), state: s.state } satisfies CardSpec, tick));
  return { renderer, w, view, drawer, onDrawerOpen, card };
}

const plays = (calls: Call[]) => calls.filter((c): c is Extract<Call, { op: "play" }> => c.op === "play");

describe("Session_Slots on the drawer surface", () => {
  it("plays one 100 ms frame function per filled slot in fillSlots order and draws empty slots", () => {
    const sessions = [live(1, "alpha"), live(2, null, "/Users/x/beta"), live(3, WIDE)];
    const { drawer, card } = setup(sessions);
    const { surface, calls } = fakeSurface();
    drawer.onShow!({ sub: null }, surface);

    const played = plays(calls);
    expect(played.map((c) => c.keyId)).toEqual(SLOT_KEY_IDS.slice(0, 3));
    expect(played.every((c) => c.intervalMs === CARD_TICK_MS)).toBe(true);
    played.forEach((c, i) => expect(c.frame(0)).toBe(card(sessions[i]!)));

    const empties = calls.filter((c) => c.op === "setImage");
    expect(empties.map((c) => c.keyId)).toEqual(SLOT_KEY_IDS.slice(3));
    expect(empties.every((c) => c.op === "setImage" && c.image === EMPTY_SLOT_IMAGE)).toBe(true);
  });

  it("a wide name scrolls frame by frame; a short name stays static", () => {
    const sessions = [live(1, "alpha"), live(2, WIDE)];
    const { drawer, card } = setup(sessions);
    const { surface, calls } = fakeSurface();
    drawer.onShow!({ sub: null }, surface);
    const [short, wide] = plays(calls);
    expect(short!.frame(1)).toBe(short!.frame(0));
    const ticks = Array.from({ length: 60 }, (_, t) => t);
    // The marquee holds its first frames, then moves: more than one distinct frame over a cycle.
    expect(new Set(ticks.map((t) => wide!.frame(t))).size).toBeGreaterThan(1);
    for (const t of ticks) expect(wide!.frame(t)).toBe(card(sessions[1]!, t));
  });

  it("redraws only the slots whose card changed on a watcher change", () => {
    const a = live(1, "alpha");
    const b = live(2, "beta");
    const c = live(3, "gamma");
    const { drawer, w, card } = setup([a, b, c]);
    const { surface, calls } = fakeSurface();
    drawer.onShow!({ sub: null }, surface);
    calls.length = 0;

    // Same cards, new activity time: nothing to draw.
    w.emit(snap([{ ...a, activityMs: 99 }, b, c]));
    expect(calls).toEqual([]);

    // Slot 2 gets a new name; slot 3 ends.
    const b2 = { ...b, title: "beta-renamed" };
    w.emit(snap([a, b2]));
    expect(plays(calls).map((x) => x.keyId)).toEqual([SLOT_KEY_IDS[1]]);
    expect(plays(calls)[0]!.frame(0)).toBe(card(b2));
    expect(calls.filter((x) => x.op !== "play")).toEqual([
      { op: "stop", keyId: SLOT_KEY_IDS[2] },
      { op: "setImage", keyId: SLOT_KEY_IDS[2], image: EMPTY_SLOT_IMAGE },
    ]);
  });

  it("a Card_State change redraws the slot with the new state's frames", () => {
    const a = live(1, "alpha");
    const { drawer, w, card } = setup([a, live(2, "beta")]);
    const { surface, calls } = fakeSurface();
    drawer.onShow!({ sub: null }, surface);
    calls.length = 0;

    const working: LiveSession = { ...a, state: "working" };
    w.emit(snap([working, live(2, "beta")]));
    expect(plays(calls).map((x) => x.keyId)).toEqual([SLOT_KEY_IDS[0]]);
    const strip = plays(calls)[0]!;
    for (let t = 0; t < 30; t++) expect(strip.frame(t)).toBe(card(working, t));
    expect(strip.frame(1)).not.toBe(strip.frame(0));

    calls.length = 0;
    const waiting: LiveSession = { ...a, state: "waiting" };
    w.emit({ ...snap([waiting, live(2, "beta")]), waiting: true });
    const blink = plays(calls)[0]!;
    expect(blink.keyId).toBe(SLOT_KEY_IDS[0]);
    expect(blink.frame(4)).toBe(blink.frame(0));
    expect(blink.frame(5)).not.toBe(blink.frame(0));
    expect(blink.frame(10)).toBe(blink.frame(0));
  });

  it("onHide stops every animation and nothing is written afterwards", () => {
    const { drawer, w, onDrawerOpen } = setup([live(1, WIDE)]);
    const { surface, calls } = fakeSurface();
    drawer.onShow!({ sub: null }, surface);
    expect(onDrawerOpen).toHaveBeenLastCalledWith(true);
    calls.length = 0;

    drawer.onHide!();
    expect(calls).toEqual([{ op: "stop", keyId: undefined }]);
    expect(onDrawerOpen).toHaveBeenLastCalledWith(false);
    expect(w.listeners.size).toBe(0);
    calls.length = 0;

    w.emit(snap([live(1, "other"), live(2, "new")]));
    expect(calls).toEqual([]);
  });

  // The core ends the view on KEYS_LOST and WORK_START (X7): the surface goes stale, then onHide runs.
  it.each(["KEYS_LOST", "WORK_START"])("%s: animations stop and no write follows", () => {
    const { drawer, w } = setup([live(1, WIDE), live(2, "beta")]);
    const { surface, calls, state } = fakeSurface();
    drawer.onShow!({ sub: null }, surface);
    expect(plays(calls)).toHaveLength(2);
    calls.length = 0;

    state.live = false;
    w.emit(snap([live(1, "changed-before-hide")]));
    expect(calls).toEqual([]);
    drawer.onHide!();
    w.emit(snap([live(3, "changed-after-hide")]));
    expect(calls.filter((c) => c.op !== "stop")).toEqual([]);
  });

  it("a second show starts fresh from the current snapshot", () => {
    const { drawer, w } = setup([live(1, "alpha")]);
    const first = fakeSurface();
    drawer.onShow!({ sub: null }, first.surface);
    drawer.onHide!();
    w.emit(snap([live(2, "beta"), live(1, "alpha")]));
    const second = fakeSurface();
    drawer.onShow!({ sub: null }, second.surface);
    expect(plays(second.calls).map((c) => c.keyId)).toEqual(SLOT_KEY_IDS.slice(0, 2));
  });

  it("imageFor returns the current static card frame, the empty tile, or nothing", () => {
    const a = live(1, WIDE);
    const { drawer, w, card } = setup([a]);
    expect(drawer.imageFor!(SLOT_KEY_IDS[0]!)).toBe(card(a, 0));
    expect(drawer.imageFor!(SLOT_KEY_IDS[1]!)).toBe(EMPTY_SLOT_IMAGE);
    expect(drawer.imageFor!(CLI_KEY.voice)).toBeUndefined();
    const b = live(2, "beta");
    w.emit(snap([b, a]));
    expect(drawer.imageFor!(SLOT_KEY_IDS[0]!)).toBe(card(b, 0));
    expect(drawer.imageFor!(SLOT_KEY_IDS[1]!)).toBe(card(a, 0));
  });

  it("slot presses are ignored, empty or filled", async () => {
    const { drawer } = setup([live(1, "alpha")]);
    const nav = { close: vi.fn(), openSub: vi.fn(), closeSub: vi.fn() };
    for (const id of SLOT_KEY_IDS) expect(await drawer.onPress(id, nav)).toEqual({ feedback: "ignored" });
    expect(nav.close).not.toHaveBeenCalled();
  });

  it("without a slot view every slot is the empty tile", () => {
    const drawer = createCliDrawer();
    expect(drawer.imageFor!(SLOT_KEY_IDS[0]!)).toBe(EMPTY_SLOT_IMAGE);
  });
});

describe("Stopped_Flash on a slot (R32.10)", () => {
  const working = (n: number): LiveSession => ({ ...live(n, "alpha"), state: "working" });
  const white = uri(stoppedSvg(0, FRAME));
  const red = uri(stoppedSvg(1, FRAME));

  it("flashes white and red 2 ticks each for 10 ticks, then the slot's current card frames", () => {
    const { view, drawer, w, card } = setup([working(1), live(2, "beta")]);
    const { surface, calls } = fakeSurface();
    drawer.onShow!({ sub: null }, surface);
    calls.length = 0;
    view.flash(SLOT_KEY_IDS[0]!);
    const [flash] = plays(calls);
    expect(flash!.keyId).toBe(SLOT_KEY_IDS[0]);
    expect(flash!.intervalMs).toBe(CARD_TICK_MS);
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((t) => flash!.frame(t))).toEqual([
      white, white, red, red, white, white, red, red, white, white,
    ]);
    // The Ctrl+C ends the turn: the watcher change during the flash does not cut it.
    calls.length = 0;
    const idle = live(1, "alpha");
    w.emit(snap([idle, live(2, "beta")]));
    expect(plays(calls)).toEqual([]);
    expect(flash!.frame(9)).toBe(white);
    for (let t = 10; t < 16; t++) expect(flash!.frame(t)).toBe(card(idle, t - 10));
    // After the flash a change redraws the slot normally again.
    w.emit(snap([working(1), live(2, "beta")]));
    expect(plays(calls).map((c) => c.keyId)).toEqual([SLOT_KEY_IDS[0]]);
  });

  it("does nothing while hidden or for an empty slot; stops with no late write on drawer close", () => {
    const { view, drawer, w } = setup([working(1)]);
    view.flash(SLOT_KEY_IDS[0]!);
    const { surface, calls } = fakeSurface();
    drawer.onShow!({ sub: null }, surface);
    calls.length = 0;
    view.flash(SLOT_KEY_IDS[4]!);
    view.flash(CLI_KEY.voice);
    expect(calls).toEqual([]);
    view.flash(SLOT_KEY_IDS[0]!);
    expect(plays(calls)).toHaveLength(1);
    calls.length = 0;
    drawer.onHide!();
    expect(calls).toEqual([{ op: "stop", keyId: undefined }]);
    calls.length = 0;
    view.flash(SLOT_KEY_IDS[0]!);
    w.emit(snap([live(1, "x")]));
    expect(calls).toEqual([]);
  });

  it("an emptied slot ends the flash with the empty tile", () => {
    const { view, drawer, w } = setup([working(1)]);
    const { surface, calls } = fakeSurface();
    drawer.onShow!({ sub: null }, surface);
    view.flash(SLOT_KEY_IDS[0]!);
    calls.length = 0;
    w.emit(snap([]));
    expect(calls).toEqual([
      { op: "stop", keyId: SLOT_KEY_IDS[0] },
      { op: "setImage", keyId: SLOT_KEY_IDS[0], image: EMPTY_SLOT_IMAGE },
    ]);
  });
});
