/**
 * Hold to stop (R32; design "Hold to stop (R32)", decision 10).
 *
 * The nine Session_Slot keys use the core hold gesture (X10): `holdMsFor`
 * gives them `HOLD_MS`, so a press acts at key-up.
 *
 * - `onRelease(slot, nav, { held })`: a Short_Press (`held` false), or a hold
 *   that `onHold` did not consume, runs the card press flow of the slot (live
 *   card focus, past card resume, empty slot `ignored`; a hold on a past
 *   card is never consumed, so it acts as a Short_Press). A
 *   consumed hold returns `ignored`. The drawer stays open (R32.1, R32.14).
 * - `onHold(slot, nav)`: reads the slot's card from the snapshot with
 *   `fillSlots`. A card that is not a live `working` or `waiting` card is not
 *   consumed, so its key-up runs the Short_Press (R32.12). Else the hold is
 *   consumed (before any await) and the stop flow runs for the card's own
 *   Live_CLI_Session, never the Front_Tab choice and never a Tangent_Child
 *   (R32.3, R7.20):
 *   1. Stop_Cooldown of the tty (R32.8).
 *   2. Ambiguous or missing tty (R12.2, R12.3).
 *   3. Focus the card's tab (fresh `running()`, the cached app first, then the
 *      other running app) and the 150 ms settle delay (R32.2).
 *   4. Fresh lease scan and liveness, fresh `frontTab()`, `guardDecision`
 *      with the card's session as the target (R32.4, R32.5).
 *   5. Fresh_Log_Read of the parent and every Tangent_Child (R32.6, R32.7).
 *   6. `lastInterruptAt[tty] = now`, then one `sendInterrupt` (R32.9), which
 *      repeats the frontmost and tty check inside its own script.
 *   7. `sent`: the Stopped_Flash on the slot, result `ignored` (R32.10).
 *   Every refusal plays no flash and returns `alert` (R32.11). Guard,
 *   ambiguous, focus and permission refusals also notify with the existing
 *   texts; `cooldown` and `no-open-turn` do not notify.
 *
 * The final gate before the keystroke is `stopDecision` over the fresh
 * values, so two holds that overlap on one tty still send at most one
 * Ctrl+C within the cooldown. Logs name the keystroke only `interrupt` and
 * carry no tty and no session data above debug (R28.3, R28.4).
 */
import type { DrawerNav, FlowResult, HoldReleaseInfo } from "@phantomdeck/core";
import type { KeystrokePort } from "../mac/keystroke-port";
import { OsaPortError } from "../mac/osascript";
import { TERMINAL_BUNDLE_IDS, type TerminalApp } from "../mac/scripts";
import type { TerminalPort } from "../mac/terminal-port";
import { type GuardFailure, guardDecision } from "../model/guard";
import type { LogState } from "../model/log-records";
import { fillSlots } from "../model/order";
import { HOLD_MS, inCooldown, STOP_COOLDOWN_MS, type StopRefusal, stopDecision } from "../model/stop";
import { type CardPressFlow, focusOrder } from "./card-press";
import { FOCUS_SETTLE_MS, type FreshLive, guardNotice } from "./cli-drawer";
import { SLOT_KEY_IDS } from "./layout";
import type { CliLog } from "./logging";
import { type CliNotice, type CliNotify, notifyCli } from "./notifications";
import type { CliSnapshot, LiveSession } from "./watcher";

const IGNORED: FlowResult = { feedback: "ignored" };
const ALERT: FlowResult = { feedback: "alert" };

/** What a hold did: `sent`, or the first failing step. */
export type HoldStopOutcome =
  | { readonly kind: "not-consumed" }
  | { readonly kind: "sent"; readonly sessionId: string }
  | { readonly kind: "refused"; readonly reason: StopRefusal | "permission" | "failed" };

