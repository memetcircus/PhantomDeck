/**
 * Properties 14 and 28 (design "Tangent toggle"). Pure, no ports.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { LogState } from "../src/model/log-records";
import {
  applyTurnStarts,
  EMPTY_TANGENT_FLAGS,
  type TangentEvent,
  type TangentFlags,
  tangentKeyView,
  tangentStep,
} from "../src/model/tangent";

const IDS = ["sess_a", "sess_b", "sess_c"];

/** Reference model of the flag rule, written over plain records. */
type RefFlags = Record<string, { on: boolean; changedAt: number }>;

function refStep(ref: RefFlags, e: TangentEvent): { ref: RefFlags; sent: string[] } {
  const next: RefFlags = { ...ref };
  if (e.type === "seen") {
    if (!(e.sessionId in next)) next[e.sessionId] = { on: false, changedAt: e.now };
    return { ref: next, sent: [] };
  }
  if (e.type === "press") {
    if (e.guard === "fail") return { ref, sent: [] };
    const was = next[e.target]?.on ?? false;
    next[e.target] = { on: !was, changedAt: e.now };
    return { ref: next, sent: ["/tangent"] };
  }
  if (e.type === "turnStart") {
    const f = next[e.sessionId];
    if (f !== undefined && e.at > f.changedAt) next[e.sessionId] = { on: e.source === "child", changedAt: e.at };
    return { ref: next, sent: [] };
  }
  delete next[e.sessionId];
  return { ref: next, sent: [] };
}

const asRecord = (flags: TangentFlags): RefFlags =>
  Object.fromEntries([...flags].map(([id, f]) => [id, { on: f.on, changedAt: f.changedAt }]));

/** Event specs; turnStart times are resolved against the reference's last flag change. */
type Spec =
  | { kind: "seen"; id: string; dt: number }
  | { kind: "press"; id: string; pass: boolean; dt: number }
  | { kind: "turnStart"; id: string; source: "parent" | "child"; rel: "before" | "at" | "after"; d: number }
  | { kind: "ended"; id: string }
  | { kind: "batch"; items: { id: string; source: "parent" | "child"; rel: "before" | "at" | "after"; d: number }[]; seed: number };

const idArb = fc.constantFrom(...IDS);
const relArb = fc.constantFrom("before" as const, "at" as const, "after" as const);
const sourceArb = fc.constantFrom("parent" as const, "child" as const);
const turnArb = fc.record({ id: idArb, source: sourceArb, rel: relArb, d: fc.integer({ min: 1, max: 5000 }) });
const specArb: fc.Arbitrary<Spec> = fc.oneof(
  fc.record({ kind: fc.constant("seen" as const), id: idArb, dt: fc.integer({ min: 0, max: 3000 }) }),
  fc.record({ kind: fc.constant("press" as const), id: idArb, pass: fc.boolean(), dt: fc.integer({ min: 0, max: 3000 }) }),
  turnArb.map((t) => ({ kind: "turnStart" as const, ...t })),
  fc.record({ kind: fc.constant("ended" as const), id: idArb }),
  fc.record({ kind: fc.constant("batch" as const), items: fc.array(turnArb, { maxLength: 6 }), seed: fc.integer() }),
);

function resolveAt(ref: RefFlags, clock: number, id: string, rel: "before" | "at" | "after", d: number): number {
  const base = ref[id]?.changedAt ?? clock;
  return rel === "before" ? base - d : rel === "at" ? base : base + d;
}

