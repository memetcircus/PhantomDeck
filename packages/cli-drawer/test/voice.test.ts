/**
 * Voice key (R18, R8.5, R25.3): the state machine examples, the REC image,
 * and the key over the real send pipeline with fake ports. Nothing is typed.
 */
import { describe, expect, it, vi } from "vitest";
import { createSilentLogger, VOICE_NO_MICROPHONE_NOTIFICATION_MESSAGE, VOICE_NO_MICROPHONE_NOTIFICATION_TITLE, type DrawerNav, type KeySurface } from "@phantomdeck/core";
import { voicePendingSvg, voiceRecSvg, REC_LABEL, SEND_LABEL } from "../src/drawer/card-renderer";
import { createCliDrawer, createSendPipeline } from "../src/drawer/cli-drawer";
import { CLI_KEY } from "../src/drawer/layout";
import { createCliLog } from "../src/drawer/logging";
import { CLI_MESSAGES } from "../src/drawer/notifications";
import { createVoiceKey } from "../src/drawer/voice-key";
import type { CliSnapshot, CliWatcherChange, LiveSession } from "../src/drawer/watcher";
import { voiceImages } from "../src/install";
import type { KeystrokePort } from "../src/mac/keystroke-port";
import { TERMINAL_BUNDLE_IDS } from "../src/mac/scripts";
import type { FrontTabResult } from "../src/mac/terminal-port";
import type { GuardFailure } from "../src/model/guard";
import { VOICE_NORMAL, VOICE_PENDING_RESET_MS, VOICE_REC_RESET_MS, voicePressCommand, voiceStep } from "../src/model/voice";

const A = "sess_11111111-1111-4111-8111-111111111111";
const B = "sess_33333333-3333-4333-8333-333333333333";
const ITERM = TERMINAL_BUNDLE_IDS.iterm2;
const ART = "data:image/png;base64,QVJU";
const FRAME = "data:image/png;base64,RlJBTUU=";

