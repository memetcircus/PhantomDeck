import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { VOICE_NORMAL, VOICE_PENDING_RESET_MS, VOICE_REC_RESET_MS, type VoiceEvent, type VoiceState, voiceStep } from "../src/model/voice";

const IDS = ["sess_a", "sess_b", "sess_c"];

/** An event and the clock value it happens at. */
type Timed = { e: VoiceEvent; now: number };

const eventArb: fc.Arbitrary<{ e: VoiceEvent; advance: number }> = fc.record({
  advance: fc.oneof(fc.integer({ min: 0, max: 5000 }), fc.constantFrom(VOICE_REC_RESET_MS - 1, VOICE_REC_RESET_MS, 60_000, VOICE_PENDING_RESET_MS - 1, VOICE_PENDING_RESET_MS)),
  e: fc.oneof(
    fc.record({
      type: fc.constant("press" as const),
      target: fc.option(fc.constantFrom(...IDS), { nil: null }),
      guard: fc.constantFrom("pass" as const, "fail" as const),
      turns: fc.option(fc.integer({ min: 0, max: 5 }), { nil: null }),
    }),
    fc.record({ type: fc.constant("turns" as const), sessionId: fc.constantFrom(...IDS), count: fc.integer({ min: 0, max: 6 }) }),
    fc.record({ type: fc.constant("tick" as const), now: fc.constant(0) }),
    fc.record({ type: fc.constant("ended" as const), sessionId: fc.constantFrom(...IDS) }),
  ),
});

describe("Voice toggle state machine", () => {
  // Feature: phantomdeck-cli, Property 13: Voice toggle state machine
  // **Validates: Requirements 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7**
  it("sends /voice only from normal, one Enter only to the cycle's session, resets on timeout, end and a new turn", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { minLength: 1, maxLength: 30 }), (steps) => {
        let clock = 1_000_000;
        let s: VoiceState = VOICE_NORMAL;
        const timed: Timed[] = steps.map(({ e, advance }) => {
          clock += advance;
          return { e: e.type === "tick" ? { type: "tick", now: clock } : e, now: clock };
        });
        for (const { e, now } of timed) {
          const [next, cmds] = voiceStep(s, e, now);
          // At most one command per event, so at most one Enter per press (R18.7).
          expect(cmds.length).toBeLessThanOrEqual(1);
          const expired =
            (s.kind === "rec" && now - s.since >= VOICE_REC_RESET_MS) ||
            (s.kind === "pending" && now - s.since >= VOICE_PENDING_RESET_MS);
          const effective: VoiceState = expired ? VOICE_NORMAL : s;
          if (e.type === "tick") {
            // Timeout: normal, nothing sent (R18.5).
            expect(cmds).toEqual([]);
            expect(next).toEqual(effective);
          } else if (e.type === "ended") {
            expect(cmds).toEqual([]);
            // The cycle's session ending resets the key (R18.6); another session's end does not.
            expect(next).toEqual(s.kind !== "normal" && s.sessionId === e.sessionId ? VOICE_NORMAL : s);
          } else if (e.type === "turns") {
            // A new turn_start clears pending only; nothing is ever sent.
            expect(cmds).toEqual([]);
            if (s.kind === "pending" && s.sessionId === e.sessionId && s.baseline !== null && e.count > s.baseline) {
              expect(next).toEqual(VOICE_NORMAL);
            } else if (s.kind === "pending" && s.sessionId === e.sessionId) {
              expect(next).toEqual({ ...s, baseline: s.baseline ?? e.count });
            } else {
              expect(next).toEqual(s);
            }
          } else if (e.guard === "fail" || e.target === null) {
            // A failing press sends nothing and keeps the state (R18.2, R18.4).
            expect(cmds).toEqual([]);
            expect(next).toEqual(effective);
          } else if (effective.kind === "normal") {
            // `/voice` only from normal, then REC for that session (R18.1).
            expect(cmds).toEqual([{ name: "voice" }]);
            expect(next).toEqual({ kind: "rec", sessionId: e.target, since: now });
          } else if (e.target === effective.sessionId) {
            // One Enter, never `/voice`: REC goes to pending, pending goes to normal (R18.3).
            expect(cmds).toEqual([{ name: "enter" }]);
            expect(next).toEqual(
              effective.kind === "rec"
                ? { kind: "pending", sessionId: e.target, since: now, baseline: e.turns ?? null }
                : VOICE_NORMAL,
            );
          } else {
            expect(cmds).toEqual([]);
            expect(next).toEqual(effective);
          }
          s = next;
        }
      }),
      { numRuns: 300 },
    );
  });
});
