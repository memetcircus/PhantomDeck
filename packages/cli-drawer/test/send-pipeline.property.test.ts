/**
 * Property 10 over the real drawer contribution, the real New Session and
 * card press flows and the real send pipeline, with mocked ports. The
 * keystroke port is a recorder; nothing is typed.
 *
 * Voice (task 4.2) is a real key here: its presses go through the real Voice
 * key and the drawer, and watcher events (ticks with a moving clock, session
 * endings) reach it between presses. Slot keys (task 4.5) act at key-up: a
 * press is a Short_Press through `onRelease`, a hold runs `onHold` of the real
 * hold-stop flow, whose `sendInterrupt` is the only other keystroke call.
 * Compact (task 5.1) is a real key: its presses go through the drawer with
 * the Voice key, so a `pending` Voice cycle refuses it for that session.
 * Tangent (task 6.1) is a real key too, with the same Voice refusal; its
 * flag flips only for the session a passing send went to.
 * Model (task 7.2) is real too: the Model press opens the sub-page and the
 * real Model_Drawer loads a catalogue over a fake exec port; Up, Down and
 * card presses go through the drawer with the Voice refusal, and a card sends
 * only `/model <id>` of its own catalogue item.
 * Past cards (task 9.1) follow the live cards on the slots: a Short_Press or
 * a hold resumes the session through the real resume flow, which opens at
 * most one new window and types nothing. The `send` actions stand for direct
 * command sends of the pipeline.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createSilentLogger, type DrawerNav, type FlowResult } from "@phantomdeck/core";
import { createCardPressFlow } from "../src/drawer/card-press";
import { createPastResumeFlow } from "../src/drawer/past-resume";
import { createCliDrawer, createSendPipeline, type SendOptions, type SendOutcome } from "../src/drawer/cli-drawer";
import { CLI_DRAWER_PAGE, CLI_KEY, SLOT_KEY_IDS } from "../src/drawer/layout";
import { createHoldStopFlow } from "../src/drawer/hold-stop";
import { createCliLog } from "../src/drawer/logging";
import { createNewSessionFlow } from "../src/drawer/new-session";
import { createVoiceKey } from "../src/drawer/voice-key";
import { createTangentKey } from "../src/drawer/tangent-key";
import { createModelDrawer, peekSendTarget } from "../src/drawer/model-drawer";
import { createCatalogueLoader } from "../src/io/model-catalogue";
import { MODEL_CARD_KEY_IDS, MODEL_KEY, MODEL_SUB } from "../src/drawer/layout";
import { pageSlots } from "../src/model/paging";
import type { CliSnapshot, CliWatcherChange, LiveSession, PastSession } from "../src/drawer/watcher";
import type { CliSettings } from "../src/io/settings";
import type { SendExpectation } from "../src/mac/keystroke-port";
import { OsaPortError } from "../src/mac/osascript";
import { TERMINAL_BUNDLE_IDS, type TerminalApp } from "../src/mac/scripts";
import type { FrontTabResult } from "../src/mac/terminal-port";
import { buildResumeCommand, type FixedCommand, isFixedCommand, type ModelId } from "../src/model/commands";
import { type GuardFailure, guardDecision, terminalAppForBundle } from "../src/model/guard";
import { EMPTY_LOG_STATE } from "../src/model/log-records";
import { fillSlots } from "../src/model/order";

const ID = (n: number) => `sess_0000000${n}-0000-4000-8000-000000000000`;
const TTYS = ["ttys001", "ttys002", "ttys003"];
const APPS: TerminalApp[] = ["iterm2", "terminal"];
const KEY_IDS = CLI_DRAWER_PAGE.map((k) => k.id);
/** The Model_Drawer keys the drawer handles: Up, Down and the 12 cards. */
const MODEL_KEY_IDS = [MODEL_KEY.up, MODEL_KEY.down, ...MODEL_CARD_KEY_IDS];
/** A 14-model catalogue (two pages); the ids include the observed `auto` and `claude-sonnet-5.5`. */
const MODEL_IDS = ["auto", "claude-sonnet-5.5", ...Array.from({ length: 12 }, (_, i) => `m-${i}`)];
const CATALOGUE_JSON = JSON.stringify({ models: MODEL_IDS.map((id) => ({ model_id: id, model_name: id, rate_multiplier: 1 })) });
/** The slot cards in fillSlots order: live cards, then past cards. */
const fillSlotsOf = (sessions: readonly LiveSession[], past: readonly PastSession[] = []) =>
  fillSlots<LiveSession | PastSession>([...sessions, ...past]);
