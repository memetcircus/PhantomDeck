import { EMPTY_LOG_STATE } from "../src/model/log-records";
import { describe, expect, it, vi } from "vitest";
import { createSilentLogger, type DrawerNav } from "@phantomdeck/core";
import { createCardPressFlow, focusOrder } from "../src/drawer/card-press";
import { createCliDrawer } from "../src/drawer/cli-drawer";
import { CLI_KEY, SLOT_KEY_IDS } from "../src/drawer/layout";
import { createCliLog } from "../src/drawer/logging";
import { CLI_MESSAGES, CLI_NOTIFY_TITLE, permissionMessage } from "../src/drawer/notifications";
import type { CliSnapshot, LiveSession } from "../src/drawer/watcher";
import { OsaPortError } from "../src/mac/osascript";
import type { TerminalApp } from "../src/mac/terminal-port";

const PARENT = "sess_11111111-1111-4111-8111-111111111111";
const CHILD = "sess_22222222-2222-4222-8222-222222222222";

function live(o: Partial<LiveSession> = {}): LiveSession {
  return {
    sessionId: PARENT,
    pid: 4242,
    tty: "ttys003",
    ambiguous: false,
    app: "iterm2",
    state: "idle",
    activityMs: 10,
    title: "parent",
    folder: null,
    modelId: null,
    children: [],
    ...o,
  };
}

type FocusResult = "focused" | "not-found" | Error;

function setup(o: {
  sessions?: LiveSession[];
  running?: TerminalApp[];
  focus?: Partial<Record<TerminalApp, FocusResult>>;
} = {}) {
  const snapshot: CliSnapshot = { live: o.sessions ?? [live()], past: [], waiting: false };
  const calls: string[] = [];
  const running = vi.fn(async () => {
    calls.push("running");
    return new Set<TerminalApp>(o.running ?? ["iterm2", "terminal"]);
  });
  const focusTty = vi.fn(async (app: TerminalApp, tty: string) => {
    calls.push(`focus:${app}:${tty}`);
    const r = o.focus?.[app] ?? "not-found";
    if (r instanceof Error) throw r;
    return r;
  });
  // A keystroke spy next to the terminal port: the flow has no path to it (R12.5).
  const sendFixed = vi.fn();
  const notify = vi.fn(async (_title: string, _message: string) => {});
  const close = vi.fn();
  const nav: DrawerNav = { close, openSub: () => {}, closeSub: () => {} };
  const flow = createCardPressFlow({
    snapshot: () => snapshot,
    terminal: Object.assign({ running, focusTty }, { sendFixed }),
    notify,
    log: createCliLog(createSilentLogger()),
  });
  return { flow, calls, running, focusTty, sendFixed, notify, close, nav };
}

const SLOT0 = SLOT_KEY_IDS[0]!;

describe("focusOrder", () => {
  it("puts the cached app first, then the other running app", () => {
    expect(focusOrder("terminal", new Set(["iterm2", "terminal"]))).toEqual(["terminal", "iterm2"]);
    expect(focusOrder("iterm2", new Set(["iterm2", "terminal"]))).toEqual(["iterm2", "terminal"]);
    expect(focusOrder(null, new Set(["terminal", "iterm2"]))).toEqual(["iterm2", "terminal"]);
  });
  it("skips apps that are not running (R26.3)", () => {
    expect(focusOrder("iterm2", new Set(["terminal"]))).toEqual(["terminal"]);
    expect(focusOrder("terminal", new Set())).toEqual([]);
  });
});

