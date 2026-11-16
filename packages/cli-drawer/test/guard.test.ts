import { describe, expect, it } from "vitest";
import { TERMINAL_BUNDLE_IDS } from "../src/mac/scripts";
import { chooseSendTarget, forcedSendTarget, guardDecision, type LiveView } from "../src/model/guard";

const ITERM = TERMINAL_BUNDLE_IDS.iterm2;
const TERM = TERMINAL_BUNDLE_IDS.terminal;
const A = "sess_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "sess_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "sess_cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function view(sessionId: string, o: Partial<LiveView> = {}): LiveView {
  return { sessionId, tty: "ttys001", ambiguous: false, activityMs: 0, app: "iterm2", ...o };
}

describe("chooseSendTarget (R16.1 to R16.3)", () => {
  const live = [
    view(A, { tty: "ttys001", activityMs: 10 }),
    view(B, { tty: "ttys002", activityMs: 30, app: "terminal" }),
    view(C, { tty: null, activityMs: 99 }),
  ];

  it("picks the front session when the front tab is its tty", () => {
    expect(chooseSendTarget({ bundleId: ITERM, tty: "ttys001" }, live)).toEqual({ kind: "front", target: live[0] });
  });

  it("picks the newest live session with a tty when the front tab is elsewhere", () => {
    expect(chooseSendTarget({ bundleId: "com.apple.finder", tty: null }, live)).toEqual({ kind: "focus", target: live[1] });
    expect(chooseSendTarget({ bundleId: ITERM, tty: "ttys009" }, live)).toEqual({ kind: "focus", target: live[1] });
    // A non-terminal front app never makes a front choice, even with a matching tty.
    expect(chooseSendTarget({ bundleId: "com.apple.finder", tty: "ttys001" }, live)).toEqual({ kind: "focus", target: live[1] });
  });

  it("an ambiguous front tty is not a front choice", () => {
    const amb = [view(A, { tty: "ttys001", ambiguous: true, activityMs: 50 }), view(B, { tty: "ttys002", activityMs: 1 })];
    expect(chooseSendTarget({ bundleId: ITERM, tty: "ttys001" }, amb)).toEqual({ kind: "focus", target: amb[0] });
  });

  it("ties on Activity_Time go to the smaller Session_Id", () => {
    const tie = [view(B, { activityMs: 5 }), view(A, { activityMs: 5, tty: "ttys002" })];
    expect(chooseSendTarget({ bundleId: null, tty: null }, tie)).toEqual({ kind: "focus", target: tie[1] });
  });

  it("none with no live session, or none with a tty", () => {
    expect(chooseSendTarget({ bundleId: ITERM, tty: "ttys001" }, [])).toEqual({ kind: "none" });
    expect(chooseSendTarget({ bundleId: ITERM, tty: "ttys001" }, [view(C, { tty: null })])).toEqual({ kind: "none" });
  });
});

describe("guardDecision (R16.4 to R16.7)", () => {
  const target = { sessionId: A, tty: "ttys001", app: "iterm2" as const };
  const liveNow = [
    { sessionId: A, tty: "ttys001" },
    { sessionId: B, tty: "ttys002" },
  ];
  const base = { frontBundleId: ITERM, frontTty: "ttys001", target, liveNow };

  it("passes for the front tab of a live, unique session", () => {
    expect(guardDecision(base)).toBe("pass");
  });

  it("names each failure", () => {
    expect(guardDecision({ ...base, target: { ...target, tty: null } })).toBe("no-tty");
    expect(guardDecision({ ...base, liveNow: [liveNow[1]!] })).toBe("lease-gone");
    expect(guardDecision({ ...base, liveNow: [...liveNow, { sessionId: C, tty: "ttys001" }] })).toBe("ambiguous");
    expect(guardDecision({ ...base, frontBundleId: "com.apple.finder" })).toBe("not-terminal");
    expect(guardDecision({ ...base, frontBundleId: null })).toBe("not-terminal");
    expect(guardDecision({ ...base, frontBundleId: TERM })).toBe("wrong-app");
    expect(guardDecision({ ...base, target: { ...target, app: null } })).toBe("wrong-app");
    expect(guardDecision({ ...base, frontTty: "ttys002" })).toBe("wrong-tab");
    expect(guardDecision({ ...base, frontTty: null })).toBe("wrong-tab");
  });
});

describe("forcedSendTarget (Voice stop step)", () => {
  const live = [view(A, { tty: "ttys001" }), view(B, { tty: "ttys002", activityMs: 30 })];
  it("is the forced session: front when its tab is in front, else focus", () => {
    expect(forcedSendTarget({ bundleId: ITERM, tty: "ttys001" }, live, A)).toEqual({ kind: "front", target: live[0] });
    expect(forcedSendTarget({ bundleId: ITERM, tty: "ttys002" }, live, A)).toEqual({ kind: "focus", target: live[0] });
    expect(forcedSendTarget({ bundleId: "com.apple.finder", tty: "ttys001" }, live, A)).toEqual({ kind: "focus", target: live[0] });
  });
  it("is none when the session is no longer live", () => {
    expect(forcedSendTarget({ bundleId: ITERM, tty: "ttys001" }, live, C)).toEqual({ kind: "none" });
  });
});
