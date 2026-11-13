import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  createWorkState,
  healthSession,
  reduceWork,
  workActive,
  type WorkEvent,
  type WorkState,
} from "../src/work/work-tracker";

const T = 1000;
const opts = { inactivityTimeoutMs: T };
const run = (events: WorkEvent[], s: WorkState = createWorkState()): WorkState =>
  events.reduce((acc, e) => reduceWork(acc, e, opts), s);

const idArb = fc.constantFrom("a", "b", "c");
const eventArb: fc.Arbitrary<WorkEvent> = fc.oneof(
  fc.record({ type: fc.constant("SUBMIT" as const), id: idArb, now: fc.nat(20000) }),
  fc.record({ type: fc.constant("STOP_HOOK" as const), id: idArb, now: fc.nat(20000) }),
  fc.record({ type: fc.constant("STOP_KEY" as const), now: fc.nat(20000) }),
  fc.record({ type: fc.constant("ACTIVITY" as const), id: idArb, now: fc.nat(20000) }),
  fc.record({ type: fc.constant("TICK" as const), now: fc.nat(20000) }),
);

describe("WorkTracker", () => {
  it("WT-1 workActive is true iff at least one session is working", () => {
    expect(workActive(createWorkState())).toBe(false);
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 40 }), (events) => {
        const s = run(events);
        expect(workActive(s)).toBe(s.sessions.size > 0);
      }),
    );
    const s = run([{ type: "SUBMIT", id: "a", now: 0 }]);
    expect(workActive(s)).toBe(true);
    expect(workActive(run([{ type: "STOP_HOOK", id: "a", now: 1 }], s))).toBe(false);
  });

  it("WT-2 duplicate SUBMIT only refreshes the deadline", () => {
    const once = run([{ type: "SUBMIT", id: "a", now: 0 }]);
    const twice = run([{ type: "SUBMIT", id: "a", now: 500 }], once);
    expect(twice.sessions.size).toBe(1);
    expect(twice.sessions.get("a")?.deadline).toBe(500 + T);
    expect(workActive(twice)).toBe(true);
    fc.assert(
      fc.property(idArb, fc.nat(1000), fc.integer({ min: 1, max: 5 }), (id, now, n) => {
        const events: WorkEvent[] = Array.from({ length: n }, () => ({ type: "SUBMIT", id, now }));
        const s = run(events);
        expect(s.sessions.size).toBe(1);
        expect(s).toEqual(run(events.slice(0, 1)));
      }),
    );
  });

  it("WT-2 STOP_HOOK for an unknown or idle session is a no-op", () => {
    const s = run([{ type: "SUBMIT", id: "a", now: 0 }]);
    expect(reduceWork(s, { type: "STOP_HOOK", id: "zzz", now: 1 }, opts)).toBe(s);
    const idle = run([{ type: "STOP_HOOK", id: "a", now: 1 }], s);
    expect(reduceWork(idle, { type: "STOP_HOOK", id: "a", now: 2 }, opts)).toBe(idle);
  });

  it("WT-3 STOP_KEY clears all and suppresses SUBMIT for 5000 ms", () => {
    const s = run([
      { type: "SUBMIT", id: "a", now: 0 },
      { type: "SUBMIT", id: "b", now: 1 },
      { type: "STOP_KEY", now: 100 },
    ]);
    expect(workActive(s)).toBe(false);
    expect(s.suppressUntil).toBe(5100);
    expect(workActive(run([{ type: "SUBMIT", id: "a", now: 5099 }], s))).toBe(false);
    expect(workActive(run([{ type: "SUBMIT", id: "a", now: 5100 }], s))).toBe(true);
  });

  it("WT-4 timeout via TICK is per session and restarted by SUBMIT and ACTIVITY", () => {
    const s = run([
      { type: "SUBMIT", id: "a", now: 0 },
      { type: "SUBMIT", id: "b", now: 400 },
    ]);
    const t1 = run([{ type: "TICK", now: T }], s);
    expect([...t1.sessions.keys()]).toEqual(["b"]);
    expect(workActive(run([{ type: "TICK", now: 400 + T }], t1))).toBe(false);

    const restarted = run([{ type: "SUBMIT", id: "a", now: 900 }], s);
    expect(restarted.sessions.has("a")).toBe(true);
    expect(run([{ type: "TICK", now: T }], restarted).sessions.has("a")).toBe(true);

    const active = run([{ type: "ACTIVITY", id: "a", now: 900 }], s);
    expect(run([{ type: "TICK", now: T }], active).sessions.has("a")).toBe(true);

    const idle = run([{ type: "ACTIVITY", id: "x", now: 5 }]);
    expect(workActive(idle)).toBe(false);
  });

  it("WT-5 healthSession follows the latest working session and falls back", () => {
    expect(healthSession(createWorkState())).toBeNull();
    let s = run([
      { type: "SUBMIT", id: "a", now: 0 },
      { type: "SUBMIT", id: "b", now: 1 },
    ]);
    expect(healthSession(s)).toBe("b");
    s = run([{ type: "ACTIVITY", id: "a", now: 2 }], s);
    expect(healthSession(s)).toBe("b");
    s = run([{ type: "STOP_HOOK", id: "b", now: 3 }], s);
    expect(healthSession(s)).toBe("a");
    s = run([{ type: "SUBMIT", id: "c", now: 4 }, { type: "ACTIVITY", id: "a", now: 5 }], s);
    expect(healthSession(s)).toBe("c");
    s = run([{ type: "STOP_HOOK", id: "c", now: 6 }], s);
    expect(healthSession(s)).toBe("a");
    expect(healthSession(run([{ type: "STOP_KEY", now: 7 }], s))).toBeNull();
  });

  it("random event sequences never throw, never mutate input, and keep invariants", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 60 }), (events) => {
        let s = createWorkState();
        for (const e of events) {
          const before = new Map(s.sessions);
          const next = reduceWork(s, e, opts);
          expect(s.sessions).toEqual(before);
          const h = healthSession(next);
          if (workActive(next)) expect(next.sessions.has(h as string)).toBe(true);
          else expect(h).toBeNull();
          if (e.type === "TICK") {
            for (const v of next.sessions.values()) expect(v.deadline).toBeGreaterThan(e.now);
          }
          s = next;
        }
      }),
    );
  });
});

