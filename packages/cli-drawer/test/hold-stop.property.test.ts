/**
 * Property 29 over the real core `ContributionHost` (fake timer and clock),
 * the real Kiro_CLI_Drawer contribution and the real hold-stop flow, with
 * mocked ports. The keystroke port is a recorder; nothing is typed.
 *
 * Two holds can fire in one timer pass and their flows interleave at every
 * await. Each callback is therefore attributed to its key-down through an
 * AsyncLocalStorage context set when the host calls `onHold` or `onRelease`,
 * and every per-hold fact (snapshot and the fresh reads) lives on that Down.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ContributionHost, DrawerRegistry, LAYOUT, createSilentLogger, type DrawerNav } from "@phantomdeck/core";
import { createCardPressFlow } from "../src/drawer/card-press";
import { createCliDrawer } from "../src/drawer/cli-drawer";
import { createHoldStopFlow } from "../src/drawer/hold-stop";
import { CLI_DRAWER, SLOT_KEY_IDS } from "../src/drawer/layout";
import { createCliLog } from "../src/drawer/logging";
import type { CliSnapshot, LiveSession } from "../src/drawer/watcher";
import { OsaPortError } from "../src/mac/osascript";
import { TERMINAL_BUNDLE_IDS, type TerminalApp } from "../src/mac/scripts";
import type { FrontTabResult } from "../src/mac/terminal-port";
import { fillSlots } from "../src/model/order";
import { type GuardFailure, guardDecision, terminalAppForBundle } from "../src/model/guard";
import type { LogState } from "../src/model/log-records";
import { REGISTRY_OPTIONS } from "./helpers/deps";

const ID = (n: number) => `sess_0000000${n}-0000-4000-8000-000000000000`;
const TTYS = ["ttys001", "ttys002"];
const APPS: TerminalApp[] = ["iterm2", "terminal"];
/** Slots 1 to 4 are enough to cover filled, past and empty slots. */
const SLOTS = SLOT_KEY_IDS.slice(0, 4);
type Pos = Parameters<ContributionHost["keyUp"]>[0];
const POS = (k: number): Pos => ({ row: 0, col: (2 + k) as Pos["col"] });

type Answer<T> = T | "permission" | "error";

interface World {
  sessions: LiveSession[];
  past: number;
  fronts: Answer<FrontTabResult>[];
  focus: Answer<"focused" | "not-found">;
  dropLive: boolean;
  /** Fresh_Log_Read: one entry per Session_Group member, true for an Open_Turn. */
  fresh: boolean[];
  send: Answer<"sent" | GuardFailure>;
}

type Action =
  /** Key-down, hold for `ms`, fire the due timers unless `late`, key-up. */
  | { kind: "gesture"; slot: number; ms: number; late: boolean }
  | { kind: "down"; slot: number }
  | { kind: "up"; slot: number }
  /** Fire the pending timers that are due; skipping this action makes a timer late. */
  | { kind: "timers" }
  | { kind: "advance"; ms: number }
  /** Drawer close, KEYS_LOST or WORK_START: the store epoch moves on; KEYS_LOST also cancels the key. */
  | { kind: "view"; cancel: number | null }
  | { kind: "world"; world: World };

const answer = <T>(arb: fc.Arbitrary<T>) =>
  fc.oneof({ weight: 8, arbitrary: arb }, { weight: 1, arbitrary: fc.constantFrom<"permission" | "error">("permission", "error") });

const OPEN: LogState = { openApprovals: new Set(), lastTurn: "turn_start" };
const ENDED: LogState = { openApprovals: new Set(), lastTurn: "turn_end" };

const sessionArb = (n: number): fc.Arbitrary<LiveSession> =>
  fc.record({
    sessionId: fc.constant(ID(n)),
    pid: fc.constant(100 + n),
    tty: fc.oneof(
      { weight: 5, arbitrary: fc.constant(TTYS[0]!) },
      { weight: 2, arbitrary: fc.constant(TTYS[1]!) },
      { weight: 1, arbitrary: fc.constant(null) },
    ),
    ambiguous: fc.oneof({ weight: 6, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) }),
    app: fc.oneof(
      { weight: 4, arbitrary: fc.constant("iterm2" as const) },
      { weight: 1, arbitrary: fc.constantFrom("terminal" as const, null) },
    ),
    state: fc.oneof(
      { weight: 3, arbitrary: fc.constantFrom("working" as const, "waiting" as const) },
      { weight: 1, arbitrary: fc.constant("idle" as const) },
    ),
    activityMs: fc.constant(0),
    title: fc.constant(null),
    folder: fc.constant(null),
    modelId: fc.constant(null),
    children: fc.boolean().map((c) => (c ? [{ sessionId: ID(n + 5), log: ENDED }] : [])),
  });