export interface HoldStopDeps {
  /** The watcher snapshot the slots are drawn from. */
  snapshot: () => CliSnapshot;
  terminal: Pick<TerminalPort, "frontTab" | "running" | "focusTty">;
  keystroke: Pick<KeystrokePort, "sendInterrupt">;
  /** Fresh lease scan and liveness of the Live_CLI_Sessions (R16.4). */
  liveNow: FreshLive;
  /**
   * Fresh_Log_Read (R32.6): the `messages.jsonl` states of the session and of
   * each Tangent_Child, the parent first, through `LogTracker.refresh`.
   */
  freshLogs: (session: LiveSession) => Promise<readonly LogState[]>;
  /** The Short_Press flow of the slots (task 2.22). */
  shortPress: CardPressFlow;
  /** Starts the Stopped_Flash on a slot key (`SlotView.flash`). */
  flash: (keyId: string) => void;
  delay: (ms: number) => Promise<void>;
  now: () => number;
  notify: CliNotify;
  log: CliLog;
}

export interface HoldStopFlow {
  /** `HOLD_MS` for the Session_Slot keys, else undefined. */
  holdMsFor(keyId: string): number | undefined;
  onHold(keyId: string, nav: DrawerNav): Promise<FlowResult>;
  onRelease(keyId: string, nav: DrawerNav, info: HoldReleaseInfo): Promise<FlowResult>;
  /** The outcome of the last `onHold`, for tests and the logger. */
  lastOutcome(): HoldStopOutcome | null;
}

const slotIndex = new Map(SLOT_KEY_IDS.map((id, i) => [id, i]));

/** `HOLD_MS` for `cli.slot-1` to `cli.slot-9`, undefined for every other key (decision 10). */
export function slotHoldMs(keyId: string): number | undefined {
  return slotIndex.has(keyId) ? HOLD_MS : undefined;
}

class Refused extends Error {
  constructor(readonly reason: StopRefusal | "permission" | "failed") {
    super("stop refused");
  }
}

function permissionOf(error: unknown): CliNotice | null {
  if (error instanceof OsaPortError && error.failure.kind === "permission") {
    return { kind: "permission", permission: error.failure.permission, app: error.failure.app };
  }
  return null;
}

