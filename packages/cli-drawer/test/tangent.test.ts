/**
 * Tangent key (R22, R7.20, R25.3): model examples, frames, and the key over
 * the real send pipeline and the real Voice key with fake ports. Nothing is
 * typed.
 */
import { describe, expect, it, vi } from "vitest";
import { createSilentLogger, type DrawerNav, type KeySurface } from "@phantomdeck/core";
import {
  BLINK_FILLS,
  STRIP_FILL,
  TANGENT_OFF_LABEL,
  TANGENT_ON_LABEL,
  tangentFrames,
} from "../src/drawer/card-renderer";
import { createCliDrawer, createSendPipeline } from "../src/drawer/cli-drawer";
import { CLI_KEY } from "../src/drawer/layout";
import { createCliLog } from "../src/drawer/logging";
import { CLI_MESSAGES } from "../src/drawer/notifications";
import { CARD_TICK_MS } from "../src/drawer/slot-view";
import { createTangentKey } from "../src/drawer/tangent-key";
import { createVoiceKey } from "../src/drawer/voice-key";
import type { CliSnapshot, CliWatcherChange, LiveSession } from "../src/drawer/watcher";
import { tangentImages } from "../src/install";
import type { KeystrokePort } from "../src/mac/keystroke-port";
import { TERMINAL_BUNDLE_IDS } from "../src/mac/scripts";
import type { FrontTabResult } from "../src/mac/terminal-port";
import type { GuardFailure } from "../src/model/guard";
import { EMPTY_LOG_STATE, type LogState } from "../src/model/log-records";
import { applyTurnStarts, EMPTY_TANGENT_FLAGS, tangentKeyView, tangentStep, turnStartEvents } from "../src/model/tangent";

const A = "sess_11111111-1111-4111-8111-111111111111";
const B = "sess_33333333-3333-4333-8333-333333333333";
const CHILD = "sess_22222222-2222-4222-8222-222222222222";
const ITERM = TERMINAL_BUNDLE_IDS.iterm2;
const ART = "data:image/png;base64,dGFuamVudA==";
const FRAME = "data:image/png;base64,Ym9uZQ==";

const log = (o: Partial<LogState> = {}): LogState => ({ ...EMPTY_LOG_STATE, ...o });
const working = log({ lastTurn: "turn_start" });
const waiting = log({ lastTurn: "turn_start", openApprovals: new Set(["tc1"]) });

describe("tangentStep examples (R22.1 to R22.5)", () => {
  it("a passing press flips the flag and sends /tangent; a failing press changes nothing", () => {
    const [on, sent] = tangentStep(EMPTY_TANGENT_FLAGS, { type: "press", target: A, guard: "pass", now: 10 });
    expect(on.get(A)).toEqual({ on: true, changedAt: 10 });
    expect(sent).toEqual([{ name: "tangent" }]);
    const [same, none] = tangentStep(on, { type: "press", target: A, guard: "fail", now: 20 });
    expect(same).toBe(on);
    expect(none).toEqual([]);
    expect(tangentStep(on, { type: "press", target: A, guard: "pass", now: 30 })[0].get(A)).toEqual({ on: false, changedAt: 30 });
  });

  it("a session end clears the flag", () => {
    const [on] = tangentStep(EMPTY_TANGENT_FLAGS, { type: "press", target: A, guard: "pass", now: 10 });
    expect(tangentStep(on, { type: "ended", sessionId: A })[0].has(A)).toBe(false);
  });

  it("a later child turn_start sets the flag on, a later parent turn_start sets it off; older ones change nothing", () => {
    const [seen] = tangentStep(EMPTY_TANGENT_FLAGS, { type: "seen", sessionId: A, now: 100 });
    expect(seen.get(A)).toEqual({ on: false, changedAt: 100 });
    // Records written before discovery do not count.
    expect(tangentStep(seen, { type: "turnStart", sessionId: A, source: "child", at: 50 })[0]).toBe(seen);
    expect(tangentStep(seen, { type: "turnStart", sessionId: A, source: "child", at: 100 })[0]).toBe(seen);
    const [on] = tangentStep(seen, { type: "turnStart", sessionId: A, source: "child", at: 150 });
    expect(on.get(A)).toEqual({ on: true, changedAt: 150 });
    const [off] = tangentStep(on, { type: "turnStart", sessionId: A, source: "parent", at: 200 });
    expect(off.get(A)).toEqual({ on: false, changedAt: 200 });
    // A session with no entry is not changed by a record.
    expect(tangentStep(EMPTY_TANGENT_FLAGS, { type: "turnStart", sessionId: B, source: "child", at: 1 })[0].size).toBe(0);
  });

  it("a child record change that is not a new turn_start leaves the flag unchanged", () => {
    const [on] = tangentStep(EMPTY_TANGENT_FLAGS, { type: "press", target: A, guard: "pass", now: 1000 });
    // The child gets an approval and then ends its turn; its lastTurnStartAt is older than the press.
    for (const child of [waiting, log({ lastTurn: "turn_end", lastTurnStartAt: 900 })]) {
      const events = turnStartEvents({ sessionId: A, children: [{ log: { ...child, lastTurnStartAt: 900 } }] });
      expect(applyTurnStarts(on, events)).toBe(on);
    }
  });

  it("turnStartEvents takes the parent and each child time in ascending order, skipping absent ones", () => {
    expect(
      turnStartEvents({
        sessionId: A,
        lastTurnStartAt: 30,
        children: [{ log: log({ lastTurnStartAt: 20 }) }, { log: EMPTY_LOG_STATE }, { log: log({ lastTurnStartAt: 40 }) }],
      }),
    ).toEqual([
      { type: "turnStart", sessionId: A, source: "child", at: 20 },
      { type: "turnStart", sessionId: A, source: "parent", at: 30 },
      { type: "turnStart", sessionId: A, source: "child", at: 40 },
    ]);
  });
});

