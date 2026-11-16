import { describe, expect, it } from "vitest";
import { cardState, groupCardState, isWaitingGroup } from "../src/model/card-state";
import { EMPTY_LOG_STATE, type LogState } from "../src/model/log-records";
const st = (lastTurn: LogState["lastTurn"], ...open: string[]): LogState => ({
  openApprovals: new Set(open),
  lastTurn,
});
describe("cardState (R7.1 to R7.5, R7.7)", () => {
  it("gives the four card states", () => {
    expect(cardState({ live: true, lastTurn: "turn_start", openApprovals: 1 })).toBe("waiting");
    expect(cardState({ live: true, lastTurn: "turn_start", openApprovals: 0 })).toBe("working");
    expect(cardState({ live: true, lastTurn: "turn_end", openApprovals: 2 })).toBe("idle");
    expect(cardState({ live: false, lastTurn: "turn_start", openApprovals: 1 })).toBe("past");
  });
  it("a live session with no turn records is idle", () => {
    expect(cardState({ live: true, lastTurn: null, openApprovals: 0 })).toBe("idle");
    expect(groupCardState([EMPTY_LOG_STATE])).toBe("idle");
  });
});
describe("groupCardState (R7.13 to R7.15, R23.10)", () => {
  it("a child approval with a child Open_Turn makes the group waiting", () => {
    const members = [st("turn_end"), st("turn_start", "c1")];
    expect(groupCardState(members)).toBe("waiting");
    expect(isWaitingGroup(members)).toBe(true);
  });
  it("a child Open_Turn alone makes the group working", () => {
    expect(groupCardState([st("turn_end"), st("turn_start")])).toBe("working");
  });
  it("a parent approval with only a child Open_Turn is not waiting", () => {
    const members = [st("turn_end", "p1"), st("turn_start")];
    expect(groupCardState(members)).toBe("working");
    expect(isWaitingGroup(members)).toBe(false);
  });
  it("with no children it equals cardState of the parent", () => {
    for (const p of [st(null), st("turn_start"), st("turn_start", "a"), st("turn_end", "a")]) {
      expect(groupCardState([p])).toBe(
        cardState({ live: true, lastTurn: p.lastTurn, openApprovals: p.openApprovals.size }),
      );
    }
  });
});
