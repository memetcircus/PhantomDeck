/**
 * Hold to stop (task 4.5, R32) over mocked ports. Nothing is typed: the
 * keystroke port is a recorder.
 */
import { describe, expect, it, vi } from "vitest";
import { ContributionHost, DrawerRegistry, LAYOUT, type DrawerNav, type FlowResult } from "@phantomdeck/core";
import { createCardPressFlow } from "../src/drawer/card-press";
import { createCliDrawer } from "../src/drawer/cli-drawer";
import { createHoldStopFlow } from "../src/drawer/hold-stop";
import { CLI_DRAWER, CLI_KEY, SLOT_KEY_IDS } from "../src/drawer/layout";
import { createCliLog } from "../src/drawer/logging";
import { CLI_MESSAGES } from "../src/drawer/notifications";
import type { CliSnapshot, LiveSession } from "../src/drawer/watcher";
import { OsaPortError } from "../src/mac/osascript";
import { TERMINAL_BUNDLE_IDS, type TerminalApp } from "../src/mac/scripts";
import type { FrontTabResult } from "../src/mac/terminal-port";
import type { GuardFailure } from "../src/model/guard";
import { EMPTY_LOG_STATE, type LogState } from "../src/model/log-records";
import { REGISTRY_OPTIONS } from "./helpers/deps";
import type { Logger } from "@phantomdeck/core";

const ITERM = TERMINAL_BUNDLE_IDS.iterm2;
const SLOT0 = SLOT_KEY_IDS[0]!;
const OPEN: LogState = { openApprovals: new Set(), lastTurn: "turn_start" };
const ENDED: LogState = { openApprovals: new Set(), lastTurn: "turn_end" };
const CHILD = "sess_99999999-1111-4111-8111-111111111111";

function session(o: Partial<LiveSession> = {}): LiveSession {
  return {
    sessionId: "sess_00000001-1111-4111-8111-111111111111",
    pid: 1001,
    tty: "ttys003",
    ambiguous: false,
    app: "iterm2",
    state: "working",
    activityMs: 1,
    title: "secret title",
    folder: "/Users/x/secret",
    modelId: null,
    children: [],
    ...o,
  };
}

interface Opts {
  sessions?: LiveSession[];
  front?: FrontTabResult | Error;
  focus?: "focused" | "not-found" | Error;
  fresh?: LogState[];
  send?: "sent" | GuardFailure | Error;
  liveNow?: { sessionId: string; tty: string | null }[];
}

function setup(o: Opts = {}) {
  let sessions = o.sessions ?? [session()];
  const log: string[] = [];
  const lines: string[] = [];
  let clock = 50_000;
  const snapshot = (): CliSnapshot => ({ live: sessions, past: [], waiting: false });
  const terminal = {
    running: async () => {
      log.push("running");
      return new Set<TerminalApp>(["iterm2"]);
    },
    focusTty: async (app: TerminalApp, tty: string) => {
      log.push(`focus:${app}:${tty}`);
      const r = o.focus ?? "focused";
      if (r instanceof Error) throw r;
      return r;
    },
    frontTab: async () => {
      log.push("frontTab");
      const r = o.front ?? { bundleId: ITERM, tty: "ttys003" };
      if (r instanceof Error) throw r;
      return r;
    },
  };
  const sendInterrupt = vi.fn(async (expect: { bundleId: string; tty: string }) => {
    log.push(`sendInterrupt:${expect.bundleId}:${expect.tty}`);
    const r = o.send ?? "sent";
    if (r instanceof Error) throw r;
    return r;
  });
  const notify = vi.fn(async (_t: string, _m: string) => {});
  const flash = vi.fn((keyId: string) => log.push(`flash:${keyId}`));
  const logger: Logger = {
    debug: () => {},
    info: (m: string) => void lines.push(m),
    warn: (m: string) => void lines.push(m),
    error: (m: string) => void lines.push(m),
  } as Logger;
  const cliLog = createCliLog(logger);
  const cardPress = createCardPressFlow({ snapshot, terminal, notify, log: cliLog });
  const shortPress = { press: vi.fn((k: string, n: DrawerNav) => cardPress.press(k, n)) };
  const flow = createHoldStopFlow({
    snapshot,
    terminal,
    keystroke: { sendInterrupt },
    liveNow: async () => {
      log.push("liveNow");
      return o.liveNow ?? sessions.map((s) => ({ sessionId: s.sessionId, tty: s.tty }));
    },
    freshLogs: async (s) => {
      log.push(`freshLogs:${[s.sessionId, ...s.children.map((c) => c.sessionId)].length}`);
      return o.fresh ?? [OPEN];
    },
    shortPress,
    flash,
    delay: async (ms) => {
      log.push(`delay:${ms}`);
    },
    now: () => clock,
    notify,
    log: cliLog,
  });
  const nav: DrawerNav = { close: vi.fn(), openSub: () => {}, closeSub: () => {} };
  const hold = async (keyId = SLOT0): Promise<{ hold: FlowResult; release: FlowResult }> => {
    const h = await flow.onHold(keyId, nav);
    const r = await flow.onRelease(keyId, nav, { heldMs: 1200, held: true });
    return { hold: h, release: r };
  };
  return {
    flow,
    log,
    lines,
    notify,
    flash,
    sendInterrupt,
    shortPress,
    nav,
    hold,
    tick: (ms: number) => void (clock += ms),
    setSessions: (s: LiveSession[]) => void (sessions = s),
  };
}

