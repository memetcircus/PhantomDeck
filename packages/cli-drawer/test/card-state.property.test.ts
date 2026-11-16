import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type CardStateInput, cardState, groupCardState, isWaitingGroup } from "../src/model/card-state";
import { EMPTY_LOG_STATE, type LogRecord, type LogState, applyRecord } from "../src/model/log-records";
// --- Reference models ---------------------------------------------------------
// Written from R7.1 to R7.5 and R7.13 to R7.15. No code shared with card-state.ts.
function refCard(live: boolean, lastTurn: string | null, open: number): string {
  if (!live) return "past";
  const openTurn = lastTurn === "turn_start";
  if (openTurn && open > 0) return "waiting";
  if (openTurn) return "working";
  return "idle";
}
/** Open_Turn and Open_Approval count of one member's own record sequence. */
function refMember(records: readonly LogRecord[]): { openTurn: boolean; open: number } {
  let lastTurn: string | null = null;
  const open: string[] = [];
  records.forEach((r, i) => {
    if (r.kind === "turn") lastTurn = r.type;
    if (r.kind !== "pending") return;
    const later = records.slice(i + 1).some((x) => x.kind === "resolved" && x.toolCallId === r.toolCallId);
    if (!later && !open.includes(r.toolCallId)) open.push(r.toolCallId);
  });
  return { openTurn: lastTurn === "turn_start", open: open.length };
}
// --- Generators --------------------------------------------------------------
const lastTurn = fc.constantFrom<CardStateInput["lastTurn"]>("turn_start", "turn_end", null);
const status = fc.oneof(fc.constantFrom("idle", "in_progress", "done", undefined), fc.string());
const toolId = fc.constantFrom("a", "b", "c");
const record: fc.Arbitrary<LogRecord> = fc.oneof(
  toolId.map((toolCallId) => ({ kind: "pending" as const, toolCallId })),
  toolId.map((toolCallId) => ({ kind: "resolved" as const, toolCallId })),
  fc.constantFrom("turn_start" as const, "turn_end" as const).map((type) => ({ kind: "turn" as const, type })),
);
const member = fc.array(record, { maxLength: 12 });
const stateOf = (records: readonly LogRecord[]): LogState => records.reduce(applyRecord, EMPTY_LOG_STATE);
describe("card state properties", () => {
  // Feature: phantomdeck-cli, Property 6: Card state rule
  it("Property 6: Card state rule", () => {
    // **Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 7.12**
    fc.assert(
      fc.property(fc.boolean(), lastTurn, fc.nat({ max: 5 }), status, (live, turn, open, st) => {
        const input: CardStateInput = { live, lastTurn: turn, openApprovals: open };
        const withStatus = { ...input, status: st } as CardStateInput;
        const got = cardState(input);
        expect(got).toBe(refCard(live, turn, open));
        expect(cardState(withStatus)).toBe(got);
      }),
      { numRuns: 200 },
    );
  });
  // Feature: phantomdeck-cli, Property 26: Session_Group card state
  it("Property 26: Session_Group card state", () => {
    // **Validates: Requirements 7.13, 7.14, 7.15, 7.18, 23.10**
    fc.assert(
      fc.property(member, fc.array(member, { maxLength: 4 }), (parent, children) => {
        const all = [parent, ...children];
        const ref = all.map(refMember);
        const expected = ref.some((m) => m.openTurn && m.open > 0)
          ? "waiting"
          : ref.some((m) => m.openTurn)
            ? "working"
            : "idle";
        const states = all.map(stateOf);
        const got = groupCardState(states);
        expect(got).toBe(expected);
        expect(isWaitingGroup(states)).toBe(expected === "waiting");
        const p = states[0] as LogState;
        expect(groupCardState([p])).toBe(
          cardState({ live: true, lastTurn: p.lastTurn, openApprovals: p.openApprovals.size }),
        );
      }),
      { numRuns: 200 },
    );
  });
});