const KIRO = "/Users/tester/.local/bin/kiro-cli";
const PAST_FOLDERS = ["/Users/tester/Projects/app", "/Users/tester/gone", "relative"];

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
  /** Fresh_Log_Read: an Open_Turn in the held card's group. */
  openTurn: boolean;
  /** Past cards after the live cards (task 9.1). */
  past: PastSession[];
}

type Action =
  | { kind: "press"; keyId: string; world: World }
  | { kind: "send"; cmd: FixedCommand; world: World }
  /** A Hold_Gesture on a slot key: `onHold`, then `onRelease` with `held: true`. */
  | { kind: "hold"; keyId: string; world: World }
  /** The Model key press, then the core shows the `model` sub-page (onShow). */
  | { kind: "modelOpen"; world: World }
  /** A watcher poll: the clock moves on, the sessions not in the next world end. */
  | { kind: "poll"; advanceMs: number; world: World };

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
  openTurn: fc.boolean(),
  past: fc.uniqueArray(fc.integer({ min: 0, max: 3 }), { maxLength: 3 }).chain((ns) =>
    fc.tuple(
      ...ns.map((n) =>
        fc.record({
          sessionId: fc.constant(`sess_9999999${n}-0000-4000-8000-000000000000`),
          title: fc.constant(""),
          folder: fc.option(fc.constantFrom(...PAST_FOLDERS), { nil: null }),
          lastModifiedMs: fc.integer({ min: 0, max: 10 }),
          dir: fc.constant("/Users/tester/.kiro/sessions/ws/x"),
          state: fc.constant("past" as const),
          badge: fc.constant("1h"),
        }),
      ),
    ),
  ),
});

/**
 * A world in which a hold on slot 1 can pass every check: the front tab is the
 * first session's tab, focus works, the lease is live and a turn is open.
 * The card state, the tty, the ambiguous flag and the send result stay random.
 */
const verifiedHoldWorldArb: fc.Arbitrary<World> = worldArb.map((w) => {
  const first = w.sessions[0];
  if (first === undefined) return w;
  return {
    ...w,
    fronts: [{ bundleId: TERMINAL_BUNDLE_IDS[first.app ?? "iterm2"], tty: first.tty }],
    running: [...APPS],
    focus: { iterm2: "focused", terminal: "focused" },
    liveNowDrop: [false, false, false, false],
    liveNowExtra: [],
    openTurn: true,
  };
});

/**
 * A world in which a command send can pass the Send_Guard: the first session
 * owns `ttys001` in iTerm2, the front tab is that tab, and its lease is live.
 * The send result and the other sessions stay random.
 */
