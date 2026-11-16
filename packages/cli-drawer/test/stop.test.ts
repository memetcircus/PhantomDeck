import { describe, expect, it } from "vitest";
import { EMPTY_LOG_STATE, type LogState } from "../src/model/log-records";
import { HOLD_MS, STOP_COOLDOWN_MS, stopDecision } from "../src/model/stop";

const open: LogState = { openApprovals: new Set(), lastTurn: "turn_start" };
const closed: LogState = { openApprovals: new Set(), lastTurn: "turn_end" };
const base = { cardState: "working" as const, guard: "pass" as const, fresh: [open], lastInterruptAt: undefined, now: 10_000 };

describe("stopDecision (R32)", () => {
  it("has the owner values", () => {
    expect(HOLD_MS).toBe(1000);
    expect(STOP_COOLDOWN_MS).toBe(3000);
  });
  it("sends for a working or waiting card out of cooldown with a pass and an Open_Turn", () => {
    expect(stopDecision(base)).toBe("send");
    expect(stopDecision({ ...base, cardState: "waiting" })).toBe("send");
    expect(stopDecision({ ...base, lastInterruptAt: 7000 })).toBe("send");
  });
  it("an Open_Turn only in a Tangent_Child is enough", () => {
    expect(stopDecision({ ...base, fresh: [closed, EMPTY_LOG_STATE, open] })).toBe("send");
  });
  it("refuses not-active for idle, past and empty slots", () => {
    for (const cardState of ["idle", "past", null] as const) expect(stopDecision({ ...base, cardState })).toBe("not-active");
  });
  it("refuses cooldown within 3000 ms of the last Ctrl+C to the tty", () => {
    expect(stopDecision({ ...base, lastInterruptAt: 7001 })).toBe("cooldown");
    expect(stopDecision({ ...base, lastInterruptAt: 10_000 })).toBe("cooldown");
  });
  it("refuses focus-failed and every GuardFailure", () => {
    for (const guard of ["focus-failed", "not-terminal", "wrong-app", "wrong-tab", "lease-gone", "ambiguous", "no-tty"] as const) {
      expect(stopDecision({ ...base, guard })).toBe(guard);
    }
  });
  it("refuses no-open-turn when no member has an Open_Turn", () => {
    expect(stopDecision({ ...base, fresh: [closed, EMPTY_LOG_STATE] })).toBe("no-open-turn");
    expect(stopDecision({ ...base, fresh: [] })).toBe("no-open-turn");
  });
  it("names the first failing step", () => {
    expect(stopDecision({ cardState: "idle", guard: "wrong-tab", fresh: [], lastInterruptAt: 9999, now: 10_000 })).toBe("not-active");
    expect(stopDecision({ ...base, guard: "wrong-tab", fresh: [], lastInterruptAt: 9999 })).toBe("cooldown");
    expect(stopDecision({ ...base, guard: "wrong-tab", fresh: [] })).toBe("wrong-tab");
  });
});