describe("tangentKeyView examples (R22.7 to R22.10)", () => {
  it("blink, strip and none, with on and off", () => {
    for (const flag of [true, false]) {
      expect(tangentKeyView({ flag, children: [working, waiting] })).toEqual({ on: flag, activity: "blink" });
      expect(tangentKeyView({ flag, children: [working, EMPTY_LOG_STATE] })).toEqual({ on: flag, activity: "strip" });
      expect(tangentKeyView({ flag, children: [] })).toEqual({ on: flag, activity: "none" });
      // An approval without an Open_Turn does not blink.
      expect(tangentKeyView({ flag, children: [log({ openApprovals: new Set(["x"]), lastTurn: "turn_end" })] }).activity).toBe("none");
    }
  });
});

const texts = (svg: string): string[] => [...svg.matchAll(/<text([^>]*)>([^<]*)<\/text>/g)].map((m) => m[2]!);
const textAttrs = (svg: string): string[] => [...svg.matchAll(/<text([^>]*)>/g)].map((m) => m[1]!);

describe("Tangent frames (R8.5, R22.2, R22.7, R22.8)", () => {
  const all = (["none", "strip", "blink"] as const).flatMap((activity) => [true, false].map((on) => ({ on, activity })));

  it("every frame is a valid 144x144 SVG with bold white single-line text, no tspan, no clip-path, no U+21AF glyph", () => {
    for (const spec of all) {
      for (const svg of tangentFrames(spec, ART, FRAME)) {
        expect(svg.startsWith("<svg ")).toBe(true);
        expect(svg).toContain('width="144" height="144" viewBox="0 0 144 144"');
        expect(svg.endsWith("</svg>")).toBe(true);
        expect(svg).not.toContain("<tspan");
        expect(svg).not.toContain("clip-path");
        expect(svg).not.toContain("\u21af");
        expect(svg).not.toContain("&#8623;");
        for (const a of textAttrs(svg)) {
          expect(a).toContain('font-weight="bold"');
          expect(a).toContain('fill="#ffffff"');
          expect(a).toContain('x="72"');
          expect(a).toContain('text-anchor="middle"');
        }
      }
    }
  });

  it("off with no activity is the tanjent art; without the art a Tangent tile with the bone frame", () => {
    const [art] = tangentFrames({ on: false, activity: "none" }, ART, FRAME);
    expect(art).toContain(`href="${ART}"`);
    expect(texts(art!)).toEqual([]);
    const [tile] = tangentFrames({ on: false, activity: "none" }, undefined, FRAME);
    expect(texts(tile!)).toEqual([TANGENT_OFF_LABEL]);
    expect(tile!.indexOf(`href="${FRAME}"`)).toBeGreaterThan(tile!.lastIndexOf("</text>"));
  });

  it("on draws the mark as a path and the TANGENT label, the bone frame last", () => {
    const [svg] = tangentFrames({ on: true, activity: "none" }, ART, FRAME);
    expect(svg).toContain("<path ");
    expect(texts(svg!)).toEqual([TANGENT_ON_LABEL]);
    expect(svg).not.toContain(`href="${ART}"`);
    expect(svg!.indexOf(`href="${FRAME}"`)).toBeGreaterThan(svg!.lastIndexOf("<path"));
  });

  it("blink alternates the card fills every 5 ticks; strip moves every tick; labels stay on top", () => {
    for (const on of [true, false]) {
      const blink = tangentFrames({ on, activity: "blink" }, ART, FRAME);
      expect(blink).toHaveLength(10);
      expect(blink[0]).toContain(BLINK_FILLS[0]);
      expect(blink[4]).toBe(blink[0]);
      expect(blink[5]).toContain(BLINK_FILLS[1]);
      expect(blink[0]!.indexOf(BLINK_FILLS[0])).toBeLessThan(blink[0]!.indexOf("<text"));
      expect(texts(blink[0]!)).toEqual([on ? TANGENT_ON_LABEL : TANGENT_OFF_LABEL]);
      const strip = tangentFrames({ on, activity: "strip" }, ART, FRAME);
      expect(strip.length).toBeGreaterThan(1);
      expect(strip[1]).not.toBe(strip[0]);
      expect(strip[0]).toContain(STRIP_FILL);
      expect(texts(strip[0]!)).toEqual([on ? TANGENT_ON_LABEL : TANGENT_OFF_LABEL]);
    }
  });
});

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
      if (state.live) calls.push({ op: "setImage", keyId, image });
    },
    play: (keyId, anim) => {
      if (state.live) calls.push({ op: "play", keyId, intervalMs: anim.intervalMs, frame: (t) => anim.frame(t) });
    },
    stop: (keyId) => {
      calls.push({ op: "stop", keyId });
    },
  };
  return { surface, calls, state };
}

