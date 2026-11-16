/**
 * The command send pipeline over mocked ports (R16, R17.5, R7.20). No real
 * keystroke, AppleScript or process.
 */
import { describe, expect, it, vi } from "vitest";
import { createSilentLogger } from "@phantomdeck/core";
import { createFreshLive, createSendPipeline, FOCUS_SETTLE_MS, sendFeedback, type SendOutcome } from "../src/drawer/cli-drawer";
import { createCliLog } from "../src/drawer/logging";
import { CLI_MESSAGES, CLI_NOTIFY_TITLE, permissionMessage } from "../src/drawer/notifications";
import type { CliSnapshot, LiveSession } from "../src/drawer/watcher";
import type { KeystrokePort } from "../src/mac/keystroke-port";
import { OsaPortError } from "../src/mac/osascript";
import { TERMINAL_BUNDLE_IDS, type TerminalApp } from "../src/mac/scripts";
import type { FrontTabResult } from "../src/mac/terminal-port";
import type { FixedCommand } from "../src/model/commands";
import type { GuardFailure } from "../src/model/guard";
import { EMPTY_LOG_STATE } from "../src/model/log-records";

const PARENT = "sess_11111111-1111-4111-8111-111111111111";
const CHILD = "sess_22222222-2222-4222-8222-222222222222";
const OTHER = "sess_33333333-3333-4333-8333-333333333333";
const ITERM = TERMINAL_BUNDLE_IDS.iterm2;
const TERM = TERMINAL_BUNDLE_IDS.terminal;
const VOICE: FixedCommand = { name: "voice" };

