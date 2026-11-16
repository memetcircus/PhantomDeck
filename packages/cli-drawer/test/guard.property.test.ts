import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { TERMINAL_BUNDLE_IDS, type TerminalApp } from "../src/mac/scripts";
import { chooseSendTarget, guardDecision, GUARD_FAILURES, type LiveView } from "../src/model/guard";

const TTYS = ["ttys001", "ttys002", "ttys003", "ttys004"];
const BUNDLES = [TERMINAL_BUNDLE_IDS.iterm2, TERMINAL_BUNDLE_IDS.terminal, "com.apple.finder", null];
const ID = (n: number) => `sess_0000000${n}-0000-4000-8000-000000000000`;
const TERMINALS: ReadonlyMap<string, TerminalApp> = new Map([
  [TERMINAL_BUNDLE_IDS.iterm2, "iterm2"],
  [TERMINAL_BUNDLE_IDS.terminal, "terminal"],
]);

const ttyArb = fc.option(fc.constantFrom(...TTYS), { nil: null });
const appArb = fc.option(fc.constantFrom<TerminalApp>("iterm2", "terminal"), { nil: null });

/** Distinct Session_Ids, random (often shared or missing) ttys, apps, flags and a few equal times. */
const liveArb = fc
  .uniqueArray(fc.integer({ min: 0, max: 9 }), { maxLength: 6 })
  .chain((ids) =>
    fc.tuple(
      ...ids.map((n) =>
        fc.record({
          sessionId: fc.constant(ID(n)),
          tty: ttyArb,
          ambiguous: fc.boolean(),
          activityMs: fc.integer({ min: 0, max: 5 }),
          app: appArb,
        }),
      ),
    ),
  )
  .map((xs) => xs as LiveView[]);

const frontArb = fc.record({ bundleId: fc.constantFrom(...BUNDLES), tty: ttyArb });

describe("Send target and Send_Guard", () => {
  // Feature: phantomdeck-cli, Property 9: Send target and Send_Guard decision
  // **Validates: Requirements 16.1, 16.2, 16.3, 16.5, 16.6, 16.7**
  it("chooses the front, else the newest session with a tty, else none; the guard passes iff every rule holds", () => {
    fc.assert(
      fc.property(
        frontArb,
        liveArb,
        fc.array(fc.record({ sessionId: fc.integer({ min: 0, max: 9 }).map(ID), tty: ttyArb }), { maxLength: 6 }),
        fc.boolean(),
        frontArb,
        appArb,
        (front, live, extra, keepTarget, fresh, freshApp) => {
          const choice = chooseSendTarget(front, live);

          // Reference model of the choice.
          const onFront =
            TERMINALS.has(front.bundleId ?? "") && front.tty !== null ? live.filter((s) => s.tty === front.tty) : [];
          const withTty = [...live.filter((s) => s.tty !== null)].sort(
            (a, b) => b.activityMs - a.activityMs || (a.sessionId < b.sessionId ? -1 : 1),
          );
          if (onFront.length === 1 && !onFront[0]!.ambiguous) {
            expect(choice).toEqual({ kind: "front", target: onFront[0] });
          } else if (withTty.length > 0) {
            expect(choice).toEqual({ kind: "focus", target: withTty[0] });
          } else {
            expect(choice).toEqual({ kind: "none" });
            return;
          }
          if (choice.kind === "none") return;

          // A fresh live set: maybe without the target, plus random others (shared ttys included).
          const t = choice.target;
          const others = extra.filter((e) => e.sessionId !== t.sessionId);
          const liveNow = keepTarget ? [{ sessionId: t.sessionId, tty: t.tty }, ...others] : others;
          const target = { sessionId: t.sessionId, tty: t.tty, app: freshApp };
          const decision = guardDecision({ frontBundleId: fresh.bundleId, frontTty: fresh.tty, target, liveNow });

          const shouldPass =
            target.tty !== null &&
            liveNow.some((s) => s.sessionId === target.sessionId) &&
            !liveNow.some((s) => s.sessionId !== target.sessionId && s.tty === target.tty) &&
            fresh.bundleId !== null &&
            TERMINALS.get(fresh.bundleId) === target.app &&
            fresh.tty === target.tty;
          if (shouldPass) expect(decision).toBe("pass");
          else expect(GUARD_FAILURES).toContain(decision);
        },
      ),
      { numRuns: 300 },
    );
  });
});