describe("live card press (R12)", () => {
  it("reads running() fresh, then focuses in the cached app and keeps the drawer open", async () => {
    const f = setup({ sessions: [live({ app: "terminal" })], focus: { terminal: "focused" } });
    await expect(f.flow.press(SLOT0, f.nav)).resolves.toEqual({ feedback: "ok" });
    expect(f.calls).toEqual(["running", "focus:terminal:ttys003"]);
    expect(f.notify).not.toHaveBeenCalled();
    expect(f.close).not.toHaveBeenCalled();
    expect(f.sendFixed).not.toHaveBeenCalled();
  });

  it("tries the other running app when the cached app does not hold the tab", async () => {
    const f = setup({ focus: { iterm2: "not-found", terminal: "focused" } });
    await expect(f.flow.press(SLOT0, f.nav)).resolves.toEqual({ feedback: "ok" });
    expect(f.calls).toEqual(["running", "focus:iterm2:ttys003", "focus:terminal:ttys003"]);
    expect(f.close).not.toHaveBeenCalled();
  });

  it("calls no app that is not running", async () => {
    const f = setup({ running: ["terminal"], focus: { terminal: "focused" } });
    await f.flow.press(SLOT0, f.nav);
    expect(f.focusTty.mock.calls.map((c) => c[0])).toEqual(["terminal"]);
  });

  it("a card whose group has a Tangent_Child focuses the parent's tty (R7.20)", async () => {
    const f = setup({ sessions: [live({ children: [{ sessionId: CHILD, log: EMPTY_LOG_STATE }] })], focus: { iterm2: "focused" } });
    await f.flow.press(SLOT0, f.nav);
    expect(f.focusTty).toHaveBeenCalledExactlyOnceWith("iterm2", "ttys003");
  });

  it("presses the card on its slot in fillSlots order", async () => {
    const a = live({ sessionId: PARENT, tty: "ttys001" });
    const b = live({ sessionId: CHILD, tty: "ttys002" });
    const f = setup({ sessions: [a, b], focus: { iterm2: "focused" } });
    await f.flow.press(SLOT_KEY_IDS[1]!, f.nav);
    expect(f.focusTty).toHaveBeenCalledExactlyOnceWith("iterm2", "ttys002");
  });

  const failures: Array<{ name: string; o: Parameters<typeof setup>[0]; message: string; focusCalls: number }> = [
    { name: "ambiguous tty", o: { sessions: [live({ ambiguous: true })] }, message: CLI_MESSAGES.ambiguousTty, focusCalls: 0 },
    { name: "no tty", o: { sessions: [live({ tty: null, app: null })] }, message: CLI_MESSAGES.tabNotFound, focusCalls: 0 },
    { name: "not found in every running app", o: {}, message: CLI_MESSAGES.tabNotFound, focusCalls: 2 },
    { name: "no terminal app running", o: { running: [] }, message: CLI_MESSAGES.tabNotFound, focusCalls: 0 },
    {
      name: "a non-permission error in every app",
      o: { focus: { iterm2: new OsaPortError({ kind: "timeout" }), terminal: new OsaPortError({ kind: "failed" }) } },
      message: CLI_MESSAGES.tabNotFound,
      focusCalls: 2,
    },
    {
      name: "Automation permission missing",
      o: { focus: { iterm2: new OsaPortError({ kind: "permission", permission: "automation", app: "iTerm2" }), terminal: "focused" } },
      message: permissionMessage("automation", "iTerm2"),
      focusCalls: 1,
    },
  ];

  for (const c of failures) {
    it(`${c.name}: notifies, alerts, sends no keystroke and keeps the drawer open`, async () => {
      const f = setup(c.o);
      await expect(f.flow.press(SLOT0, f.nav)).resolves.toEqual({ feedback: "alert" });
      expect(f.notify).toHaveBeenCalledExactlyOnceWith(CLI_NOTIFY_TITLE, c.message);
      expect(f.focusTty).toHaveBeenCalledTimes(c.focusCalls);
      expect(f.sendFixed).not.toHaveBeenCalled();
      expect(f.close).not.toHaveBeenCalled();
    });
  }

  it("ambiguous and missing ttys never read running()", async () => {
    for (const s of [live({ ambiguous: true }), live({ tty: null })]) {
      const f = setup({ sessions: [s] });
      await f.flow.press(SLOT0, f.nav);
      expect(f.running).not.toHaveBeenCalled();
    }
  });

  it("an unexpected failure still alerts and keeps the drawer open", async () => {
    const f = setup();
    f.running.mockRejectedValueOnce(new Error("boom"));
    await expect(f.flow.press(SLOT0, f.nav)).resolves.toEqual({ feedback: "alert" });
    expect(f.close).not.toHaveBeenCalled();
  });

  it("an empty slot press is ignored and keeps the drawer open", async () => {
    const f = setup({ sessions: [live()] });
    await expect(f.flow.press(SLOT_KEY_IDS[1]!, f.nav)).resolves.toEqual({ feedback: "ignored" });
    expect(f.running).not.toHaveBeenCalled();
    expect(f.close).not.toHaveBeenCalled();
    expect(f.notify).not.toHaveBeenCalled();
  });

  it("a non-slot key is ignored", async () => {
    const f = setup();
    await expect(f.flow.press(CLI_KEY.newSession, f.nav)).resolves.toEqual({ feedback: "ignored" });
    expect(f.close).not.toHaveBeenCalled();
  });
});

describe("drawer contribution routes slot presses to the card press", () => {
  it("runs the card press at key-up (Short_Press, R32.1); key-down and other keys do not reach it", async () => {
    const press = vi.fn(async () => ({ feedback: "ok" as const }));
    const drawer = createCliDrawer({ cardPress: { press } });
    const nav: DrawerNav = { close: vi.fn(), openSub: () => {}, closeSub: () => {} };
    expect(drawer.holdMsFor?.(SLOT0)).toBe(1000);
    expect(drawer.holdMsFor?.(CLI_KEY.newSession)).toBeUndefined();
    expect(await drawer.onPress(SLOT0, nav)).toEqual({ feedback: "ignored" });
    expect(press).not.toHaveBeenCalled();
    await expect(drawer.onRelease!(SLOT0, nav, { heldMs: 200, held: false })).resolves.toEqual({ feedback: "ok" });
    expect(press).toHaveBeenCalledExactlyOnceWith(SLOT0, nav);
    await drawer.onPress(CLI_KEY.newSession, nav);
    await drawer.onRelease!(CLI_KEY.newSession, nav, { heldMs: 200, held: false });
    expect(press).toHaveBeenCalledOnce();
  });
});