const messages = (notify: ReturnType<typeof vi.fn>) => notify.mock.calls.map((c) => c[1]);

describe("hold to stop flow (R32)", () => {
  it("holdMsFor is 1000 for the nine slots only", () => {
    const { flow } = setup();
    for (const id of SLOT_KEY_IDS) expect(flow.holdMsFor(id)).toBe(1000);
    for (const id of [CLI_KEY.voice, CLI_KEY.newSession, "cli.slot-10", "cli.slot-0"]) expect(flow.holdMsFor(id)).toBeUndefined();
  });

  it("runs focus, settle, fresh lease check, fresh frontTab, guard, Fresh_Log_Read, one sendInterrupt, then the flash", async () => {
    const t = setup();
    const r = await t.hold();
    expect(t.log).toEqual([
      "running",
      "focus:iterm2:ttys003",
      "delay:150",
      "liveNow",
      "frontTab",
      "freshLogs:1",
      `sendInterrupt:${ITERM}:ttys003`,
      `flash:${SLOT0}`,
    ]);
    expect(r).toEqual({ hold: { feedback: "ignored" }, release: { feedback: "ignored" } });
    expect(t.notify).not.toHaveBeenCalled();
    expect(t.shortPress.press).not.toHaveBeenCalled();
    expect(t.nav.close).not.toHaveBeenCalled();
    expect(t.flow.lastOutcome()).toEqual({ kind: "sent", sessionId: session().sessionId });
    // Logs name the keystroke only `interrupt`, with no tty or session data.
    expect(t.lines).toContain("cli interrupt sent");
    expect(t.lines.join("\n")).not.toMatch(/ttys|secret|sess_/);
  });

  it("a waiting card is stopped the same way", async () => {
    const t = setup({ sessions: [session({ state: "waiting" })] });
    await t.hold();
    expect(t.sendInterrupt).toHaveBeenCalledOnce();
  });

  it("a turn that ended before the Fresh_Log_Read sends nothing, alerts and does not notify", async () => {
    const t = setup({ fresh: [ENDED] });
    expect((await t.hold()).hold).toEqual({ feedback: "alert" });
    expect(t.sendInterrupt).not.toHaveBeenCalled();
    expect(t.flash).not.toHaveBeenCalled();
    expect(t.notify).not.toHaveBeenCalled();
    expect(t.flow.lastOutcome()).toEqual({ kind: "refused", reason: "no-open-turn" });
  });

  it("an Open_Turn only in a Tangent_Child still sends to the parent tty", async () => {
    const t = setup({
      sessions: [session({ children: [{ sessionId: CHILD, log: OPEN }] })],
      fresh: [ENDED, OPEN],
    });
    await t.hold();
    expect(t.log).toContain("freshLogs:2");
    expect(t.sendInterrupt).toHaveBeenCalledExactlyOnceWith({ bundleId: ITERM, tty: "ttys003" });
  });

  it("a second hold on the same tty within 3000 ms sends nothing and alerts; after 3000 ms it sends", async () => {
    const t = setup();
    await t.hold();
    t.log.length = 0;
    t.tick(2999);
    expect((await t.hold()).hold).toEqual({ feedback: "alert" });
    // The cooldown is checked before any port call.
    expect(t.log).toEqual([]);
    expect(t.notify).not.toHaveBeenCalled();
    expect(t.flow.lastOutcome()).toEqual({ kind: "refused", reason: "cooldown" });
    t.tick(1);
    await t.hold();
    expect(t.sendInterrupt).toHaveBeenCalledTimes(2);
  });

  it("two overlapping holds on one tty send one Ctrl+C", async () => {
    const t = setup();
    const a = t.flow.onHold(SLOT0, t.nav);
    const b = t.flow.onHold(SLOT0, t.nav);
    await Promise.all([a, b]);
    expect(t.sendInterrupt).toHaveBeenCalledOnce();
  });

  it.each([
    ["wrong-tab", { front: { bundleId: ITERM, tty: "ttys009" } }, CLI_MESSAGES.guardFailed],
    ["not-terminal", { front: { bundleId: "com.apple.finder", tty: null } }, CLI_MESSAGES.guardFailed],
    ["lease-gone", { liveNow: [] }, CLI_MESSAGES.sessionEnded],
    ["focus-failed", { focus: "not-found" }, CLI_MESSAGES.tabNotFound],
    ["wrong-tab", { send: "wrong-tab" }, CLI_MESSAGES.guardFailed],
  ] as const)("refusal %s: no Ctrl+C or flash, alert and the existing notification", async (reason, o, message) => {
    const t = setup(o as Opts);
    expect((await t.hold()).hold).toEqual({ feedback: "alert" });
    if (reason !== "wrong-tab" || !("send" in o)) expect(t.sendInterrupt).not.toHaveBeenCalled();
    expect(t.flash).not.toHaveBeenCalled();
    expect(messages(t.notify)).toEqual([message]);
    expect(t.flow.lastOutcome()).toEqual({ kind: "refused", reason });
  });

  it("an ambiguous or missing tty refuses without focus, with the R12.2 or R12.3 text", async () => {
    const a = setup({ sessions: [session({ ambiguous: true })] });
    expect((await a.hold()).hold).toEqual({ feedback: "alert" });
    expect(a.log).toEqual([]);
    expect(messages(a.notify)).toEqual([CLI_MESSAGES.ambiguousTty]);
    const b = setup({ sessions: [session({ tty: null })] });
    expect((await b.hold()).hold).toEqual({ feedback: "alert" });
    expect(b.log).toEqual([]);
    expect(messages(b.notify)).toEqual([CLI_MESSAGES.tabNotFound]);
  });

  it("a permission error notifies with the permission and app", async () => {
    const t = setup({ send: new OsaPortError({ kind: "permission", permission: "accessibility", app: "System Events" }) });
    expect((await t.hold()).hold).toEqual({ feedback: "alert" });
    expect(messages(t.notify)).toEqual(["PhantomDeck needs Accessibility permission for System Events."]);
    expect(t.flash).not.toHaveBeenCalled();
  });

  it("a hold on an idle card or an empty slot sends nothing and runs the Short_Press at key-up", async () => {
    const t = setup({ sessions: [session({ state: "idle" })] });
    expect((await t.hold()).release).toEqual({ feedback: "ok" });
    expect(t.sendInterrupt).not.toHaveBeenCalled();
    expect(t.shortPress.press).toHaveBeenCalledExactlyOnceWith(SLOT0, t.nav);
    expect(t.flow.lastOutcome()).toEqual({ kind: "not-consumed" });
    t.shortPress.press.mockClear();
    expect((await t.hold(SLOT_KEY_IDS[3]!)).release).toEqual({ feedback: "ignored" });
    expect(t.shortPress.press).toHaveBeenCalledExactlyOnceWith(SLOT_KEY_IDS[3], t.nav);
    expect(t.sendInterrupt).not.toHaveBeenCalled();
  });

  it("a Short_Press on a working card focuses and sends nothing", async () => {
    const t = setup();
    expect(await t.flow.onRelease(SLOT0, t.nav, { heldMs: 300, held: false })).toEqual({ feedback: "ok" });
    expect(t.log).toEqual(["running", "focus:iterm2:ttys003"]);
    expect(t.sendInterrupt).not.toHaveBeenCalled();
    expect(t.nav.close).not.toHaveBeenCalled();
  });
});

