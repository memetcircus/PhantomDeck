/**
 * Compact key (R21.1, R21.2, R25.3) over the real send pipeline and the real
 * Voice key, with fake ports. Nothing is typed.
 */
import { describe, expect, it, vi } from "vitest";
import { createSilentLogger, type DrawerNav } from "@phantomdeck/core";
import { createCliDrawer, createSendPipeline } from "../src/drawer/cli-drawer";
import { CLI_KEY } from "../src/drawer/layout";
import { createCliLog } from "../src/drawer/logging";
import { CLI_MESSAGES } from "../src/drawer/notifications";
import { createVoiceKey } from "../src/drawer/voice-key";
import type { CliSnapshot, LiveSession } from "../src/drawer/watcher";
import type { KeystrokePort } from "../src/mac/keystroke-port";
import { TERMINAL_BUNDLE_IDS } from "../src/mac/scripts";
import type { FrontTabResult } from "../src/mac/terminal-port";
import type { GuardFailure } from "../src/model/guard";

const A = "sess_11111111-1111-4111-8111-111111111111";
const B = "sess_33333333-3333-4333-8333-333333333333";
const ITERM = TERMINAL_BUNDLE_IDS.iterm2;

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
    sessions: [live()] as LiveSession[],
    front: { bundleId: ITERM, tty: "ttys003" } as FrontTabResult,
    focused: null as FrontTabResult | null,
    send: "sent" as "sent" | GuardFailure,
  };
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
    keystroke: { sendFixed },
    liveNow: async () => world.sessions.map((s) => ({ sessionId: s.sessionId, tty: s.tty })),
    delay: async () => {},
    notify,
    log: createCliLog(createSilentLogger()),
  });
  const voice = createVoiceKey({
    send: pipeline,
    now: () => 1_000_000,
    recImage: () => "REC-IMAGE",
    pendingImage: () => "SEND-IMAGE",
    normalImage: () => "VOICE-IMAGE",
  });
  const drawer = createCliDrawer({ send: pipeline, voice });
  const nav: DrawerNav = { close: vi.fn(), openSub: () => {}, closeSub: () => {} };
  const compact = () => drawer.onPress(CLI_KEY.compact, nav);
  const voicePress = () => drawer.onPress(CLI_KEY.voice, nav);
  return { world, log, notify, voice, drawer, nav, compact, voicePress, sendFixed };
}

describe("Compact key over the send pipeline (R21, R25.3)", () => {
  it("sends /compact and one Enter to the front kiro-cli tab, no confirmation, and the drawer stays open", async () => {
    const t = setup();
    expect(await t.compact()).toEqual({ feedback: "ok" });
    expect(t.sendFixed.mock.calls.map(([cmd, expect]) => [cmd, expect])).toEqual([
      [{ name: "compact" }, { bundleId: ITERM, tty: "ttys003" }],
    ]);
    expect(t.notify).not.toHaveBeenCalled();
    expect(t.nav.close).not.toHaveBeenCalled();
  });

  it("a failing guard sends nothing, notifies with the existing text and alerts", async () => {
    const t = setup();
    t.world.front = { bundleId: "com.apple.finder", tty: null };
    expect(await t.compact()).toEqual({ feedback: "alert" });
    expect(t.sendFixed).not.toHaveBeenCalled();
    expect(t.notify.mock.calls.map(([, m]) => m)).toEqual([CLI_MESSAGES.tabNotFound]);
    t.world.front = { bundleId: ITERM, tty: "ttys003" };
    t.world.send = "wrong-tab";
    expect(await t.compact()).toEqual({ feedback: "alert" });
    expect(t.notify.mock.calls.map(([, m]) => m).at(-1)).toBe(CLI_MESSAGES.guardFailed);
    expect(t.nav.close).not.toHaveBeenCalled();
  });

  it("no live session: sends nothing and says no Kiro CLI session was found", async () => {
    const t = setup();
    t.world.sessions = [];
    expect(await t.compact()).toEqual({ feedback: "alert" });
    expect(t.sendFixed).not.toHaveBeenCalled();
    expect(t.notify.mock.calls.map(([, m]) => m)).toEqual([CLI_MESSAGES.noSession]);
  });

  it("Voice pending for the target: sends nothing, focuses nothing, notifies and alerts; Voice keeps its state", async () => {
    const t = setup();
    await t.voicePress();
    await t.voicePress();
    expect(t.voice.state()).toMatchObject({ kind: "pending", sessionId: A });
    t.log.length = 0;
    expect(await t.compact()).toEqual({ feedback: "alert" });
    expect(t.log).toEqual([]);
    expect(t.sendFixed.mock.calls.map(([cmd]) => cmd.name)).toEqual(["voice", "enter"]);
    expect(t.notify.mock.calls.map(([, m]) => m)).toEqual(["Send or clear the dictated text first."]);
    expect(t.voice.state()).toMatchObject({ kind: "pending", sessionId: A });
    expect(t.nav.close).not.toHaveBeenCalled();
    // After the third Voice press submits the text, Compact works again.
    await t.voicePress();
    expect(await t.compact()).toEqual({ feedback: "ok" });
    expect(t.sendFixed.mock.calls.at(-1)![0]).toEqual({ name: "compact" });
  });

  it("Voice pending for another session does not block Compact to the front session", async () => {
    const t = setup();
    t.world.sessions = [live(), live({ sessionId: B, pid: 4343, tty: "ttys001", activityMs: 5 })];
    await t.voicePress();
    await t.voicePress();
    expect(t.voice.state()).toMatchObject({ kind: "pending", sessionId: A });
    t.world.front = { bundleId: ITERM, tty: "ttys001" };
    expect(await t.compact()).toEqual({ feedback: "ok" });
    expect(t.log.at(-1)).toBe("sendFixed:compact:ttys001");
  });
});
