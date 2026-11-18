import { describe, expect, it, vi } from "vitest";
import type { DrawerNav } from "@phantomdeck/core";
import { createCardPressFlow } from "../src/drawer/card-press";
import { createCliDrawer } from "../src/drawer/cli-drawer";
import { SLOT_KEY_IDS } from "../src/drawer/layout";
import { createCliLog } from "../src/drawer/logging";
import { CLI_MESSAGES } from "../src/drawer/notifications";
import { createPastResumeFlow } from "../src/drawer/past-resume";
import type { CliSnapshot, LiveSession, PastSession } from "../src/drawer/watcher";
import type { CliSettings } from "../src/io/settings";
import { OsaPortError } from "../src/mac/osascript";
import type { TerminalApp } from "../src/mac/scripts";
import { buildResumeCommand } from "../src/model/commands";

const HOME = "/Users/tester";
const KIRO = "/Users/tester/.local/bin/kiro-cli";
const SID = "sess_0a1b2c3d-1111-4222-8333-444455556666";
const FOLDER = "/Users/tester/Projects/my 'app'";
const SECRET_TITLE = "SECRET title";

const pastCard = (o: Partial<PastSession> = {}): PastSession => ({
  sessionId: SID,
  title: SECRET_TITLE,
  folder: FOLDER,
  lastModifiedMs: 0,
  dir: `/Users/tester/.kiro/sessions/ws/${SID}`,
  state: "past",
  badge: "2h",
  ...o,
});
const live = (n: number): LiveSession => ({
  sessionId: `sess_live-${n}`,
  pid: 100 + n,
  tty: `ttys00${n}`,
  ambiguous: false,
  app: "iterm2",
  state: "idle",
  activityMs: n,
  title: null,
  folder: null,
  modelId: null,
  children: [],
});

function setup(o: { settings?: CliSettings; dirs?: string[]; kiroCli?: boolean; installed?: Partial<Record<TerminalApp, boolean>>; openWindow?: () => Promise<void> } = {}) {
  const openWindow = vi.fn<(app: TerminalApp, command: string) => Promise<void>>(o.openWindow ?? (async () => {}));
  const focusTty = vi.fn(async () => "focused" as const);
  const notify = vi.fn(async (_t: string, _m: string) => {});
  const lines: string[] = [];
  const logger = {
    debug: () => {},
    info: (m: string, ...a: unknown[]) => lines.push(m + JSON.stringify(a)),
    warn: (m: string, ...a: unknown[]) => lines.push(m + JSON.stringify(a)),
    error: (m: string, ...a: unknown[]) => lines.push(m + JSON.stringify(a)),
  };
  const log = createCliLog(logger);
  const installed = { iterm2: true, terminal: true, ...o.installed };
  const dirs = new Set(o.dirs ?? [FOLDER]);
  const settings = o.settings ?? { preferredTerminal: "iterm2", resumeIdForm: "session-id" };
  const resume = createPastResumeFlow({
    terminal: { installed: async (app) => installed[app] === true, openWindow },
    settings: { load: async () => settings },
    resolveTool: (name) => (o.kiroCli === false ? { status: "missing", name } : { status: "found", path: KIRO, source: "extra-dir" }),
    notify,
    log,
    home: HOME,
    isDirectory: async (p) => dirs.has(p),
  });
  return { resume, openWindow, focusTty, notify, lines, log };
}
const nav = (): DrawerNav & { closed: number } => {
  const n = { closed: 0, close: () => void n.closed++, openSub: () => {}, closeSub: () => {} };
  return n;
};

