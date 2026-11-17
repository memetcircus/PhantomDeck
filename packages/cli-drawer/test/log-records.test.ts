import { describe, expect, it } from "vitest";
import { EMPTY_LOG_STATE, applyLines, applyRecord, parseLine } from "../src/model/log-records";
const rec = (payload: Record<string, unknown>): string =>
  JSON.stringify({ id: "r1", timestamp: "2026-11-15T17:16:41Z", payload });
describe("parseLine (R6.2, R6.5)", () => {
  it("reads a tool_approval pending record and keeps only its toolCallId", () => {
    const line = rec({
      type: "pending_interaction",
      interactionType: "tool_approval",
      toolCallId: "tc-1",
      question: "Run sw_vers?",
      options: [{ kind: "allow_once", optionId: "accept" }],
    });
    expect(parseLine(line)).toEqual({ kind: "pending", toolCallId: "tc-1" });
  });
  it("ignores user_input interactions", () => {
    expect(
      parseLine(rec({ type: "pending_interaction", interactionType: "user_input", toolCallId: "tc-2" })),
    ).toBeNull();
  });
  it("reads interaction_resolved", () => {
    expect(parseLine(rec({ type: "interaction_resolved", toolCallId: "tc-1", outcome: "selected" }))).toEqual({
      kind: "resolved",
      toolCallId: "tc-1",
    });
  });
  it("reads turn_start and turn_end, including a cancelled turn_end", () => {
    const at = Date.parse("2026-11-15T17:16:41Z");
    expect(parseLine(rec({ type: "turn_start", turnId: "t" }))).toEqual({ kind: "turn", type: "turn_start", at });
    expect(parseLine(rec({ type: "turn_end", stopReason: "cancelled" }))).toEqual({ kind: "turn", type: "turn_end", at });
  });
  it("keeps the newest valid turn_start timestamp as lastTurnStartAt (R22.5)", () => {
    const line = (type: string, timestamp: unknown) => JSON.stringify({ id: "r", timestamp, payload: { type } });
    const s = applyLines([
      line("turn_start", "2026-11-17T10:00:00.000Z"),
      line("turn_end", "2026-11-17T10:00:05.000Z"),
      line("turn_start", "2026-11-17T10:01:00.250Z"),
    ]);
    expect(s.lastTurnStartAt).toBe(Date.parse("2026-11-17T10:01:00.250Z"));
    // A turn_start without a valid timestamp keeps the previous time; a turn_end never sets it.
    expect(applyLines([line("turn_start", "not a date"), line("turn_end", "2026-11-17T11:00:00Z")], s).lastTurnStartAt).toBe(
      s.lastTurnStartAt,
    );
    expect(applyLines([line("turn_start", null)]).lastTurnStartAt).toBeUndefined();
  });
  it("falls back to the top-level type when payload has none", () => {
    expect(parseLine(JSON.stringify({ type: "turn_start" }))).toEqual({ kind: "turn", type: "turn_start" });
    expect(
      parseLine(JSON.stringify({ type: "pending_interaction", interactionType: "tool_approval", toolCallId: "x" })),
    ).toEqual({ kind: "pending", toolCallId: "x" });
  });
  it("ignores other record types, blank, malformed and non-object lines", () => {
    for (const line of [
      rec({ type: "user", content: "secret prompt" }),
      rec({ type: "assistant", content: "text" }),
      rec({ type: "tombstone" }),
      rec({ type: "session_metadata", key: "contextUsage" }),
      rec({ type: "pending_interaction", interactionType: "tool_approval" }),
      rec({ type: "interaction_resolved", toolCallId: 7 }),
      "",
      "   ",
      "{not json",
      "[1,2]",
      "42",
      "null",
    ]) {
      expect(parseLine(line)).toBeNull();
    }
  });
  it("keeps no prompt or message text in the record", () => {
    const r = parseLine(
      rec({ type: "pending_interaction", interactionType: "tool_approval", toolCallId: "a", question: "SECRET" }),
    );
    expect(JSON.stringify(r)).not.toContain("SECRET");
  });
});
describe("applyRecord (R6.3, R6.4)", () => {
  it("adds on pending, deletes on resolved, sets lastTurn on turns", () => {
    let s = applyRecord(EMPTY_LOG_STATE, { kind: "turn", type: "turn_start" });
    s = applyRecord(s, { kind: "pending", toolCallId: "a" });
    s = applyRecord(s, { kind: "pending", toolCallId: "b" });
    expect([...s.openApprovals].sort()).toEqual(["a", "b"]);
    expect(s.lastTurn).toBe("turn_start");
    s = applyRecord(s, { kind: "resolved", toolCallId: "a" });
    expect([...s.openApprovals]).toEqual(["b"]);
    s = applyRecord(s, { kind: "turn", type: "turn_end" });
    expect(s.lastTurn).toBe("turn_end");
  });
  it("never mutates its input", () => {
    const before = applyRecord(EMPTY_LOG_STATE, { kind: "pending", toolCallId: "a" });
    applyRecord(before, { kind: "resolved", toolCallId: "a" });
    expect([...before.openApprovals]).toEqual(["a"]);
    expect(EMPTY_LOG_STATE.openApprovals.size).toBe(0);
  });
  it("counts by toolCallId, not by the last record type", () => {
    const s = applyLines([
      rec({ type: "turn_start" }),
      rec({ type: "pending_interaction", interactionType: "tool_approval", toolCallId: "a" }),
      rec({ type: "session_metadata", key: "contextUsage" }),
    ]);
    expect(s.openApprovals.size).toBe(1);
    expect(s.lastTurn).toBe("turn_start");
  });
});