describe("voiceStep examples (R18)", () => {
  it("start: a passing press in normal sends /voice and records for the target", () => {
    expect(voiceStep(VOICE_NORMAL, { type: "press", target: A, guard: "pass" }, 10)).toEqual([
      { kind: "rec", sessionId: A, since: 10 },
      [{ name: "voice" }],
    ]);
  });

  it("stop: a passing press in REC for the recording session sends one Enter", () => {
    const rec = { kind: "rec" as const, sessionId: A, since: 10 };
    expect(voiceStep(rec, { type: "press", target: A, guard: "pass", turns: 3 }, 20)).toEqual([
      { kind: "pending", sessionId: A, since: 20, baseline: 3 },
      [{ name: "enter" }],
    ]);
  });
  it("submit: a passing press in pending sends one Enter, never /voice, and goes to normal", () => {
    const pending = { kind: "pending" as const, sessionId: A, since: 20, baseline: 3 };
    expect(voiceStep(pending, { type: "press", target: A, guard: "pass" }, 30)).toEqual([VOICE_NORMAL, [{ name: "enter" }]]);
    expect(voiceStep(pending, { type: "press", target: B, guard: "pass" }, 30)).toEqual([pending, []]);
    expect(voiceStep(pending, { type: "press", target: A, guard: "fail" }, 30)).toEqual([pending, []]);
    expect(voicePressCommand(pending, 30)).toEqual({ name: "enter" });
  });
  it("pending clears without a send on a new turn_start, on session end and after 10 minutes", () => {
    const pending = { kind: "pending" as const, sessionId: A, since: 20, baseline: 3 };
    expect(voiceStep(pending, { type: "turns", sessionId: A, count: 3 }, 30)[0]).toBe(pending);
    expect(voiceStep(pending, { type: "turns", sessionId: B, count: 9 }, 30)[0]).toBe(pending);
    expect(voiceStep(pending, { type: "turns", sessionId: A, count: 4 }, 30)).toEqual([VOICE_NORMAL, []]);
    expect(voiceStep(pending, { type: "ended", sessionId: B }, 30)[0]).toBe(pending);
    expect(voiceStep(pending, { type: "ended", sessionId: A }, 30)).toEqual([VOICE_NORMAL, []]);
    expect(voiceStep(pending, { type: "tick", now: 20 + VOICE_PENDING_RESET_MS - 1 }, 0)[0]).toBe(pending);
    expect(voiceStep(pending, { type: "tick", now: 20 + VOICE_PENDING_RESET_MS }, 0)).toEqual([VOICE_NORMAL, []]);
    // REC keeps its 2 minute reset; pending is not reset by it.
    expect(voiceStep(pending, { type: "tick", now: 20 + VOICE_REC_RESET_MS }, 0)[0]).toBe(pending);
  });
  it("pending with an unknown baseline adopts the first count and then clears on a higher one", () => {
    const pending = { kind: "pending" as const, sessionId: A, since: 20, baseline: null };
    const [adopted] = voiceStep(pending, { type: "turns", sessionId: A, count: 5 }, 30);
    expect(adopted).toEqual({ ...pending, baseline: 5 });
    expect(voiceStep(adopted, { type: "turns", sessionId: A, count: 6 }, 40)[0]).toEqual(VOICE_NORMAL);
  });

  it("a guard failure keeps the state in both states (R18.2, R18.4)", () => {
    const rec = { kind: "rec" as const, sessionId: A, since: 10 };
    const [n, nc] = voiceStep(VOICE_NORMAL, { type: "press", target: A, guard: "fail" }, 20);
    expect([n, nc]).toEqual([VOICE_NORMAL, []]);
    const [r, rc] = voiceStep(rec, { type: "press", target: A, guard: "fail" }, 20);
    expect(r).toBe(rec);
    expect(rc).toEqual([]);
  });

  it("timeout: a tick 120 000 ms after REC began resets with nothing sent (R18.5)", () => {
    const rec = { kind: "rec" as const, sessionId: A, since: 10 };
    expect(voiceStep(rec, { type: "tick", now: 10 + VOICE_REC_RESET_MS - 1 }, 0)[0]).toBe(rec);
    expect(voiceStep(rec, { type: "tick", now: 10 + VOICE_REC_RESET_MS }, 0)).toEqual([VOICE_NORMAL, []]);
  });

  it("session end: only the recording session's end resets (R18.6)", () => {
    const rec = { kind: "rec" as const, sessionId: A, since: 10 };
    expect(voiceStep(rec, { type: "ended", sessionId: B }, 20)[0]).toBe(rec);
    expect(voiceStep(rec, { type: "ended", sessionId: A }, 20)).toEqual([VOICE_NORMAL, []]);
  });

  it("voicePressCommand: voice in normal or expired REC, enter in REC", () => {
    const rec = { kind: "rec" as const, sessionId: A, since: 10 };
    expect(voicePressCommand(VOICE_NORMAL, 0)).toEqual({ name: "voice" });
    expect(voicePressCommand(rec, 20)).toEqual({ name: "enter" });
    expect(voicePressCommand(rec, 10 + VOICE_REC_RESET_MS)).toEqual({ name: "voice" });
  });
});