function live(o: Partial<LiveSession> = {}): LiveSession {
  return {
    sessionId: A,
    pid: 4242,
    tty: "ttys003",
    ambiguous: false,
    app: "iterm2",
    state: "idle",
    activityMs: 10,
    title: null,
    folder: null,
    modelId: null,
    children: [],
    ...o,
  };
}

function setup() {
  const world = {
    sessions: [live({ children: [{ sessionId: CHILD, log: EMPTY_LOG_STATE }] })] as LiveSession[],
    front: { bundleId: ITERM, tty: "ttys003" } as FrontTabResult,
    send: "sent" as "sent" | GuardFailure,
  };
  let clock = 1_000_000;
  const snapshot = (): CliSnapshot => ({ live: world.sessions, past: [], waiting: false });
  const listeners = new Set<(c: CliWatcherChange) => void>();
  const watcher = {
    snapshot,
    subscribe: (l: (c: CliWatcherChange) => void) => (listeners.add(l), () => void listeners.delete(l)),
    subscribePolls: () => () => {},
  };
  const emit = (ended: string[] = []) => {
    for (const l of [...listeners]) l({ snapshot: snapshot(), ended, waitingChanged: false });
  };
  const sendFixed = vi.fn<KeystrokePort["sendFixed"]>(async () => world.send);
  const notify = vi.fn(async (_t: string, _m: string) => {});
  const pipeline = createSendPipeline({
    snapshot,
    terminal: {
      frontTab: async () => world.front,
      running: async () => new Set(["iterm2" as const]),
      focusTty: async () => "not-found",
    },
    keystroke: { sendFixed },
    liveNow: async () => world.sessions.map((s) => ({ sessionId: s.sessionId, tty: s.tty })),
    delay: async () => {},
    notify,
    log: createCliLog(createSilentLogger()),
  });
  const voice = createVoiceKey({
    send: pipeline,
    now: () => clock,
    recImage: () => "REC",
    pendingImage: () => "SEND",
    normalImage: () => "VOICE",
  });
  const frames = tangentImages(() => ART, () => FRAME);
  const tangent = createTangentKey({ send: pipeline, now: () => clock, watcher, frames });
  const drawer = createCliDrawer({ send: pipeline, voice, tangent });
  const nav: DrawerNav = { close: vi.fn(), openSub: () => {}, closeSub: () => {} };
  const press = () => drawer.onPress(CLI_KEY.tangent, nav);
  const tick = (ms: number) => (clock += ms);
  return { world, emit, sendFixed, notify, voice, tangent, drawer, nav, press, frames, tick, now: () => clock };
}