function live(o: Partial<LiveSession> = {}): LiveSession {
  return {
    sessionId: PARENT,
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

type Answer<T> = T | Error;

function setup(o: {
  sessions?: LiveSession[];
  /** Successive `frontTab` answers; the last repeats. */
  fronts?: Answer<FrontTabResult>[];
  focus?: Partial<Record<TerminalApp, Answer<"focused" | "not-found">>>;
  running?: TerminalApp[];
  liveNow?: { sessionId: string; tty: string | null }[];
  send?: Answer<"sent" | GuardFailure>;
} = {}) {
  const sessions = o.sessions ?? [live()];
  const snapshot: CliSnapshot = { live: sessions, past: [], waiting: false };
  const log: string[] = [];
  const fronts = o.fronts ?? [{ bundleId: ITERM, tty: "ttys003" }];
  let frontIndex = 0;
  const answer = <T>(a: Answer<T>): T => {
    if (a instanceof Error) throw a;
    return a;
  };
  const sendFixed = vi.fn<KeystrokePort["sendFixed"]>(async (cmd, expect) => {
    log.push(`sendFixed:${cmd.name}:${expect.bundleId}:${expect.tty}`);
    return answer(o.send ?? "sent");
  });
  const notify = vi.fn(async (_t: string, _m: string) => {});
  const pipeline = createSendPipeline({
    snapshot: () => snapshot,
    terminal: {
      frontTab: async () => {
        log.push("frontTab");
        const a = fronts[Math.min(frontIndex++, fronts.length - 1)]!;
        return answer(a);
      },
      running: async () => {
        log.push("running");
        return new Set(o.running ?? ["iterm2", "terminal"]);
      },
      focusTty: async (app, tty) => {
        log.push(`focus:${app}:${tty}`);
        return answer(o.focus?.[app] ?? "not-found");
      },
    },
    keystroke: { sendFixed },
    liveNow: async () => {
      log.push("liveNow");
      return o.liveNow ?? sessions.map((s) => ({ sessionId: s.sessionId, tty: s.tty }));
    },
    delay: async (ms) => {
      log.push(`delay:${ms}`);
    },
    notify,
    log: createCliLog(createSilentLogger()),
  });
  const messages = () => notify.mock.calls.map(([title, message]) => {
    expect(title).toBe(CLI_NOTIFY_TITLE);
    return message;
  });
  return { pipeline, log, sendFixed, notify, messages };
}

const refused = (reason: string, sessionId: string | null = PARENT): SendOutcome => ({ kind: "refused", reason, sessionId }) as SendOutcome;

describe("send pipeline order (R16.4)", () => {
  it("front session: frontTab, fresh live check, fresh frontTab, then sendFixed; no focus", async () => {
    const { pipeline, log, messages } = setup();
    expect(await pipeline.send(VOICE)).toEqual({ kind: "sent", sessionId: PARENT });
    expect(log).toEqual(["frontTab", "liveNow", "frontTab", `sendFixed:voice:${ITERM}:ttys003`]);
    expect(messages()).toEqual([]);
  });

  it("front tab elsewhere: focus the newest session, settle 150 ms, then the guard and the send", async () => {
    const sessions = [live({ sessionId: OTHER, tty: "ttys001", activityMs: 1 }), live({ tty: "ttys003", activityMs: 50, app: "terminal" })];
    const { pipeline, log } = setup({
      sessions,
      fronts: [{ bundleId: "com.apple.finder", tty: null }, { bundleId: TERM, tty: "ttys003" }],
      focus: { terminal: "focused" },
    });
    expect(await pipeline.send({ name: "compact" })).toEqual({ kind: "sent", sessionId: PARENT });
    expect(log).toEqual([
      "frontTab",
      "running",
      "focus:terminal:ttys003",
      `delay:${FOCUS_SETTLE_MS}`,
      "liveNow",
      "frontTab",
      `sendFixed:compact:${TERM}:ttys003`,
    ]);
  });

  it("with a parent and a Tangent_Child live, the send goes to the parent's tty (R7.20)", async () => {
    const parent = live({ children: [{ sessionId: CHILD, log: EMPTY_LOG_STATE }] });
    const { pipeline, sendFixed } = setup({ sessions: [parent] });
    expect(await pipeline.send({ name: "tangent" })).toEqual({ kind: "sent", sessionId: PARENT });
    expect(sendFixed).toHaveBeenCalledWith({ name: "tangent" }, { bundleId: ITERM, tty: "ttys003" });
  });
});

describe("send pipeline failures send nothing and notify", () => {
  it("no live session with a tty", async () => {
    for (const sessions of [[], [live({ tty: null })]]) {
      const { pipeline, sendFixed, messages } = setup({ sessions });
      expect(await pipeline.send(VOICE)).toEqual(refused("no-session", null));
      expect(sendFixed).not.toHaveBeenCalled();
      expect(messages()).toEqual([CLI_MESSAGES.noSession]);
    }
  });

  it("an ambiguous target is not focused", async () => {
    const { pipeline, log, sendFixed, messages } = setup({
      sessions: [live({ ambiguous: true })],
      fronts: [{ bundleId: null, tty: null }],
    });
    expect(await pipeline.send(VOICE)).toEqual(refused("ambiguous"));
    expect(log).toEqual(["frontTab"]);
    expect(sendFixed).not.toHaveBeenCalled();
    expect(messages()).toEqual([CLI_MESSAGES.ambiguousTty]);
  });

  it("tab not found in any running app", async () => {
    const { pipeline, sendFixed, messages } = setup({ fronts: [{ bundleId: null, tty: null }] });
    expect(await pipeline.send(VOICE)).toEqual(refused("tab-not-found"));
    expect(sendFixed).not.toHaveBeenCalled();
    expect(messages()).toEqual([CLI_MESSAGES.tabNotFound]);
  });

  it("each Send_Guard failure", async () => {
    const cases: Array<[Parameters<typeof setup>[0], string, string]> = [
      [{ liveNow: [] }, "lease-gone", CLI_MESSAGES.sessionEnded],
      [{ liveNow: [{ sessionId: PARENT, tty: "ttys003" }, { sessionId: OTHER, tty: "ttys003" }] }, "ambiguous", CLI_MESSAGES.ambiguousTty],
      [{ fronts: [{ bundleId: ITERM, tty: "ttys003" }, { bundleId: "com.apple.finder", tty: null }] }, "not-terminal", CLI_MESSAGES.guardFailed],
      [{ fronts: [{ bundleId: ITERM, tty: "ttys003" }, { bundleId: TERM, tty: "ttys003" }] }, "wrong-app", CLI_MESSAGES.guardFailed],
      [{ fronts: [{ bundleId: ITERM, tty: "ttys003" }, { bundleId: ITERM, tty: "ttys009" }] }, "wrong-tab", CLI_MESSAGES.guardFailed],
    ];
    for (const [o, reason, message] of cases) {
      const { pipeline, sendFixed, messages } = setup(o);
      const outcome = await pipeline.send(VOICE);
      expect(outcome, reason).toEqual(refused(reason));
      expect(sendFixed).not.toHaveBeenCalled();
      expect(messages()).toEqual([message]);
      expect(sendFeedback(outcome)).toEqual({ feedback: "alert" });
    }
  });

  it("the in-script re-check failing reports its reason", async () => {
    const { pipeline, messages } = setup({ send: "wrong-tab" });
    expect(await pipeline.send(VOICE)).toEqual(refused("wrong-tab"));
    expect(messages()).toEqual([CLI_MESSAGES.guardFailed]);
  });

  it("permission errors name the permission and the app (R17.5)", async () => {
    const access = new OsaPortError({ kind: "permission", permission: "accessibility", app: "System Events" });
    const auto = new OsaPortError({ kind: "permission", permission: "automation", app: "Terminal.app" });
    const a = setup({ send: access });
    const outcome = await a.pipeline.send(VOICE);
    expect(outcome).toEqual(refused("permission"));
    expect(sendFeedback(outcome)).toEqual({ feedback: "alert" });
    expect(a.messages()).toEqual([permissionMessage("accessibility", "System Events")]);

    const f = setup({ fronts: [auto] });
    expect(await f.pipeline.send(VOICE)).toEqual(refused("permission", null));
    expect(f.sendFixed).not.toHaveBeenCalled();
    expect(f.messages()).toEqual([permissionMessage("automation", "Terminal.app")]);

    const focus = setup({ fronts: [{ bundleId: null, tty: null }], focus: { iterm2: auto } });
    expect(await focus.pipeline.send(VOICE)).toEqual(refused("permission"));
    expect(focus.messages()).toEqual([permissionMessage("automation", "Terminal.app")]);
  });

  it("another osascript failure alerts without a notification", async () => {
    const { pipeline, messages } = setup({ send: new OsaPortError({ kind: "timeout" }) });
    const outcome = await pipeline.send(VOICE);
    expect(outcome).toEqual(refused("failed"));
    expect(sendFeedback(outcome)).toEqual({ feedback: "alert" });
    expect(messages()).toEqual([]);
  });

  it("a second send while one runs is refused as busy and sends nothing more", async () => {
    const { pipeline, sendFixed } = setup();
    const [a, b] = await Promise.all([pipeline.send(VOICE), pipeline.send(VOICE)]);
    expect(a.kind).toBe("sent");
    expect(b).toEqual(refused("busy", null));
    expect(sendFeedback(b)).toEqual({ feedback: "ignored" });
    expect(sendFixed).toHaveBeenCalledTimes(1);
  });
});

describe("createFreshLive", () => {
  it("keeps snapshot sessions whose lease is in a fresh scan with the same pid and whose pid is alive now", async () => {
    const snapshot: CliSnapshot = {
      live: [live(), live({ sessionId: OTHER, pid: 7, tty: "ttys004" })],
      past: [],
      waiting: false,
    };
    const scan = vi.fn(async () => [
      { sessionId: PARENT, pid: 4242, parentPid: null },
      // A Tangent_Child lease with the parent's pid never enters the result (R7.20).
      { sessionId: CHILD, pid: 4242, parentPid: null },
      { sessionId: OTHER, pid: 8, parentPid: null },
    ]);
    const fresh = createFreshLive({ scan }, () => snapshot, (pid) => pid === 4242);
    expect(await fresh()).toEqual([{ sessionId: PARENT, tty: "ttys003" }]);
    const dead = createFreshLive({ scan }, () => snapshot, () => false);
    expect(await dead()).toEqual([]);
    expect(scan).toHaveBeenCalledTimes(2);
  });
});