describe("past card resume (R13, R14)", () => {
  it("opens one new window whose command equals buildResumeCommand with the session-id form", async () => {
    const s = setup();
    expect(await s.resume.press(pastCard())).toEqual({ feedback: "ok" });
    expect(s.openWindow).toHaveBeenCalledTimes(1);
    expect(s.openWindow).toHaveBeenCalledWith("iterm2", buildResumeCommand(FOLDER, KIRO, SID, "session-id"));
    expect(s.notify).not.toHaveBeenCalled();
  });

  it("uses the uuid form and Terminal.app when the settings say so, and falls back when iTerm2 is missing", async () => {
    let s = setup({ settings: { preferredTerminal: "terminal", resumeIdForm: "uuid" } });
    await s.resume.press(pastCard());
    expect(s.openWindow).toHaveBeenCalledWith("terminal", buildResumeCommand(FOLDER, KIRO, SID, "uuid"));
    s = setup({ installed: { iterm2: false } });
    await s.resume.press(pastCard());
    expect(s.openWindow.mock.calls[0]![0]).toBe("terminal");
  });

  it("a missing folder, a relative folder and no folder each notify and open nothing", async () => {
    for (const folder of ["/Users/tester/gone", "rel/dir", null, "/a\nb"]) {
      const s = setup();
      expect(await s.resume.press(pastCard({ folder }))).toEqual({ feedback: "alert" });
      expect(s.openWindow).not.toHaveBeenCalled();
      expect(s.notify).toHaveBeenCalledWith("Kiro CLI", CLI_MESSAGES.folderInvalid);
    }
  });

  it("a missing kiro-cli notifies and opens nothing", async () => {
    const s = setup({ kiroCli: false });
    expect(await s.resume.press(pastCard())).toEqual({ feedback: "alert" });
    expect(s.openWindow).not.toHaveBeenCalled();
    expect(s.notify).toHaveBeenCalledWith("Kiro CLI", CLI_MESSAGES.kiroCliMissing);
  });

  it("an id the uuid form refuses opens nothing; a permission error shows the permission text", async () => {
    let s = setup({ settings: { preferredTerminal: "iterm2", resumeIdForm: "uuid" } });
    expect(await s.resume.press(pastCard({ sessionId: "sess_not-a-uuid" }))).toEqual({ feedback: "alert" });
    expect(s.openWindow).not.toHaveBeenCalled();
    s = setup({
      openWindow: async () => {
        throw new OsaPortError({ kind: "permission", permission: "automation", app: "iTerm2" });
      },
    });
    expect(await s.resume.press(pastCard())).toEqual({ feedback: "alert" });
    expect(s.notify).toHaveBeenCalledWith("Kiro CLI", "PhantomDeck needs Automation permission for iTerm2.");
  });

  it("never logs the title, folder or Session_Id above debug", async () => {
    const s = setup();
    await s.resume.press(pastCard());
    await s.resume.press(pastCard({ folder: "/Users/tester/gone" }));
    const all = s.lines.join("\n");
    expect(all).not.toContain("SECRET");
    expect(all).not.toContain(SID);
    expect(all).not.toContain("my 'app'");
  });
});

describe("past card press through the drawer (R13, R32.12, fix 4e9e174)", () => {
  function drawerWith(snapshot: CliSnapshot) {
    const s = setup();
    const cardPress = createCardPressFlow({
      snapshot: () => snapshot,
      terminal: { running: async () => new Set<TerminalApp>(["iterm2"]), focusTty: s.focusTty },
      notify: s.notify,
      log: s.log,
      resume: s.resume,
    });
    return { ...s, drawer: createCliDrawer({ cardPress }) };
  }

  it("a Short_Press on a past card after the live cards resumes it; the drawer stays open and nothing is focused", async () => {
    const d = drawerWith({ live: [live(1), live(2)], past: [pastCard()], waiting: false });
    const n = nav();
    await d.drawer.onRelease!(SLOT_KEY_IDS[2]!, n, { heldMs: 100, held: false });
    expect(d.openWindow).toHaveBeenCalledTimes(1);
    expect(d.focusTty).not.toHaveBeenCalled();
    expect(n.closed).toBe(0);
    // Slot 1 is a live card: it focuses and opens no window.
    await d.drawer.onRelease!(SLOT_KEY_IDS[0]!, n, { heldMs: 100, held: false });
    expect(d.focusTty).toHaveBeenCalledTimes(1);
    expect(d.openWindow).toHaveBeenCalledTimes(1);
  });

  it("holding a past card acts as a Short_Press at key-up", async () => {
    const d = drawerWith({ live: [], past: [pastCard()], waiting: false });
    const n = nav();
    // No hold-stop flow: the drawer runs the card press on every key-up, held or not.
    await d.drawer.onRelease!(SLOT_KEY_IDS[0]!, n, { heldMs: 1500, held: true });
    expect(d.openWindow).toHaveBeenCalledTimes(1);
    expect(n.closed).toBe(0);
  });

  it("an empty slot after the past cards is ignored", async () => {
    const d = drawerWith({ live: [], past: [pastCard()], waiting: false });
    expect(await d.drawer.onRelease!(SLOT_KEY_IDS[1]!, nav(), { heldMs: 10, held: false })).toEqual({ feedback: "ignored" });
    expect(d.openWindow).not.toHaveBeenCalled();
  });
});