const verifiedSendWorldArb: fc.Arbitrary<World> = worldArb.map((w) => {
  const [first, ...rest] = w.sessions;
  if (first === undefined) return w;
  return {
    ...w,
    sessions: [
      { ...first, tty: "ttys001", ambiguous: false, app: "iterm2" as const },
      ...rest.map((s) => (s.tty === "ttys001" ? { ...s, tty: null } : s)),
    ],
    fronts: [{ bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: "ttys001" }],
    liveNowDrop: [false, false, false, false],
    liveNowExtra: [],
  };
});
const cmdArb: fc.Arbitrary<FixedCommand> = fc.oneof(
  fc.constantFrom<FixedCommand>({ name: "voice" }, { name: "compact" }, { name: "tangent" }, { name: "enter" }),
  fc.constantFrom("auto", "claude-sonnet-5.5", "a:b_c-1").map((id) => ({ name: "model" as const, id: id as ModelId })),
);

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.record({ kind: fc.constant("press" as const), keyId: fc.constantFrom(...KEY_IDS), world: worldArb }),
  // Voice presses get extra weight so REC and the stop Enter are reached often.
  fc.record({ kind: fc.constant("press" as const), keyId: fc.constant(CLI_KEY.voice), world: worldArb }),
  // Compact presses, also during a Voice cycle (task 5.1).
  fc.record({ kind: fc.constant("press" as const), keyId: fc.constant(CLI_KEY.compact), world: worldArb }),
  // Tangent presses, also during a Voice cycle (task 6.1).
  fc.record({ kind: fc.constant("press" as const), keyId: fc.constant(CLI_KEY.tangent), world: worldArb }),
  // Model key opens the sub-page; Up, Down and model cards are pressed there (task 7.2).
  fc.record({ kind: fc.constant("modelOpen" as const), world: worldArb }),
  fc.record({ kind: fc.constant("press" as const), keyId: fc.constantFrom(...MODEL_KEY_IDS), world: worldArb }),
  fc.record({ kind: fc.constant("press" as const), keyId: fc.constantFrom(...MODEL_CARD_KEY_IDS.slice(0, 3)), world: verifiedSendWorldArb }),
  fc.record({ kind: fc.constant("poll" as const), advanceMs: fc.constantFrom(0, 2000, 60_000, 120_000), world: worldArb }),
  fc.record({ kind: fc.constant("send" as const), cmd: cmdArb, world: worldArb }),
  fc.record({ kind: fc.constant("hold" as const), keyId: fc.constantFrom(...SLOT_KEY_IDS.slice(0, 5)), world: worldArb }),
  fc.record({ kind: fc.constant("hold" as const), keyId: fc.constant(SLOT_KEY_IDS[0]!), world: verifiedHoldWorldArb }),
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
  kind: "fixed" | "interrupt";
  cmd: unknown;
  expect: SendExpectation;
  lastFront: FrontTabResult | null;
  lastLiveNow: readonly { sessionId: string; tty: string | null }[] | null;
}