const worldArb: fc.Arbitrary<World> = fc.record({
  sessions: fc.uniqueArray(fc.integer({ min: 0, max: 3 }), { maxLength: 3 }).chain((ids) => fc.tuple(...ids.map(sessionArb))),
  past: fc.integer({ min: 0, max: 1 }),
  fronts: fc.array(
    answer(
      fc.record({
        bundleId: fc.oneof(
          { weight: 4, arbitrary: fc.constant(TERMINAL_BUNDLE_IDS.iterm2) },
          { weight: 2, arbitrary: fc.constant(TERMINAL_BUNDLE_IDS.terminal) },
          { weight: 1, arbitrary: fc.constantFrom("com.apple.finder", null) },
        ),
        tty: fc.oneof(
          { weight: 5, arbitrary: fc.constant(TTYS[0]!) },
          { weight: 1, arbitrary: fc.constantFrom(TTYS[1]!, null) },
        ),
      }),
    ),
    { minLength: 1, maxLength: 2 },
  ),
  focus: answer(fc.oneof({ weight: 5, arbitrary: fc.constant("focused" as const) }, { weight: 1, arbitrary: fc.constant("not-found" as const) })),
  dropLive: fc.oneof({ weight: 6, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) }),
  fresh: fc.array(fc.oneof({ weight: 3, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }), {
    minLength: 2,
    maxLength: 2,
  }),
  send: answer(fc.oneof({ weight: 6, arbitrary: fc.constant("sent" as const) }, { weight: 1, arbitrary: fc.constantFrom("wrong-tab" as const, "wrong-app" as const) })),
});

const slotArb = fc.integer({ min: 0, max: SLOTS.length - 1 });
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant("gesture" as const),
      slot: fc.oneof({ weight: 3, arbitrary: fc.constant(0) }, { weight: 1, arbitrary: slotArb }),
      ms: fc.constantFrom(200, 999, 1000, 1001, 1500, 2500),
      late: fc.boolean(),
    }),
  },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("down" as const), slot: slotArb }) },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("up" as const), slot: slotArb }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("timers" as const) }) },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("advance" as const), ms: fc.constantFrom(0, 400, 999, 1, 1000, 1500, 3000) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("view" as const), cancel: fc.option(slotArb, { nil: null }) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("world" as const), world: worldArb }) },
);

function resolve<T>(a: Answer<T>): T {
  if (a === "permission") throw new OsaPortError({ kind: "permission", permission: "accessibility", app: "System Events" });
  if (a === "error") throw new OsaPortError({ kind: "timeout" });
  return a;
}

/** One key-down as the test sees it. */
interface Down {
  slot: number;
  at: number;
  epoch: number;
  holds: number;
  releases: number;
  shortPresses: number;
  interrupts: number;
  flashes: number;
  sentResults: number;
  upAt: number | null;
  upLive: boolean;
  /** The snapshot, fresh reads and front-tab index of this key-down's own hold flow. */
  snap: CliSnapshot | null;
  front: FrontTabResult | null;
  live: { sessionId: string; tty: string | null }[] | null;
  fresh: readonly LogState[] | null;
  frontIndex: number;
}

const settle = () => new Promise<void>((r) => setImmediate(r));