describe("hold to stop through the core ContributionHost and the drawer", () => {
  it("a key held to 1000 ms stops the turn; a key-up at 999 ms is a Short_Press", async () => {
    const t = setup();
    const registry = new DrawerRegistry(LAYOUT, REGISTRY_OPTIONS);
    registry.contributeDrawer(createCliDrawer({ holdStop: t.flow }));
    const timers: { fn: () => void; ms: number }[] = [];
    let now = 0;
    const host = new ContributionHost({
      registry,
      store: { getSnapshot: () => ({ epoch: 1 }), closeDrawer: vi.fn() },
      timer: { setTimeout: (fn, ms) => timers.push({ fn, ms }) - 1, clearTimeout: () => {} },
      now: () => now,
    });
    const feedback: FlowResult[] = [];
    const effect = { type: "KEY" as const, drawer: CLI_DRAWER, sub: null, keyId: SLOT0 };
    const pos = { row: 0, col: 2 } as Parameters<ContributionHost["keyUp"]>[0];
    const settle = () => new Promise((r) => setTimeout(r, 0));

    host.keyDown(effect, pos, (r) => feedback.push(r));
    now = 999;
    host.keyUp(pos);
    await settle();
    expect(t.sendInterrupt).not.toHaveBeenCalled();
    expect(t.shortPress.press).toHaveBeenCalledOnce();

    host.keyDown(effect, pos, (r) => feedback.push(r));
    expect(timers.at(-1)!.ms).toBe(1000);
    now = 2000;
    timers.at(-1)!.fn();
    await settle();
    now = 2500;
    host.keyUp(pos);
    await settle();
    expect(t.sendInterrupt).toHaveBeenCalledOnce();
    expect(t.shortPress.press).toHaveBeenCalledOnce();
  });
});