/** Hand-written worlds that guarantee each counted action occurs, so the coverage checks never depend on luck. */
const baseSession = (state: LiveSession["state"]): LiveSession => ({
  sessionId: ID(0), pid: 100, tty: "ttys001", ambiguous: false, app: "iterm2", state,
  activityMs: 0, title: null, folder: null, modelId: null, children: [],
});
const basePast: PastSession = {
  sessionId: "sess_99999990-0000-4000-8000-000000000000", title: "", folder: PAST_FOLDERS[0]!,
  lastModifiedMs: 1, dir: "/Users/tester/.kiro/sessions/ws/x", state: "past", badge: "1h",
};
const exWorld = (state: LiveSession["state"], past: PastSession[] = []): World => ({
  sessions: [baseSession(state)],
  fronts: [{ bundleId: TERMINAL_BUNDLE_IDS.iterm2, tty: "ttys001" }],
  running: [...APPS],
  focus: { iterm2: "focused", terminal: "focused" },
  liveNowDrop: [false, false, false, false],
  liveNowExtra: [],
  send: "sent",
  folder: "/Users/tester/Projects/app",
  openTurn: true,
  past,
});
const COVERAGE_EXAMPLES: [Action[]][] = [
  [[{ kind: "hold", keyId: SLOT_KEY_IDS[0]!, world: exWorld("working") }]],
  [[{ kind: "press", keyId: SLOT_KEY_IDS[1]!, world: exWorld("idle", [basePast]) }]],
  [[
    { kind: "send", cmd: { name: "compact" }, world: exWorld("idle") },
    { kind: "press", keyId: CLI_KEY.voice, world: exWorld("idle") },
    { kind: "press", keyId: CLI_KEY.compact, world: exWorld("idle") },
    { kind: "press", keyId: CLI_KEY.tangent, world: exWorld("idle") },
  ]],
  [[
    { kind: "modelOpen", world: exWorld("idle") },
    { kind: "press", keyId: MODEL_CARD_KEY_IDS[0]!, world: exWorld("idle") },
  ]],
];
describe("Only Fixed_Commands are typed", () => {
  // Feature: phantomdeck-cli, Property 10: Only Fixed_Commands are typed
  // **Validates: Requirements 12.5, 16.4, 17.1, 17.2, 17.3, 18.7, 29.4**
  it("every keystroke call carries a Fixed_Command, at most one per action, never from a key press, only after a guard pass", async () => {
    let typedAtAll = 0;
    let interruptsAtAll = 0;
    let modelTypedAtAll = 0;
    let pastResumedAtAll = 0;
    await fc.assert(
      fc.asyncProperty(fc.array(actionArb, { minLength: 1, maxLength: 12 }), async (actions) => {
        let world: World = actions[0]!.world;
        let current = 0;
        let lastFront: FrontTabResult | null = null;
        let lastLiveNow: KeystrokeCall["lastLiveNow"] = null;
        let frontIndex = 0;
        const calls: KeystrokeCall[] = [];
        const snapshot = (): CliSnapshot => ({ live: world.sessions, past: world.past, waiting: false });
        const windows: { action: number; app: TerminalApp; command: string }[] = [];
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
          openWindow: async (app: TerminalApp, command: string) => {
            windows.push({ action: current, app, command });
          },
        };
        const notify = async () => {};
        const log = createCliLog(createSilentLogger());
        let clock = 1_000_000;
        const settings: CliSettings = { preferredTerminal: "iterm2" };
        const liveNow = async () => {
          const r = [
            ...world.sessions.filter((_, i) => !world.liveNowDrop[i]).map((s) => ({ sessionId: s.sessionId, tty: s.tty })),
            ...world.liveNowExtra,
          ];
          lastLiveNow = r;
          return r;
        };
        const send = createSendPipeline({
          snapshot,
          terminal,
          keystroke: {
            sendFixed: async (cmd, expect) => {
              calls.push({ action: current, kind: "fixed", cmd, expect, lastFront, lastLiveNow });
              return resolve(world.send);
            },
          },
          liveNow,
          delay: async () => {},
          notify,
          log,
        });
        const cardPressFlow = createCardPressFlow({
          snapshot,
          terminal,
          notify,
          log,
          resume: createPastResumeFlow({
            terminal,
            settings: { load: async () => settings },
            resolveTool: () => ({ status: "found", path: KIRO, source: "extra-dir" }),
            notify,
            log,
            home: "/Users/tester",
            isDirectory: async (p) => p === PAST_FOLDERS[0],
          }),
        });
        const holdStop = createHoldStopFlow({
          snapshot,
          terminal,
          keystroke: {
            sendInterrupt: async (expect) => {
              calls.push({ action: current, kind: "interrupt", cmd: null, expect, lastFront, lastLiveNow });
              return resolve(world.send);
            },
          },
          liveNow,
          freshLogs: async (s) =>
            [s.sessionId, ...s.children.map((c) => c.sessionId)].map(() =>
              world.openTurn ? { openApprovals: new Set<string>(), lastTurn: "turn_start" as const } : EMPTY_LOG_STATE,
            ),
          shortPress: cardPressFlow,
          flash: () => {},
          delay: async () => {},
          now: () => clock,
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
          cardPress: cardPressFlow,
          holdStop,
          send,
        });
        let lastOutcome: SendOutcome | null = null;
        const recorded = {
          send: async (cmd: FixedCommand, o?: SendOptions) => {
            const r = await send.send(cmd, o);
            lastOutcome = r;
            return r;
          },
        };
        const changeListeners = new Set<(c: CliWatcherChange) => void>();
        const pollListeners = new Set<() => void>();
        const voice = createVoiceKey({
          send: recorded,
          now: () => clock,
          watcher: {
            subscribe: (l) => (changeListeners.add(l), () => changeListeners.delete(l)),
            subscribePolls: (l) => (pollListeners.add(l), () => pollListeners.delete(l)),
          },
          recImage: () => "rec",
          pendingImage: () => "send",
          normalImage: () => "voice",
        });
        const tangent = createTangentKey({
          send: recorded,
          now: () => clock,
          watcher: { snapshot, subscribe: (l) => (changeListeners.add(l), () => void changeListeners.delete(l)) },
          frames: () => ["tangent"],
        });
        const model = createModelDrawer({
          loader: createCatalogueLoader({
            exec: async () => ({ stdout: CATALOGUE_JSON, stderr: "" }),
            resolveTool: () => ({ status: "found", path: "/Users/tester/.local/bin/kiro-cli", source: "extra-dir" }),
            home: "/Users/tester",
            now: () => clock,
            notify,
            log,
          }),
          send: recorded,
          target: peekSendTarget(terminal, snapshot),
          readModelId: async () => "claude-sonnet-5.5",
          frameUri: () => undefined,
        });
        const drawerWithVoice = createCliDrawer({
          cardPress: createCardPressFlow({ snapshot, terminal, notify, log }),
          send: recorded,
          voice,
          tangent,
          model,
        });
        let closed = 0;
        let subClosed = 0;
        const surface = {
          isLive: () => true,
          setImage: () => {},
          play: () => {},
          stop: () => {},
        };
        const nav: DrawerNav = { close: () => void closed++, openSub: () => {}, closeSub: () => void subClosed++ };

        for (const [i, action] of actions.entries()) {
          if (action.kind === "poll") {
            const ids = new Set(action.world.sessions.map((s) => s.sessionId));
            const ended = world.sessions.map((s) => s.sessionId).filter((id) => !ids.has(id));
            world = action.world;
            clock += action.advanceMs;
            const before = calls.length;
            const change: CliWatcherChange = { snapshot: snapshot(), ended, waitingChanged: false };
            for (const l of [...changeListeners]) l(change);
            for (const l of [...pollListeners]) l();
            // Watcher events type nothing (R18.5, R18.6).
            expect(calls.length).toBe(before);
            continue;
          }
          world = action.world;
          current = i;
          frontIndex = 0;
          lastFront = null;
          lastLiveNow = null;
          const before = calls.length;
          let outcome: SendOutcome;
          let expectedCmd: FixedCommand;
          let recTarget: string | null = null;
          if (action.kind === "hold") {
            await drawer.onHold!(action.keyId, nav);
            await drawer.onRelease!(action.keyId, nav, { heldMs: 1000, held: true });
            const made = calls.slice(before);
            // At most one keystroke call per hold, and only the Interrupt_Key (R32.9).
            expect(made.length).toBeLessThanOrEqual(1);
            const call = made[0];
            if (call === undefined) continue;
            expect(call.kind).toBe("interrupt");
            expect(call.cmd).toBeNull();
            // Only for the held live working or waiting card's own session, after a guard pass (R32.3, R32.4).
            const i = SLOT_KEY_IDS.indexOf(action.keyId);
            const heldCard = fillSlotsOf(world.sessions, world.past)[i] ?? null;
            expect(heldCard).not.toBeNull();
            expect(heldCard!.state).not.toBe("past");
            const held = heldCard as LiveSession;
            expect(["working", "waiting"]).toContain(held!.state);
            expect(call.expect.tty).toBe(held!.tty);
            expect(world.openTurn).toBe(true);
            expect(call.lastFront).not.toBeNull();
            expect(call.lastLiveNow).not.toBeNull();
            expect(
              guardDecision({
                frontBundleId: call.lastFront!.bundleId,
                frontTty: call.lastFront!.tty,
                target: { sessionId: held!.sessionId, tty: call.expect.tty, app: terminalAppForBundle(call.expect.bundleId) },
                liveNow: call.lastLiveNow!,
              }),
            ).toBe("pass");
            continue;
          }
          if (action.kind === "modelOpen") {
            await (drawerWithVoice.onPress(CLI_KEY.model, nav) as Promise<FlowResult> | FlowResult);
            drawerWithVoice.onShow!({ sub: MODEL_SUB }, surface);
            // Let the catalogue load and the modelId read settle.
            await new Promise((r) => setImmediate(r));
            expect(model.state().phase).toBe("ready");
            // Opening and loading the Model_Drawer types nothing.
            expect(calls.length).toBe(before);
            continue;
          }
          if (action.kind === "press" && (action.keyId === MODEL_KEY.up || action.keyId === MODEL_KEY.down)) {
            await (drawerWithVoice.onPress(action.keyId, nav) as Promise<FlowResult> | FlowResult);
            // Paging types nothing (R19.3).
            expect(calls.length).toBe(before);
            continue;
          }
          const isCommandKey = (k: string) =>
            k === CLI_KEY.voice || k === CLI_KEY.compact || k === CLI_KEY.tangent || MODEL_CARD_KEY_IDS.includes(k);
          if (action.kind === "press" && !isCommandKey(action.keyId)) {
            const windowsBefore = windows.length;
            const closedBefore = closed;
            await (drawer.onPress(action.keyId, nav) as Promise<FlowResult> | FlowResult);
            // Slot keys act at key-up: the Short_Press (R32.1).
            if (SLOT_KEY_IDS.includes(action.keyId)) await drawer.onRelease!(action.keyId, nav, { heldMs: 200, held: false });
            // A key press, including a Short_Press on a live or past card, types nothing (R12.5).
            expect(calls.length).toBe(before);
            const slot = SLOT_KEY_IDS.indexOf(action.keyId);
            const card = slot < 0 ? null : (fillSlotsOf(world.sessions, world.past)[slot] ?? null);
            const opened = windows.slice(windowsBefore);
            if (card?.state === "past") {
              // A past card opens at most one window, only for a valid existing folder, with the resume command (R13).
              expect(closed).toBe(closedBefore);
              if (card.folder === PAST_FOLDERS[0]) {
                expect(opened).toEqual([
                  { action: i, app: "iterm2", command: buildResumeCommand(card.folder, KIRO, card.sessionId, "session-id") },
                ]);
                pastResumedAtAll++;
              } else expect(opened).toEqual([]);
            } else if (slot >= 0) {
              expect(opened).toEqual([]);
            }
            continue;
          }
          let pendingFor: string | null = null;
          if (action.kind === "press" && MODEL_CARD_KEY_IDS.includes(action.keyId)) {
            const state = voice.state();
            pendingFor = state.kind === "pending" ? state.sessionId : null;
            const m = model.state();
            const item = m.phase === "ready" ? pageSlots(m.items, m.page)[MODEL_CARD_KEY_IDS.indexOf(action.keyId)] ?? null : null;
            lastOutcome = null;
            const closedBefore = closed;
            const subBefore = subClosed;
            await (drawerWithVoice.onPress(action.keyId, nav) as Promise<FlowResult> | FlowResult);
            // The Kiro_CLI_Drawer never closes from a model card (R19.8, R19.9).
            expect(closed).toBe(closedBefore);
            if (item === null) {
              // A loading, failed or empty card ignores the press and types nothing (R20.6).
              expect(lastOutcome).toBeNull();
              expect(calls.length).toBe(before);
              continue;
            }
            // Only an id of the loaded catalogue (R17.4).
            expect(MODEL_IDS).toContain(item.model_id);
            expectedCmd = { name: "model", id: item.model_id as ModelId };
            expect(lastOutcome).not.toBeNull();
            outcome = lastOutcome!;
            // Back to the drawer page only on a passing send (R19.8, R19.9).
            // The Model sub-page stays open after a send (owner decision 2026-11-18).
            expect(subClosed - subBefore).toBe(0);
            if (outcome.kind === "sent") modelTypedAtAll++;
            if (pendingFor !== null) expect(outcome.kind === "sent" && outcome.sessionId === pendingFor).toBe(false);
          } else if (action.kind === "press" && action.keyId === CLI_KEY.tangent) {
            const state = voice.state();
            pendingFor = state.kind === "pending" ? state.sessionId : null;
            expectedCmd = { name: "tangent" };
            lastOutcome = null;
            const closedBefore = closed;
            const flagsBefore = tangent.flags();
            await (drawerWithVoice.onPress(action.keyId, nav) as Promise<FlowResult> | FlowResult);
            // The drawer stays open (R25.3); Tangent never changes the Voice state.
            expect(closed).toBe(closedBefore);
            expect(voice.state()).toBe(state);
            expect(lastOutcome).not.toBeNull();
            outcome = lastOutcome!;
            if (pendingFor !== null) expect(outcome.kind === "sent" && outcome.sessionId === pendingFor).toBe(false);
            // The flag flips only for the session a passing send went to (R22.1, R22.3).
            const flagsAfter = tangent.flags();
            if (outcome.kind === "sent") {
              const sid = outcome.sessionId;
              expect(flagsAfter.get(sid)?.on).toBe(!(flagsBefore.get(sid)?.on ?? false));
              for (const [id, f] of flagsBefore) if (id !== sid) expect(flagsAfter.get(id)).toEqual(f);
            } else {
              expect(flagsAfter).toBe(flagsBefore);
            }
          } else if (action.kind === "press" && action.keyId === CLI_KEY.compact) {
            const state = voice.state();
            pendingFor = state.kind === "pending" ? state.sessionId : null;
            expectedCmd = { name: "compact" };
            lastOutcome = null;
            const closedBefore = closed;
            await (drawerWithVoice.onPress(action.keyId, nav) as Promise<FlowResult> | FlowResult);
            // No confirmation and the drawer stays open (R21.2, R25.3); Compact never changes the Voice state.
            expect(closed).toBe(closedBefore);
            expect(voice.state()).toBe(state);
            expect(lastOutcome).not.toBeNull();
            outcome = lastOutcome!;
            // Never typed into the input that holds dictated text.
            if (pendingFor !== null) expect(outcome.kind === "sent" && outcome.sessionId === pendingFor).toBe(false);
          } else if (action.kind === "press") {
            const state = voice.state();
            recTarget =
              state.kind === "rec" && clock - state.since < 120_000
                ? state.sessionId
                : state.kind === "pending" && clock - state.since < 600_000
                  ? state.sessionId
                  : null;
            const wasRec = state.kind === "rec" && recTarget !== null;
            expectedCmd = recTarget === null ? { name: "voice" } : { name: "enter" };
            lastOutcome = null;
            const closedBefore = closed;
            await (drawerWithVoice.onPress(action.keyId, nav) as Promise<FlowResult> | FlowResult);
            // The drawer stays open after Voice (R25.3).
            expect(closed).toBe(closedBefore);
            expect(lastOutcome).not.toBeNull();
            outcome = lastOutcome!;
            // REC only for the session the `/voice` went to; the stop Enter returns to normal;
            // a refusal keeps the state, except a recording session that has ended.
            const after = voice.state();
            if (outcome.kind === "sent") {
              expect(wasRec ? { ...after, baseline: 0 } : after).toEqual(
                recTarget === null
                  ? { kind: "rec", sessionId: outcome.sessionId, since: clock }
                  : wasRec
                    ? { kind: "pending", sessionId: recTarget, since: clock, baseline: 0 }
                    : { kind: "normal" },
              );
            } else if (recTarget === null) {
              expect(after.kind).toBe("normal");
            } else {
              expect(after.kind).toBe(outcome.reason === "lease-gone" ? "normal" : wasRec ? "rec" : "pending");
            }
          } else {
            expectedCmd = action.cmd;
            outcome = await send.send(action.cmd);
          }
          const made = calls.slice(before);
          expect(made.length).toBeLessThanOrEqual(1);
          const call = made[0];
          if (call === undefined) {
            expect(outcome.kind).toBe("refused");
            continue;
          }
          // Command sends never carry the Interrupt_Key.
          expect(call.kind).toBe("fixed");
          // Only a Fixed_Command, unchanged (R17.1, R17.2).
          expect(isFixedCommand(call.cmd)).toBe(true);
          expect(call.cmd).toEqual(expectedCmd);
          // The Voice stop Enter goes only to the recording session (R18.3).
          if (recTarget !== null) expect(outcome.sessionId).toBe(recTarget);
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
        expect(calls.every((c) => (c.kind === "fixed" ? isFixedCommand(c.cmd) : c.cmd === null))).toBe(true);
        typedAtAll += calls.length;
        interruptsAtAll += calls.filter((c) => c.kind === "interrupt").length;
      }),
      { numRuns: 200, examples: COVERAGE_EXAMPLES },
    );
    // The examples and generators reach the keystroke port, so the property is not vacuous.
    expect(typedAtAll).toBeGreaterThan(0);
    expect(interruptsAtAll).toBeGreaterThan(0);
    // Model cards reach the keystroke port too.
    expect(modelTypedAtAll).toBeGreaterThan(0);
    // Past card presses reach the resume flow.
    expect(pastResumedAtAll).toBeGreaterThan(0);
  });
});