describe("SEND image", () => {
  it("is the voice art with a band and one bold white SEND line, not red, no dot", () => {
    const svg = voicePendingSvg(ART, FRAME);
    expect(svg).toContain(`href="${ART}"`);
    expect(svg.match(/<text /g)).toHaveLength(1);
    expect(svg).toContain(`>${SEND_LABEL}</text>`);
    expect(svg).toMatch(/<text [^>]*font-weight="bold"[^>]*fill="#ffffff"/);
    expect(svg).not.toContain("<circle");
    expect(svg).not.toContain("#ff1a1a");
    expect(svg).not.toContain("<tspan");
    expect(svg).not.toContain("clip-path");
    expect(svg).not.toBe(voiceRecSvg(ART, FRAME));
  });
});
describe("REC image (R8.5)", () => {
  const texts = (svg: string) => [...svg.matchAll(/<text x="([\d.]+)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({ x: Number(m[1]), body: m[2] }));

  it("is a valid 144x144 SVG over the voice art: one bold white text line, no tspan or clip-path", () => {
    const svg = voiceRecSvg(ART, FRAME);
    expect(svg.startsWith("<svg ")).toBe(true);
    expect(svg).toContain('width="144" height="144" viewBox="0 0 144 144"');
    expect(svg.endsWith("</svg>")).toBe(true);
    // The art is the base layer; its own frame is never drawn over by a second frame.
    expect(svg.indexOf(`href="${ART}"`)).toBeLessThan(svg.indexOf("<text"));
    expect(svg).not.toContain(FRAME);
    expect(texts(svg)).toEqual([{ x: 56, body: REC_LABEL }]);
    expect(svg).toMatch(/<text [^>]*font-weight="bold"[^>]*fill="#ffffff"/);
    expect(svg).toContain("<circle");
    expect(svg).not.toContain("<tspan");
    expect(svg).not.toContain("clip-path");
  });

  it("without the art: a tile with the bone frame drawn last", () => {
    const svg = voiceRecSvg(undefined, FRAME);
    expect(svg.indexOf(`href="${FRAME}"`)).toBeGreaterThan(svg.lastIndexOf("</text>"));
    expect(texts(svg).map((t) => t.body)).toEqual([REC_LABEL]);
  });

  it("escapes its text and keeps the art URI out of any text element", () => {
    const svg = voiceRecSvg('data:image/png;base64,"<x>', undefined);
    expect(texts(svg).map((t) => t.body)).toEqual(["REC"]);
    expect(svg).not.toMatch(/<text[^>]*>[^<]*[<>"][^<]*<\/text>/);
  });

  it("voiceImages builds each image once and falls back to a Voice tile without art", () => {
    const art = vi.fn(() => undefined);
    const images = voiceImages(art, () => undefined);
    const rec = images.recImage();
    expect(rec.startsWith("data:image/svg+xml;base64,")).toBe(true);
    expect(images.recImage()).toBe(rec);
    const normal = Buffer.from(images.normalImage().split(",")[1]!, "base64").toString("utf8");
    expect(normal).toContain(">Voice</text>");
    expect(voiceImages(() => ART, () => undefined).normalImage()).toBe(ART);
  });
});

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

function setup(mic: { has: () => Promise<boolean> } = { has: async () => true }) {
  const world = {
    sessions: [live()] as LiveSession[],
    front: { bundleId: ITERM, tty: "ttys003" } as FrontTabResult,
    /** The front tab after a focus call. */
    focused: null as FrontTabResult | null,
    send: "sent" as "sent" | GuardFailure,
  };
  let clock = 1_000_000;
  const log: string[] = [];
  const snapshot = (): CliSnapshot => ({ live: world.sessions, past: [], waiting: false });
  const sendFixed = vi.fn<KeystrokePort["sendFixed"]>(async (cmd, expect) => {
    log.push(`sendFixed:${cmd.name}:${expect.tty}`);
    return world.send;
  });
  const notify = vi.fn(async (_t: string, _m: string) => {});
  const pipeline = createSendPipeline({
    snapshot,
    terminal: {
      frontTab: async () => world.front,
      running: async () => new Set(["iterm2" as const]),
      focusTty: async (_app, tty) => {
        log.push(`focus:${tty}`);
        if (world.focused === null) return "not-found";
        world.front = world.focused;
        return "focused";
      },
    },
    keystroke: { sendFixed, sendInterrupt: async () => "sent" } as unknown as KeystrokePort,
    liveNow: async () => world.sessions.map((s) => ({ sessionId: s.sessionId, tty: s.tty })),
    delay: async () => {},
    notify,
    log: createCliLog(createSilentLogger()),
  });
  const changes = new Set<(c: CliWatcherChange) => void>();
  const polls = new Set<() => void>();
  const voice = createVoiceKey({
    send: pipeline,
    now: () => clock,
    watcher: {
      subscribe: (l) => (changes.add(l), () => changes.delete(l)),
      subscribePolls: (l) => (polls.add(l), () => polls.delete(l)),
    },
    recImage: () => "REC-IMAGE",
    pendingImage: () => "SEND-IMAGE",
    normalImage: () => "VOICE-IMAGE",
    hasAudioInput: mic.has,
    notify,
  });
  const drawer = createCliDrawer({ send: pipeline, voice });
  const images: string[] = [];
  const surface: KeySurface = {
    isLive: () => true,
    setImage: (keyId, image) => {
      expect(keyId).toBe(CLI_KEY.voice);
      images.push(image);
    },
    play: () => {},
    stop: () => {},
  };
  const nav: DrawerNav = { close: vi.fn(), openSub: () => {}, closeSub: () => {} };
  const press = () => drawer.onPress(CLI_KEY.voice, nav);
  const poll = (advanceMs: number, ended: string[] = []) => {
    clock += advanceMs;
    for (const l of [...changes]) l({ snapshot: snapshot(), ended, waitingChanged: false });
    for (const l of [...polls]) l();
  };
  return { world, log, notify, voice, drawer, surface, images, nav, press, poll, sendFixed };
}

describe("Voice key over the send pipeline (R18, R25.3)", () => {
  it("bug: press 3 after a stopped recording sends exactly one bare Enter, never /voice, and the key is not REC", async () => {
    const t = setup();
    await t.press();
    await t.press();
    expect(t.voice.state().kind).toBe("pending");
    await t.press();
    expect(t.sendFixed.mock.calls.map(([cmd]) => cmd.name)).toEqual(["voice", "enter", "enter"]);
    expect(t.voice.state()).toEqual(VOICE_NORMAL);
    expect(t.voice.imageFor()).toBeUndefined();
    // A fourth press starts a new cycle on the now empty input.
    await t.press();
    expect(t.sendFixed.mock.calls.at(-1)![0].name).toBe("voice");
    expect(t.voice.state().kind).toBe("rec");
  });
  it("a keyboard Enter (a new turn_start) clears pending without a send; the next press is /voice", async () => {
    const t = setup();
    t.drawer.onShow?.({} as never, t.surface);
    await t.press();
    await t.press();
    t.poll(1000);
    expect(t.voice.state().kind).toBe("pending");
    t.world.sessions = [live({ turnStarts: 1 })];
    t.poll(1000);
    expect(t.voice.state()).toEqual(VOICE_NORMAL);
    expect(t.images).toEqual(["REC-IMAGE", "SEND-IMAGE", "VOICE-IMAGE"]);
    expect(t.sendFixed).toHaveBeenCalledTimes(2);
    await t.press();
    expect(t.sendFixed.mock.calls.at(-1)![0].name).toBe("voice");
  });
  it("pending: session end clears, 10 minute reset clears, a guard failure keeps it", async () => {
    const t = setup();
    await t.press();
    await t.press();
    t.world.front = { bundleId: "com.apple.finder", tty: null };
    expect(await t.press()).toEqual({ feedback: "alert" });
    expect(t.voice.state().kind).toBe("pending");
    t.poll(VOICE_REC_RESET_MS + 1);
    expect(t.voice.state().kind).toBe("pending");
    t.poll(0, [A]);
    expect(t.voice.state()).toEqual(VOICE_NORMAL);
    t.world.front = { bundleId: ITERM, tty: "ttys003" };
    await t.press();
    await t.press();
    t.poll(VOICE_PENDING_RESET_MS);
    expect(t.voice.state()).toEqual(VOICE_NORMAL);
  });
  it("first press types /voice and Enter and shows REC; second press sends one Enter and shows SEND; third press sends one Enter and returns to the art", async () => {
    const t = setup();
    t.drawer.onShow?.({} as never, t.surface);
    expect(t.drawer.imageFor?.(CLI_KEY.voice)).toBeUndefined();
    expect(await t.press()).toEqual({ feedback: "ok" });
    expect(t.voice.state()).toMatchObject({ kind: "rec", sessionId: A });
    expect(t.drawer.imageFor?.(CLI_KEY.voice)).toBe("REC-IMAGE");
    expect(await t.press()).toEqual({ feedback: "ok" });
    expect(t.voice.state()).toMatchObject({ kind: "pending", sessionId: A });
    expect(t.drawer.imageFor?.(CLI_KEY.voice)).toBe("SEND-IMAGE");
    expect(await t.press()).toEqual({ feedback: "ok" });
    expect(t.log).toEqual(["sendFixed:voice:ttys003", "sendFixed:enter:ttys003", "sendFixed:enter:ttys003"]);
    expect(t.sendFixed.mock.calls.map(([cmd]) => cmd)).toEqual([{ name: "voice" }, { name: "enter" }, { name: "enter" }]);
    expect(t.voice.state()).toEqual(VOICE_NORMAL);
    expect(t.images).toEqual(["REC-IMAGE", "SEND-IMAGE", "VOICE-IMAGE"]);
    // The drawer stays open.
    expect(t.nav.close).not.toHaveBeenCalled();
  });

  it("the stop Enter goes to the recording session: its tab is focused when another one is in front", async () => {
    const t = setup();
    t.world.sessions = [live(), live({ sessionId: B, tty: "ttys001", activityMs: 99 })];
    await t.press();
    expect(t.voice.state()).toMatchObject({ kind: "rec", sessionId: A });
    // B is newer, but the Enter must reach A.
    t.world.front = { bundleId: ITERM, tty: "ttys001" };
    t.world.focused = { bundleId: ITERM, tty: "ttys003" };
    await t.press();
    expect(t.log).toEqual(["sendFixed:voice:ttys003", "focus:ttys003", "sendFixed:enter:ttys003"]);
    expect(t.voice.state()).toMatchObject({ kind: "pending", sessionId: A });
    // The submit Enter also goes to A.
    t.world.front = { bundleId: ITERM, tty: "ttys001" };
    await t.press();
    expect(t.log.slice(3)).toEqual(["focus:ttys003", "sendFixed:enter:ttys003"]);
    expect(t.voice.state()).toEqual(VOICE_NORMAL);
  });

  it("a failing guard sends nothing, notifies and keeps the state in both states", async () => {
    const t = setup();
    t.world.front = { bundleId: "com.apple.finder", tty: null };
    expect(await t.press()).toEqual({ feedback: "alert" });
    expect(t.voice.state()).toEqual(VOICE_NORMAL);
    t.world.front = { bundleId: ITERM, tty: "ttys003" };
    await t.press();
    t.world.front = { bundleId: "com.apple.finder", tty: null };
    expect(await t.press()).toEqual({ feedback: "alert" });
    expect(t.voice.state()).toMatchObject({ kind: "rec", sessionId: A });
    t.world.send = "wrong-tab";
    t.world.front = { bundleId: ITERM, tty: "ttys003" };
    expect(await t.press()).toEqual({ feedback: "alert" });
    expect(t.voice.state()).toMatchObject({ kind: "rec", sessionId: A });
    expect(t.sendFixed.mock.calls.map(([cmd]) => cmd.name)).toEqual(["voice", "enter"]);
    expect(t.notify).toHaveBeenCalled();
  });

  it("timeout: a poll two minutes after REC began resets the image, nothing sent", async () => {
    const t = setup();
    t.drawer.onShow?.({} as never, t.surface);
    await t.press();
    t.poll(VOICE_REC_RESET_MS - 1);
    expect(t.voice.state().kind).toBe("rec");
    t.poll(1);
    expect(t.voice.state()).toEqual(VOICE_NORMAL);
    expect(t.images).toEqual(["REC-IMAGE", "VOICE-IMAGE"]);
    expect(t.sendFixed).toHaveBeenCalledTimes(1);
  });

  it("session end resets the image; another session's end does not", async () => {
    const t = setup();
    t.drawer.onShow?.({} as never, t.surface);
    await t.press();
    t.poll(0, [B]);
    expect(t.voice.state().kind).toBe("rec");
    t.poll(0, [A]);
    expect(t.voice.state()).toEqual(VOICE_NORMAL);
    expect(t.images).toEqual(["REC-IMAGE", "VOICE-IMAGE"]);
  });

  it("a recording session gone before the stop press sends nothing, says it ended and resets", async () => {
    const t = setup();
    await t.press();
    t.world.sessions = [live({ sessionId: B, tty: "ttys001" })];
    expect(await t.press()).toEqual({ feedback: "alert" });
    expect(t.voice.state()).toEqual(VOICE_NORMAL);
    expect(t.sendFixed).toHaveBeenCalledTimes(1);
    expect(t.notify.mock.calls.map(([, m]) => m)).toEqual([CLI_MESSAGES.sessionEnded]);
  });

  it("closed drawer: state changes write no image; the next open reads imageFor", async () => {
    const t = setup();
    t.drawer.onShow?.({} as never, t.surface);
    t.drawer.onHide?.();
    await t.press();
    expect(t.images).toEqual([]);
    expect(t.drawer.imageFor?.(CLI_KEY.voice)).toBe("REC-IMAGE");
  });
});

describe("Voice key microphone check", () => {
  it("no microphone: sends nothing, stays idle, notifies and alerts", async () => {
    const t = setup({ has: async () => false });
    const r = await t.press();
    expect(r).toEqual({ feedback: "alert" });
    expect(t.sendFixed).not.toHaveBeenCalled();
    expect(t.voice.state()).toEqual(VOICE_NORMAL);
    expect(t.notify).toHaveBeenCalledWith(VOICE_NO_MICROPHONE_NOTIFICATION_TITLE, VOICE_NO_MICROPHONE_NOTIFICATION_MESSAGE);
  });
  it("a failed check counts as available", async () => {
    const t = setup({ has: async () => { throw new Error("x"); } });
    await t.press();
    expect(t.voice.state().kind).toBe("rec");
    expect(t.notify).not.toHaveBeenCalled();
  });
  it("the stop and send presses do not check the microphone", async () => {
    let calls = 0;
    const t = setup({ has: async () => (calls++, true) });
    await t.press();
    await t.press();
    await t.press();
    expect(calls).toBe(1);
  });
});