/** A deterministic shuffle. */
function shuffle<T>(xs: readonly T[], seed: number): T[] {
  const out = [...xs];
  let s = seed >>> 0 || 1;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

describe("Tangent flag state machine", () => {
  // Feature: phantomdeck-cli, Property 14: Tangent flag state machine
  // **Validates: Requirements 22.1, 22.2, 22.3, 22.4, 22.5**
  it("tangentStep equals the reference model; a poll batch gives the same flags in any order and when repeated", () => {
    let corrections = 0;
    fc.assert(
      fc.property(fc.array(specArb, { minLength: 1, maxLength: 30 }), (specs) => {
        let flags: TangentFlags = EMPTY_TANGENT_FLAGS;
        let ref: RefFlags = {};
        let clock = 1_000_000;
        const apply = (e: TangentEvent) => {
          const before = flags;
          const [next, sent] = tangentStep(flags, e);
          const r = refStep(ref, e);
          expect(sent.map((c) => (c.name === "tangent" ? "/tangent" : c.name))).toEqual(r.sent);
          // A failing press and an ignored turnStart leave the very same map.
          if (JSON.stringify(r.ref) === JSON.stringify(ref)) expect(next).toBe(before);
          flags = next;
          ref = r.ref;
          expect(asRecord(flags)).toEqual(ref);
        };
        for (const s of specs) {
          if (s.kind === "seen") {
            clock += s.dt;
            apply({ type: "seen", sessionId: s.id, now: clock });
          } else if (s.kind === "press") {
            clock += s.dt;
            apply({ type: "press", target: s.id, guard: s.pass ? "pass" : "fail", now: clock });
          } else if (s.kind === "turnStart") {
            const at = resolveAt(ref, clock, s.id, s.rel, s.d);
            const was = ref[s.id];
            apply({ type: "turnStart", sessionId: s.id, source: s.source, at });
            if (was !== undefined && at > was.changedAt) corrections++;
          } else if (s.kind === "ended") {
            apply({ type: "ended", sessionId: s.id });
            expect(flags.has(s.id)).toBe(false);
          } else {
            const batch = s.items.map((t) => ({
              type: "turnStart" as const,
              sessionId: t.id,
              source: t.source,
              at: resolveAt(ref, clock, t.id, t.rel, t.d),
            }));
            const once = applyTurnStarts(flags, batch);
            // Ascending order (parent before child on a tie) through the reference model.
            const ascending = [...batch].sort((a, b) => a.at - b.at || (a.source === b.source ? 0 : a.source === "parent" ? -1 : 1));
            let r = ref;
            for (const e of ascending) r = refStep(r, e).ref;
            expect(asRecord(once)).toEqual(r);
            // Any delivery order, and a repeated delivery, give the same flags.
            expect(asRecord(applyTurnStarts(flags, shuffle(batch, s.seed)))).toEqual(r);
            expect(asRecord(applyTurnStarts(once, shuffle(batch, s.seed + 1)))).toEqual(r);
            expect(asRecord(applyTurnStarts(flags, [...batch, ...shuffle(batch, s.seed + 2)]))).toEqual(r);
            flags = once;
            ref = r;
          }
        }
      }),
      {
        numRuns: 300,
        // seen, a passing press, then a later turnStart: a disk correction, so the check never depends on luck.
        examples: [
          [
            [
              { kind: "seen", id: "sess_a", dt: 0 },
              { kind: "press", id: "sess_a", pass: true, dt: 100 },
              { kind: "turnStart", id: "sess_a", source: "parent", rel: "after", d: 10 },
            ] as Spec[],
          ],
        ],
      },
    );
    // The examples and generators reach the disk correction, so the turnStart rule is exercised.
    expect(corrections).toBeGreaterThan(0);
  });
});

const logArb: fc.Arbitrary<LogState> = fc.record({
  openApprovals: fc.uniqueArray(fc.constantFrom("tc1", "tc2", "tc3"), { maxLength: 3 }).map((xs) => new Set(xs)),
  lastTurn: fc.constantFrom("turn_start" as const, "turn_end" as const, null),
});

describe("Tangent key display", () => {
  // Feature: phantomdeck-cli, Property 28: Tangent key display
  // **Validates: Requirements 22.2, 22.7, 22.8, 22.9, 22.10**
  it("on is the flag; blink, strip or none from the child files only, independent of the flag", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.array(logArb, { maxLength: 5 }), (flag, children) => {
        const v = tangentKeyView({ flag, children });
        const open = children.filter((c) => c.lastTurn === "turn_start");
        const blink = open.some((c) => c.openApprovals.size > 0);
        expect(v.on).toBe(flag);
        expect(v.activity === "blink").toBe(blink);
        expect(v.activity === "strip").toBe(!blink && open.length > 0);
        expect(v.activity === "none").toBe(open.length === 0);
        // The activity does not depend on the flag.
        expect(tangentKeyView({ flag: !flag, children }).activity).toBe(v.activity);
      }),
      { numRuns: 200 },
    );
  });
});