export function createHoldStopFlow(deps: HoldStopDeps): HoldStopFlow {
  const { terminal, log } = deps;
  /** Last Interrupt_Key per normalized tty; pruned on each use. */
  const lastInterruptAt = new Map<string, number>();
  /** Per slot: whether the `onHold` of the current key-down consumed the hold. */
  const consumed = new Map<string, boolean>();
  let last: HoldStopOutcome | null = null;

  const prune = (now: number): void => {
    for (const [tty, at] of lastInterruptAt) if (now - at >= STOP_COOLDOWN_MS) lastInterruptAt.delete(tty);
  };

  const refuse = async (reason: StopRefusal | "permission" | "failed", notice: CliNotice | null): Promise<never> => {
    log.info(`cli interrupt refused (${reason})`);
    if (notice !== null) await notifyCli(deps.notify, notice);
    throw new Refused(reason);
  };

  /** Focus the card's tab: the cached app first, then the other running app (R32.2, R12.1). */
  async function focus(session: LiveSession, tty: string): Promise<TerminalApp> {
    let running: ReadonlySet<TerminalApp>;
    try {
      running = await terminal.running();
    } catch {
      running = new Set();
    }
    for (const app of focusOrder(session.app, running)) {
      try {
        if ((await terminal.focusTty(app, tty)) === "focused") return app;
      } catch (error) {
        const notice = permissionOf(error);
        if (notice !== null) return refuse("permission", notice);
        log.warn(`cli interrupt: focus failed in ${app}`);
      }
    }
    return refuse("focus-failed", { kind: "tabNotFound" });
  }

  async function stop(keyId: string, session: LiveSession): Promise<HoldStopOutcome> {
    const state = session.state;
    const tty = session.tty;
    // 1. Stop_Cooldown of this tty (R32.8).
    prune(deps.now());
    if (tty !== null && inCooldown(lastInterruptAt.get(tty), deps.now())) await refuse("cooldown", null);
    // 2. Ambiguous or missing tty: no focus (R12.2, R12.3).
    if (session.ambiguous) await refuse("ambiguous", guardNotice("ambiguous"));
    if (tty === null) return refuse("no-tty", guardNotice("no-tty"));
    // 3. Focus and settle (R32.2).
    const app = await focus(session, tty);
    await deps.delay(FOCUS_SETTLE_MS);
    // 4. Fresh lease check, fresh front tab, Send_Guard for the card's own session (R32.3, R32.4).
    const liveNow = await deps.liveNow();
    let front: { bundleId: string | null; tty: string | null };
    try {
      front = await terminal.frontTab();
    } catch (error) {
      const notice = permissionOf(error);
      if (notice !== null) await refuse("permission", notice);
      log.warn("cli interrupt: front tab read failed");
      front = { bundleId: null, tty: null };
    }
    const guard: "pass" | GuardFailure = guardDecision({
      frontBundleId: front.bundleId,
      frontTty: front.tty,
      target: { sessionId: session.sessionId, tty, app },
      liveNow,
    });
    if (guard !== "pass") await refuse(guard, guardNotice(guard));
    // 5. Fresh_Log_Read of the Session_Group (R32.6, R32.7).
    let fresh: readonly LogState[];
    try {
      fresh = await deps.freshLogs(session);
    } catch {
      fresh = [];
    }
    // 6. The final gate over the fresh values, then one Ctrl+C (R32.9).
    const now = deps.now();
    prune(now);
    const decision = stopDecision({ cardState: state, guard, fresh, lastInterruptAt: lastInterruptAt.get(tty), now });
    if (decision !== "send") await refuse(decision, null);
    lastInterruptAt.set(tty, now);
    let result: "sent" | GuardFailure;
    try {
      result = await deps.keystroke.sendInterrupt({ bundleId: TERMINAL_BUNDLE_IDS[app], tty });
    } catch (error) {
      const notice = permissionOf(error);
      if (notice !== null) return refuse("permission", notice);
      log.warn("cli interrupt failed");
      return refuse("failed", null);
    }
    if (result !== "sent") return refuse(result, guardNotice(result));
    log.info("cli interrupt sent");
    log.debug("cli interrupt: sent", { sessionId: session.sessionId });
    // 7. The Stopped_Flash is the only feedback (R32.10).
    deps.flash(keyId);
    return { kind: "sent", sessionId: session.sessionId };
  }

  return {
    holdMsFor: slotHoldMs,
    async onHold(keyId) {
      const i = slotIndex.get(keyId);
      if (i === undefined) return IGNORED;
      consumed.set(keyId, false);
      const snapshot = deps.snapshot();
      const card = fillSlots<unknown>([...snapshot.live, ...snapshot.past])[i] ?? null;
      const session = card === null ? undefined : snapshot.live.find((s) => s === card);
      if (session === undefined || (session.state !== "working" && session.state !== "waiting")) {
        last = { kind: "not-consumed" };
        return IGNORED;
      }
      consumed.set(keyId, true);
      try {
        last = await stop(keyId, session);
        return IGNORED;
      } catch (error) {
        last = { kind: "refused", reason: error instanceof Refused ? error.reason : "failed" };
        if (!(error instanceof Refused)) log.warn("cli interrupt: unexpected failure");
        return ALERT;
      }
    },
    async onRelease(keyId, nav, info) {
      if (!slotIndex.has(keyId)) return IGNORED;
      const wasConsumed = info.held && consumed.get(keyId) === true;
      consumed.delete(keyId);
      if (wasConsumed) return IGNORED;
      return deps.shortPress.press(keyId, nav);
    },
    lastOutcome: () => last,
  };
}
