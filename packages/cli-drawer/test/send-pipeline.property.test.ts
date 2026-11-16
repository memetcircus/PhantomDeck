/**
 * Property 10 over the real drawer contribution, the real New Session and
 * card press flows and the real send pipeline, with mocked ports. The
 * keystroke port is a recorder; nothing is typed.
 *
 * Later tasks add their keys to the generators: Voice (4.2), slot holds (4.5),
 * Compact (5.1), Tangent (6.1), Model cards and paging (7.2), past cards (9.1).
 * Until then their presses go through the drawer as they exist today, and the
 * `send` actions stand for the command sends those keys will make.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createSilentLogger, type DrawerNav, type FlowResult } from "@phantomdeck/core";
import { createCardPressFlow } from "../src/drawer/card-press";
import { createCliDrawer, createSendPipeline, type SendOutcome } from "../src/drawer/cli-drawer";
import { CLI_DRAWER_PAGE } from "../src/drawer/layout";
import { createCliLog } from "../src/drawer/logging";
import { createNewSessionFlow } from "../src/drawer/new-session";
import type { CliSnapshot, LiveSession } from "../src/drawer/watcher";
import type { CliSettings } from "../src/io/settings";
import type { SendExpectation } from "../src/mac/keystroke-port";
import { OsaPortError } from "../src/mac/osascript";
import { TERMINAL_BUNDLE_IDS, type TerminalApp } from "../src/mac/scripts";
import type { FrontTabResult } from "../src/mac/terminal-port";
import { type FixedCommand, isFixedCommand, type ModelId } from "../src/model/commands";
import { type GuardFailure, guardDecision, terminalAppForBundle } from "../src/model/guard";
import { EMPTY_LOG_STATE } from "../src/model/log-records";

const ID = (n: number) => `sess_0000000${n}-0000-4000-8000-000000000000`;
const TTYS = ["ttys001", "ttys002", "ttys003"];
const APPS: TerminalApp[] = ["iterm2", "terminal"];
const KEY_IDS = CLI_DRAWER_PAGE.map((k) => k.id);

type PortAnswer<T> = T | "permission" | "error";

interface World {
  sessions: LiveSession[];
  fronts: PortAnswer<FrontTabResult>[];
  running: TerminalApp[];
  focus: Record<TerminalApp, PortAnswer<"focused" | "not-found">>;
  liveNowDrop: boolean[];
  liveNowExtra: { sessionId: string; tty: string | null }[];
  send: PortAnswer<"sent" | GuardFailure>;
  folder: string | "cancelled";
}

type Action = { kind: "press"; keyId: string; world: World } | { kind: "send"; cmd: FixedCommand; world: World };

const ttyArb = fc.option(fc.constantFrom(...TTYS), { nil: null });
const answer = <T>(arb: fc.Arbitrary<T>) =>
  fc.oneof({ weight: 6, arbitrary: arb }, { weight: 1, arbitrary: fc.constantFrom<"permission" | "error">("permission", "error") });

const sessionArb = (n: number): fc.Arbitrary<LiveSession> =>
  fc.record({
    sessionId: fc.constant(ID(n)),
    pid: fc.integer({ min: 100, max: 104 }),
    tty: ttyArb,
    ambiguous: fc.boolean(),
    app: fc.option(fc.constantFrom(...APPS), { nil: null }),
    state: fc.constantFrom("idle" as const, "working" as const, "waiting" as const),
    activityMs: fc.integer({ min: 0, max: 4 }),
    title: fc.constant(null),
    folder: fc.constant(null),
    modelId: fc.constant(null),
    // A Tangent_Child id that must never become a Send_Target (R7.20).
    children: fc.boolean().map((c) => (c ? [{ sessionId: ID(n + 5), log: EMPTY_LOG_STATE }] : [])),
  });

const worldArb: fc.Arbitrary<World> = fc.record({
  sessions: fc.uniqueArray(fc.integer({ min: 0, max: 4 }), { maxLength: 4 }).chain((ids) => fc.tuple(...ids.map(sessionArb))),
  fronts: fc.array(
    answer(
      fc.record({
        bundleId: fc.constantFrom(TERMINAL_BUNDLE_IDS.iterm2, TERMINAL_BUNDLE_IDS.terminal, "com.apple.finder", null),
        tty: ttyArb,
      }),
    ),
    { minLength: 1, maxLength: 3 },
  ),
  running: fc.subarray(APPS),
  focus: fc.record({
    iterm2: answer(fc.constantFrom("focused" as const, "not-found" as const)),
    terminal: answer(fc.constantFrom("focused" as const, "not-found" as const)),
  }),
  liveNowDrop: fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }),
  liveNowExtra: fc.array(fc.record({ sessionId: fc.integer({ min: 0, max: 9 }).map(ID), tty: ttyArb }), { maxLength: 2 }),
  send: answer(fc.constantFrom("sent" as const, "not-terminal" as const, "wrong-app" as const, "wrong-tab" as const)),
  folder: fc.constantFrom("cancelled", "/Users/tester/Projects/app"),
});

const cmdArb: fc.Arbitrary<FixedCommand> = fc.oneof(
  fc.constantFrom<FixedCommand>({ name: "voice" }, { name: "compact" }, { name: "tangent" }, { name: "enter" }),
  fc.constantFrom("auto", "claude-sonnet-5.5", "a:b_c-1").map((id) => ({ name: "model" as const, id: id as ModelId })),
);

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.record({ kind: fc.constant("press" as const), keyId: fc.constantFrom(...KEY_IDS), world: worldArb }),
  fc.record({ kind: fc.constant("send" as const), cmd: cmdArb, world: worldArb }),
);

function fail(a: "permission" | "error"): Error {
  return a === "permission"
    ? new OsaPortError({ kind: "permission", permission: "accessibility", app: "System Events" })
    : new OsaPortError({ kind: "timeout" });
}
const resolve = <T>(a: PortAnswer<T>): T => {
  if (a === "permission" || a === "error") throw fail(a as "permission" | "error");
  return a;
};

interface KeystrokeCall {
  action: number;
  cmd: unknown;
  expect: SendExpectation;
  lastFront: FrontTabResult | null;
  lastLiveNow: readonly { sessionId: string; tty: string | null }[] | null;
}

describe("Only Fixed_Commands are typed", () => {
  // Feature: phantomdeck-cli, Property 10: Only Fixed_Commands are typed
  // **Validates: Requirements 12.5, 16.4, 17.1, 17.2, 17.3, 18.7, 29.4**
  it("every keystroke call carries a Fixed_Command, at most one per action, never from a key press, only after a guard pass", async () => {
    let typedAtAll = 0;
    await fc.assert(
      fc.asyncProperty(fc.array(actionArb, { minLength: 1, maxLength: 12 }), async (actions) => {
        let world: World = actions[0]!.world;
        let current = 0;
        let lastFront: FrontTabResult | null = null;
        let lastLiveNow: KeystrokeCall["lastLiveNow"] = null;
        let frontIndex = 0;
        const calls: KeystrokeCall[] = [];
        const snapshot = (): CliSnapshot => ({ live: world.sessions, past: [], waiting: false });
        const terminal = {
          running: async () => new Set(world.running),
          installed: async () => true,
          listTtys: async () => [],
          focusTty: async (app: TerminalApp) => resolve(world.focus[app]),
          frontTab: async () => {
            const a = world.fronts[Math.min(frontIndex++, world.fronts.length - 1)]!;
            lastFront = null;
            const r = resolve(a);
            lastFront = r;
            return r;
          },
          openWindow: async () => {},
        };
        const notify = async () => {};
        const log = createCliLog(createSilentLogger());
        const settings: CliSettings = { preferredTerminal: "iterm2" };
        const send = createSendPipeline({
          snapshot,
          terminal,
          keystroke: {
            sendFixed: async (cmd, expect) => {
              calls.push({ action: current, cmd, expect, lastFront, lastLiveNow });
              return resolve(world.send);
            },
          },
          liveNow: async () => {
            const r = [
              ...world.sessions.filter((_, i) => !world.liveNowDrop[i]).map((s) => ({ sessionId: s.sessionId, tty: s.tty })),
              ...world.liveNowExtra,
            ];
            lastLiveNow = r;
            return r;
          },
          delay: async () => {},
          notify,
          log,
        });
        const drawer = createCliDrawer({
          newSession: createNewSessionFlow({
            folder: { chooseFolder: async () => world.folder },
            terminal,
            settings: { load: async () => settings, current: () => settings, saveLastFolder: async () => true },
            resolveTool: () => ({ status: "found", path: "/Users/tester/.local/bin/kiro-cli", source: "extra-dir" }),
            notify,
            log,
            home: "/Users/tester",
            isDirectory: async () => true,
          }),
          cardPress: createCardPressFlow({ snapshot, terminal, notify, log }),
          send,
        });
        const nav: DrawerNav = { close: () => {} };

        for (const [i, action] of actions.entries()) {
          world = action.world;
          current = i;
          frontIndex = 0;
          lastFront = null;
          lastLiveNow = null;
          const before = calls.length;
          if (action.kind === "press") {
            await (drawer.onPress(action.keyId, nav) as Promise<FlowResult> | FlowResult);
            // A key press, including a Short_Press on a card, types nothing (R12.5).
            expect(calls.length).toBe(before);
            continue;
          }
          const outcome: SendOutcome = await send.send(action.cmd);
          const made = calls.slice(before);
          expect(made.length).toBeLessThanOrEqual(1);
          const call = made[0];
          if (call === undefined) {
            expect(outcome.kind).toBe("refused");
            continue;
          }
          // Only a Fixed_Command, unchanged (R17.1, R17.2).
          expect(isFixedCommand(call.cmd)).toBe(true);
          expect(call.cmd).toEqual(action.cmd);
          // The target is a Live_CLI_Session of the snapshot, never a Tangent_Child (R7.20).
          const sessionId = outcome.sessionId;
          expect(sessionId).not.toBeNull();
          const target = world.sessions.find((s) => s.sessionId === sessionId);
          expect(target).toBeDefined();
          expect(world.sessions.flatMap((s) => s.children.map((c) => c.sessionId))).not.toContain(sessionId);
          // A pass from guardDecision on the fresh reads, for this same target and tab (R16.4).
          expect(call.lastFront).not.toBeNull();
          expect(call.lastLiveNow).not.toBeNull();
          expect(call.expect.tty).toBe(target!.tty);
          expect(
            guardDecision({
              frontBundleId: call.lastFront!.bundleId,
              frontTty: call.lastFront!.tty,
              target: { sessionId: sessionId!, tty: call.expect.tty, app: terminalAppForBundle(call.expect.bundleId) },
              liveNow: call.lastLiveNow!,
            }),
          ).toBe("pass");
        }
        expect(calls.every((c) => isFixedCommand(c.cmd))).toBe(true);
        typedAtAll += calls.length;
      }),
      { numRuns: 200 },
    );
    // The generators reach the keystroke port, so the property is not vacuous.
    expect(typedAtAll).toBeGreaterThan(0);
  });
});