/** A verified world with one working card, so a hold sends and a quick press is a Short_Press without luck. */
const exWorld: World = {
  sessions: [
    {
      sessionId: ID(0), pid: 100, tty: TTYS[0]!, ambiguous: false, app: "iterm2", state: "working",
      activityMs: 0, title: null, folder: null, modelId: null, children: [],
    },
  ],
  past: 0,
  fronts: [{ bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: TTYS[0]! }],
  focus: "focused",
  dropLive: false,
  fresh: [true, true],
  send: "sent",
};
const COVERAGE_EXAMPLES: [World, Action[]][] = [
  [exWorld, [{ kind: "gesture", slot: 0, ms: 1500, late: false }]],
  [exWorld, [{ kind: "gesture", slot: 0, ms: 200, late: false }]],
];
describe("Hold to stop", () => {
  // Feature: phantomdeck-cli, Property 29: Hold to stop sends at most one Ctrl+C, only to a verified tab with an Open_Turn
  // **Validates: Requirements 31.10, 32.1, 32.2, 32.3, 32.4, 32.6, 32.7, 32.8, 32.9, 32.10, 32.11, 32.12, 32.13, 32.15**
  it("sends at most one Ctrl+C per hold, only to the held card's verified tab with an Open_Turn, never within the cooldown", async () => {
    let sentAtAll = 0;
    let shortAtAll = 0;
    await fc.assert(
      fc.asyncProperty(worldArb, fc.array(actionArb, { minLength: 1, maxLength: 24 }), async (initial, actions) => {
        let world = initial;
        let now = 10_000;
        let epoch = 1;
        const als = new AsyncLocalStorage<Down>();
        const ctx = (): Down => als.getStore()!;
        const downs: Down[] = [];
        /** The key-down whose gesture the host holds for each slot. */
        const current: (Down | null)[] = SLOTS.map(() => null);
        const sendsByTty = new Map<string, number[]>();
        /** Broken rules seen inside callbacks; a throw there would be caught by the flow or the host. */
        const violations: string[] = [];
        function violate(why: string): never {
          violations.push(why);
          throw new Error(why);
        }

        const snapshot = (): CliSnapshot => ({
          live: world.sessions,
          past: Array.from({ length: world.past }, (_, i) => ({ sessionId: ID(8 + i), state: "past" })) as never[],
          waiting: false,
        });
        const terminal = {
          running: async () => new Set(APPS),
          focusTty: async () => resolve(world.focus),
          frontTab: async () => {
            const d = ctx();
            d.front = null;
            const r = resolve(world.fronts[Math.min(d.frontIndex++, world.fronts.length - 1)]!);
            d.front = r;
            return r;
          },
        };
        const log = createCliLog(createSilentLogger());
        const notify = async () => {};
        const cardPress = createCardPressFlow({ snapshot, terminal, notify, log });
        const flow = createHoldStopFlow({
          snapshot,
          terminal,
          keystroke: {
            sendInterrupt: async (target) => {
              const d = ctx();
              d.interrupts++;
              // Only after a hold of at least 1000 ms on a live working or waiting card (R32.2, R32.12).
              const snap = d.snap!;
              const card = fillSlots<unknown>([...snap.live, ...snap.past])[d.slot] ?? null;
              const s = snap.live.find((x) => x === card);
              if (s === undefined) violate("sendInterrupt for a slot that is not a live card");
              if (s.state !== "working" && s.state !== "waiting") violate("sendInterrupt for an inactive card");
              if (now - d.at < 1000) violate("sendInterrupt before the Hold_Threshold");
              // The held card's own Live_CLI_Session, never a Tangent_Child (R32.3).
              if (target.tty !== s.tty) violate("sendInterrupt to another tty");
              // A passing Send_Guard on the fresh reads for that session (R32.4).
              const pass = guardDecision({
                frontBundleId: d.front?.bundleId ?? null,
                frontTty: d.front?.tty ?? null,
                target: { sessionId: s.sessionId, tty: target.tty, app: terminalAppForBundle(target.bundleId) },
                liveNow: d.live ?? [],
              });
              if (pass !== "pass" || d.front === null || d.live === null) violate("sendInterrupt without a guard pass");
              // A Fresh_Log_Read with an Open_Turn in a member (R32.6, R32.7).
              if (d.fresh === null || !d.fresh.some((l) => l.lastTurn === "turn_start")) violate("no Open_Turn");
              // The Stop_Cooldown per tty (R32.8).
              const times = sendsByTty.get(target.tty) ?? [];
              if (times.some((t) => now - t < 3000)) violate("sendInterrupt within the cooldown");
              sendsByTty.set(target.tty, [...times, now]);
              const r = resolve(world.send);
              if (r === "sent") d.sentResults++;
              return r;
            },
          },
          liveNow: async () => {
            const r = world.dropLive ? [] : world.sessions.map((s) => ({ sessionId: s.sessionId, tty: s.tty }));
            ctx().live = r;
            return r;
          },
          freshLogs: async (s) => {
            const r = [s.sessionId, ...s.children.map((c) => c.sessionId)].map((_, i) => (world.fresh[i] ? OPEN : ENDED));
            ctx().fresh = r;
            return r;
          },
          shortPress: {
            press: (keyId, nav) => {
              ctx().shortPresses++;
              return cardPress.press(keyId, nav);
            },
          },
          flash: () => {
            ctx().flashes++;
          },
          delay: async () => {},
          now: () => now,
          notify,
          log,
        });

        // The drawer contribution with callbacks that record which key-down they belong to.
        const drawer = createCliDrawer({ holdStop: flow, cardPress });
        const owner = (keyId: string): Down => {
          const k = SLOTS.indexOf(keyId);
          const d = current[k] ?? null;
          if (d === null) return violate("callback with no key-down");
          // No callback after the view of the key-down ended (R31.10, R32.15).
          if (d.epoch !== epoch) violate("callback after the view ended");
          return d;
        };
        const registry = new DrawerRegistry(LAYOUT, REGISTRY_OPTIONS);
        registry.contributeDrawer({
          ...drawer,
          onHold: (keyId: string, nav: DrawerNav) => {
            const d = owner(keyId);
            d.holds++;
            d.snap = snapshot();
            return als.run(d, () => drawer.onHold!(keyId, nav));
          },
          onRelease: (keyId, nav, info) => {
            const d = owner(keyId);
            d.releases++;
            return als.run(d, () => drawer.onRelease!(keyId, nav, info));
          },
        });
        const timers = new Map<number, { fn: () => void; due: number }>();
        let nextTimer = 1;
        const host = new ContributionHost({
          registry,
          store: { getSnapshot: () => ({ epoch }), closeDrawer: () => {} },
          timer: {
            setTimeout: (fn, ms) => {
              const id = nextTimer++;
              timers.set(id, { fn, due: now + ms });
              return id;
            },
            clearTimeout: (id) => void timers.delete(id as number),
          },
          now: () => now,
        });

        for (const action of actions) {
          const steps: Action[] =
            action.kind === "gesture"
              ? [
                  { kind: "down", slot: action.slot },
                  { kind: "advance", ms: action.ms },
                  ...(action.late ? [] : [{ kind: "timers" } as const]),
                  { kind: "up", slot: action.slot },
                ]
              : [action];
          for (const step of steps) {
            switch (step.kind) {
              case "gesture":
                break;
              case "down": {
                const d: Down = {
                  slot: step.slot,
                  at: now,
                  epoch,
                  holds: 0,
                  releases: 0,
                  shortPresses: 0,
                  interrupts: 0,
                  flashes: 0,
                  sentResults: 0,
                  upAt: null,
                  upLive: false,
                  snap: null,
                  front: null,
                  live: null,
                  fresh: null,
                  frontIndex: 0,
                };
                downs.push(d);
                current[step.slot] = d;
                host.keyDown({ type: "KEY", drawer: CLI_DRAWER, sub: null, keyId: SLOTS[step.slot]! }, POS(step.slot), () => {});
                break;
              }
              case "up": {
                const d = current[step.slot] ?? null;
                if (d !== null && d.upAt === null) {
                  d.upAt = now;
                  d.upLive = d.epoch === epoch;
                }
                host.keyUp(POS(step.slot));
                break;
              }
              case "timers":
                for (const [id, t] of [...timers]) {
                  if (t.due <= now) {
                    timers.delete(id);
                    t.fn();
                  }
                }
                break;
              case "advance":
                now += step.ms;
                break;
              case "view":
                epoch++;
                if (step.cancel !== null) host.cancel(POS(step.cancel));
                break;
              case "world":
                world = step.world;
                break;
            }
            await settle();
          }
        }

        expect(violations).toEqual([]);
        for (const d of downs) {
          // At most one onHold and one onRelease per key-down (R31.10).
          expect(d.holds).toBeLessThanOrEqual(1);
          expect(d.releases).toBeLessThanOrEqual(1);
          // At most one Ctrl+C per Hold_Gesture, only from onHold (R32.9).
          expect(d.interrupts).toBeLessThanOrEqual(d.holds);
          // The flash if and only if the Ctrl+C was sent (R32.10, R32.11).
          expect(d.flashes).toBe(d.sentResults);
          // A key-up before 1000 ms in a live view: exactly one card press flow and no keystroke (R32.1, R32.13).
          if (d.upAt !== null && d.upLive && d.upAt - d.at < 1000 && d.holds === 0) {
            expect(d.releases).toBe(1);
            expect(d.shortPresses).toBe(1);
            expect(d.interrupts).toBe(0);
          }
          // A Short_Press never runs together with a consumed hold.
          if (d.interrupts > 0) expect(d.shortPresses).toBe(0);
          sentAtAll += d.sentResults;
          shortAtAll += d.shortPresses;
        }
      }),
      { numRuns: 300, examples: COVERAGE_EXAMPLES },
    );
    // The examples and generators reach both paths, so the property is not vacuous.
    expect(sentAtAll).toBeGreaterThan(0);
    expect(shortAtAll).toBeGreaterThan(0);
  });
});
