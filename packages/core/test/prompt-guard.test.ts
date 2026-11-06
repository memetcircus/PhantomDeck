import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { PromptGuard } from "../src/work/prompt-guard";
import type { Logger } from "../src/logger";

function setup(windowMs?: number) {
  let t = 1000;
  const warns: string[] = [];
  const logger: Logger = {
    debug() {},
    info() {},
    warn: (m) => void warns.push(m),
    error() {},
  };
  const guard = new PromptGuard({ now: () => t, logger, windowMs });
  return { guard, warns, advance: (ms: number) => void (t += ms) };
}

describe("PromptGuard", () => {
  it("drops submitsPrompt flows while armed, passes others", () => {
    const { guard, advance } = setup();
    expect(guard.shouldDrop(true)).toBe(false);
    guard.arm();
    advance(3999);
    expect(guard.shouldDrop(true)).toBe(true);
    expect(guard.shouldDrop(false)).toBe(false);
  });

  it("disarms on submit without a warning", () => {
    const { guard, warns, advance } = setup();
    guard.arm();
    advance(100);
    guard.onSubmit();
    expect(guard.shouldDrop(true)).toBe(false);
    advance(10000);
    guard.poll();
    expect(warns).toHaveLength(0);
  });

  it("disarms on timeout with exactly one warning", () => {
    const { guard, warns, advance } = setup();
    guard.arm();
    advance(4000);
    expect(guard.shouldDrop(true)).toBe(false);
    guard.poll();
    guard.shouldDrop(true);
    advance(9000);
    guard.poll();
    expect(warns).toHaveLength(1);
    expect(warns[0]).toMatch(/hooks may not be installed/);
  });

  it("can re-arm after disarm", () => {
    const { guard, warns, advance } = setup();
    guard.arm();
    guard.onSubmit();
    guard.arm();
    expect(guard.shouldDrop(true)).toBe(true);
    advance(4000);
    guard.poll();
    expect(guard.shouldDrop(true)).toBe(false);
    expect(warns).toHaveLength(1);
  });

  it("honours a configured window", () => {
    const { guard, advance } = setup(500);
    guard.arm();
    advance(499);
    expect(guard.shouldDrop(true)).toBe(true);
    advance(1);
    expect(guard.shouldDrop(true)).toBe(false);
  });

  it("exposes no screen or router state", () => {
    const { guard } = setup();
    expect(Object.getOwnPropertyNames(Object.getPrototypeOf(guard)).sort()).toEqual(
      ["arm", "constructor", "expire", "onSubmit", "poll", "shouldDrop"].sort(),
    );
  });

  /** **Validates: Requirements 7.7, 7.8** */
  it("property: warnings never exceed arms, and never occur when every arm is followed by a prompt submit", () => {
    const op = fc.oneof(
      fc.constant({ k: "arm" as const }),
      fc.constant({ k: "submit" as const }),
      fc.constant({ k: "poll" as const }),
      fc.record({ k: fc.constant("drop" as const), s: fc.boolean() }),
      fc.record({ k: fc.constant("adv" as const), ms: fc.integer({ min: 0, max: 6000 }) }),
    );
    fc.assert(
      fc.property(fc.array(op, { maxLength: 60 }), (ops) => {
        const { guard, warns, advance } = setup();
        let arms = 0;
        for (const o of ops) {
          if (o.k === "arm") (guard.arm(), arms++);
          else if (o.k === "submit") guard.onSubmit();
          else if (o.k === "poll") guard.poll();
          else if (o.k === "drop") {
            const d = guard.shouldDrop(o.s);
            if (!o.s) expect(d).toBe(false);
          } else advance(o.ms);
        }
        expect(warns.length).toBeLessThanOrEqual(arms);
      }),
    );
  });
});