describe("WorkTracker: several workspaces (task 25.2, Open Question 17)", () => {
  it("stores cwd as metadata, keys on session_id only, and keeps cwd across ACTIVITY", () => {
    let s = run([
      { type: "SUBMIT", id: "a", now: 0, cwd: "/work/alpha" },
      { type: "SUBMIT", id: "b", now: 1, cwd: "/work/beta" },
    ]);
    expect(s.sessions.get("a")).toEqual({ deadline: T, cwd: "/work/alpha" });
    expect(s.sessions.get("b")).toEqual({ deadline: 1 + T, cwd: "/work/beta" });

    // Global and workspace copy of the same event: one entry, not two.
    s = run([{ type: "SUBMIT", id: "a", now: 2, cwd: "/work/alpha" }], s);
    expect(s.sessions.size).toBe(2);
    // ACTIVITY and a SUBMIT without cwd keep the stored cwd.
    s = run([{ type: "ACTIVITY", id: "a", now: 3 }, { type: "SUBMIT", id: "b", now: 4 }], s);
    expect(s.sessions.get("a")).toEqual({ deadline: 3 + T, cwd: "/work/alpha" });
    expect(s.sessions.get("b")).toEqual({ deadline: 4 + T, cwd: "/work/beta" });
    // A session without any cwd has no cwd field.
    expect(run([{ type: "SUBMIT", id: "c", now: 0 }]).sessions.get("c")).toEqual({ deadline: T });
  });

  it("cwd never changes working state, the mood source or the deadlines", () => {
    const cwdArb = fc.option(fc.constantFrom("/work/alpha", "/work/beta"), { nil: undefined });
    fc.assert(
      fc.property(fc.array(fc.tuple(eventArb, cwdArb), { maxLength: 40 }), (pairs) => {
        const plain = run(pairs.map(([e]) => e));
        const withCwd = run(
          pairs.map(([e, cwd]) => (e.type === "SUBMIT" && cwd !== undefined ? { ...e, cwd } : e)),
        );
        expect(workActive(withCwd)).toBe(workActive(plain));
        expect(healthSession(withCwd)).toBe(healthSession(plain));
        expect([...withCwd.sessions].map(([id, e]) => [id, e.deadline])).toEqual(
          [...plain.sessions].map(([id, e]) => [id, e.deadline]),
        );
      }),
    );
  });
});
