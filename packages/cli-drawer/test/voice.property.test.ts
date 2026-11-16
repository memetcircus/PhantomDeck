import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { VOICE_NORMAL, VOICE_REC_RESET_MS, type VoiceEvent, type VoiceState, voiceStep } from "../src/model/voice";

const IDS = ["sess_a", "sess_b", "sess_c"];

/** An event and the clock value it happens at. */
type Timed = { e: VoiceEvent; now: number };

const eventArb: fc.Arbitrary<{ e: VoiceEvent; advance: number }> = fc.record({
  advance: fc.oneof(fc.integer({ min: 0, max: 5000 }), fc.constantFrom(VOICE_REC_RESET_MS - 1, VOICE_REC_RESET_MS, 60_000)),
  e: fc.oneof(
    fc.record({
      type: fc.constant("press" as const),
      target: fc.option(fc.constantFrom(...IDS), { nil: null }),
      guard: fc.constantFrom("pass" as const, "fail" as const),
    }),
    fc.record({ type: fc.constant("tick" as const), now: fc.constant(0) }),
    fc.record({ type: fc.constant("ended" as const), sessionId: fc.constantFrom(...IDS) }),
  ),
});

describe("Voice toggle state machine", () => {
  // Feature: phantomdeck-cli, Property 13: Voice toggle state machine
  // **Validates: Requirements 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7**
  it("sends /voice only from normal, one Enter only to the recording session, resets on timeout and end", () => {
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
          const expired = s.kind === "rec" && now - s.since >= VOICE_REC_RESET_MS;
          const effective: VoiceState = expired ? VOICE_NORMAL : s;
          if (e.type === "tick") {
            // Timeout: normal, nothing sent (R18.5).
            expect(cmds).toEqual([]);
            expect(next).toEqual(effective);
          } else if (e.type === "ended") {
            expect(cmds).toEqual([]);
            // The recording session ending resets the key (R18.6); another session's end does not.
            expect(next).toEqual(s.kind === "rec" && s.sessionId === e.sessionId ? VOICE_NORMAL : s);
          } else if (e.guard === "fail" || e.target === null) {
            // A failing press sends nothing and keeps the state (R18.2, R18.4).
            expect(cmds).toEqual([]);
            expect(next).toEqual(effective);
          } else if (effective.kind === "normal") {
            // `/voice` on a passing press in normal, then REC for that session (R18.1).
            expect(cmds).toEqual([{ name: "voice" }]);
            expect(next).toEqual({ kind: "rec", sessionId: e.target, since: now });
          } else if (e.target === effective.sessionId) {
            // One Enter on a passing press for the recording session, then normal (R18.3).
            expect(cmds).toEqual([{ name: "enter" }]);
            expect(next).toEqual(VOICE_NORMAL);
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