const plays = (calls: Call[]) => calls.filter((c): c is Extract<Call, { op: "play" }> => c.op === "play");

describe("Tangent key over the send pipeline (R22, R7.20, R25.3)", () => {
  it("sends /tangent to the parent's tab, flips the flag and keeps the drawer open", async () => {
    const t = setup();
    t.emit();
    expect(t.drawer.imageFor!(CLI_KEY.tangent)).toBeUndefined();
    expect(await t.press()).toEqual({ feedback: "ok" });
    expect(t.sendFixed.mock.calls.map(([cmd, e]) => [cmd, e])).toEqual([[{ name: "tangent" }, { bundleId: ITERM, tty: "ttys003" }]]);
    expect(t.tangent.flags().get(A)?.on).toBe(true);
    expect(t.tangent.flags().has(CHILD)).toBe(false);
    expect(t.drawer.imageFor!(CLI_KEY.tangent)).toBe(t.frames({ on: true, activity: "none" })[0]);
    expect(t.nav.close).not.toHaveBeenCalled();
    await t.press();
    expect(t.tangent.flags().get(A)?.on).toBe(false);
    expect(t.drawer.imageFor!(CLI_KEY.tangent)).toBeUndefined();
  });

  it("a refused send leaves the flag unchanged and notifies", async () => {
    const t = setup();
    t.world.send = "wrong-tab";
    expect(await t.press()).toEqual({ feedback: "alert" });
    expect(t.tangent.flags().get(A)?.on ?? false).toBe(false);
    expect(t.notify.mock.calls.map(([, m]) => m)).toEqual([CLI_MESSAGES.guardFailed]);
  });

  it("Voice pending for the target refuses Tangent with the dictation notice and types nothing", async () => {
    const t = setup();
    await t.drawer.onPress(CLI_KEY.voice, t.nav);
    await t.drawer.onPress(CLI_KEY.voice, t.nav);
    expect(t.voice.state()).toMatchObject({ kind: "pending", sessionId: A });
    expect(await t.press()).toEqual({ feedback: "alert" });
    expect(t.sendFixed.mock.calls.map(([cmd]) => cmd.name)).toEqual(["voice", "enter"]);
    expect(t.notify.mock.calls.map(([, m]) => m)).toEqual([CLI_MESSAGES.dictationPending]);
    expect(t.tangent.flags().get(A)?.on ?? false).toBe(false);
  });

  it("the image follows the display target and a session end clears the flag", async () => {
    const t = setup();
    t.emit();
    await t.press();
    const { surface, calls } = fakeSurface();
    t.drawer.onShow!({ sub: null }, surface);
    calls.length = 0;
    // B becomes the Send_Target through another send; its flag is off.
    t.world.sessions = [...t.world.sessions, live({ sessionId: B, pid: 4343, tty: "ttys001", activityMs: 5 })];
    t.world.front = { bundleId: ITERM, tty: "ttys001" };
    t.emit();
    expect(calls).toEqual([]);
    expect(await t.drawer.onPress(CLI_KEY.compact, t.nav)).toEqual({ feedback: "ok" });
    t.emit();
    expect(calls).toEqual([
      { op: "stop", keyId: CLI_KEY.tangent },
      { op: "setImage", keyId: CLI_KEY.tangent, image: ART },
    ]);
    // A ends: its flag is gone.
    t.world.sessions = t.world.sessions.filter((s) => s.sessionId !== A);
    t.emit([A]);
    expect(t.tangent.flags().has(A)).toBe(false);
  });

  it("a newer turn_start corrects the flag: child sets it on, parent sets it off; history before discovery does not", () => {
    const t = setup();
    const at = t.now();
    t.world.sessions = [live({ lastTurnStartAt: at - 5000, children: [{ sessionId: CHILD, log: log({ lastTurnStartAt: at - 4000 }) }] })];
    t.emit();
    expect(t.tangent.flags().get(A)).toEqual({ on: false, changedAt: at });
    t.tick(2000);
    t.world.sessions = [live({ lastTurnStartAt: at - 5000, children: [{ sessionId: CHILD, log: log({ lastTurnStartAt: at + 1500 }) }] })];
    t.emit();
    expect(t.tangent.flags().get(A)).toEqual({ on: true, changedAt: at + 1500 });
    // The same values again on the next poll change nothing.
    t.emit();
    expect(t.tangent.flags().get(A)).toEqual({ on: true, changedAt: at + 1500 });
    t.world.sessions = [live({ lastTurnStartAt: at + 3000, children: [{ sessionId: CHILD, log: log({ lastTurnStartAt: at + 1500 }) }] })];
    t.emit();
    expect(t.tangent.flags().get(A)).toEqual({ on: false, changedAt: at + 3000 });
  });

  it("the animation follows a child activity change and stops on drawer close with no write after", () => {
    const t = setup();
    t.emit();
    const { surface, calls } = fakeSurface();
    t.drawer.onShow!({ sub: null }, surface);
    expect(calls.filter((c) => c.keyId === CLI_KEY.tangent)).toEqual([]);
    t.world.sessions = [live({ children: [{ sessionId: CHILD, log: working }] })];
    t.emit();
    const strip = plays(calls).filter((c) => c.keyId === CLI_KEY.tangent);
    expect(strip).toHaveLength(1);
    expect(strip[0]!.intervalMs).toBe(CARD_TICK_MS);
    expect(strip[0]!.frame(0)).toBe(t.frames({ on: false, activity: "strip" })[0]);
    expect(strip[0]!.frame(1)).not.toBe(strip[0]!.frame(0));
    calls.length = 0;
    t.world.sessions = [live({ children: [{ sessionId: CHILD, log: waiting }] })];
    t.emit();
    const blink = plays(calls);
    expect(blink.map((c) => c.keyId)).toEqual([CLI_KEY.tangent]);
    expect(blink[0]!.frame(5)).not.toBe(blink[0]!.frame(0));
    expect(blink[0]!.frame(10)).toBe(blink[0]!.frame(0));
    calls.length = 0;
    t.drawer.onHide!();
    expect(calls).toContainEqual({ op: "stop", keyId: CLI_KEY.tangent });
    calls.length = 0;
    t.world.sessions = [live({ children: [{ sessionId: CHILD, log: working }] })];
    t.emit();
    expect(calls).toEqual([]);
  });

  it("showing the drawer while a child works starts the animation at once", () => {
    const t = setup();
    t.world.sessions = [live({ children: [{ sessionId: CHILD, log: waiting }] })];
    t.emit();
    expect(t.drawer.imageFor!(CLI_KEY.tangent)).toBe(t.frames({ on: false, activity: "blink" })[0]);
    const { surface, calls } = fakeSurface();
    t.drawer.onShow!({ sub: null }, surface);
    expect(plays(calls).map((c) => c.keyId)).toEqual([CLI_KEY.tangent]);
  });

  // The core ends the view on KEYS_LOST and WORK_START (X7): the surface goes stale, then onHide runs.
  it.each(["KEYS_LOST", "WORK_START"])("%s: the animation stops and no Tangent write follows", () => {
    const t = setup();
    t.world.sessions = [live({ children: [{ sessionId: CHILD, log: working }] })];
    t.emit();
    const { surface, calls, state } = fakeSurface();
    t.drawer.onShow!({ sub: null }, surface);
    calls.length = 0;
    state.live = false;
    t.world.sessions = [live({ children: [{ sessionId: CHILD, log: waiting }] })];
    t.emit();
    t.drawer.onHide!();
    t.emit();
    expect(calls.filter((c) => c.op !== "stop")).toEqual([]);
  });
});
