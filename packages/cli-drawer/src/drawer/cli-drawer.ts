import type { DrawerContribution, DrawerNav, FlowResult, HoldReleaseInfo } from "@phantomdeck/core";
import type { LeaseReader, PidLiveness } from "../io/lease-reader";
import type { KeystrokePort } from "../mac/keystroke-port";
import { OsaPortError } from "../mac/osascript";
import { TERMINAL_BUNDLE_IDS, type TerminalApp } from "../mac/scripts";
import type { TerminalPort } from "../mac/terminal-port";
import type { FixedCommand } from "../model/commands";
import {
  chooseSendTarget,
  forcedSendTarget,
  type FrontTab,
  type GuardFailure,
  guardDecision,
  type LiveView,
  terminalAppForBundle,
} from "../model/guard";
import { CLI_DRAWER, CLI_DRAWER_PAGE, CLI_KEY, MODEL_SUB, MODEL_SUB_PAGE, SLOT_KEY_IDS } from "./layout";
import type { ModelDrawer } from "./model-drawer";
import { focusOrder, type CardPressFlow } from "./card-press";
import type { CliLog } from "./logging";
import type { NewSessionFlow } from "./new-session";
import { type CliNotice, type CliNotify, notifyCli } from "./notifications";
import { EMPTY_SLOT_IMAGE, type SlotView } from "./slot-view";
import type { VoiceKey } from "./voice-key";
import type { TangentKey } from "./tangent-key";
import type { HoldStopFlow } from "./hold-stop";
import { HOLD_MS } from "../model/stop";
import type { CliSnapshot } from "./watcher";
import type { ApprovalPulse } from "./approval-pulse";

const IGNORED: FlowResult = { feedback: "ignored" };
const OK: FlowResult = { feedback: "ok" };
const ALERT: FlowResult = { feedback: "alert" };
const slotIds = new Set(SLOT_KEY_IDS);
const COMPACT_CMD: FixedCommand = Object.freeze({ name: "compact" });

/** Settle delay after a focus call, before the Send_Guard reads the front tab (design "Resolved values"). */
export const FOCUS_SETTLE_MS = 150;

/** Why a send typed nothing. */
export type SendRefusal =
  /** No Live_CLI_Session with a Session_TTY (R16.3). */
  | "no-session"
  /** Another send of this pipeline is still running. */
  | "busy"
  /** The target's tab was not found in any running Terminal_App. */
  | "tab-not-found"
  /** A macOS permission is missing (R17.5). */
  | "permission"
  /** osascript failed for another reason (timeout, bad output). */
  | "failed"
  /** Dictated text waits in the Send_Target's input (Voice `pending`); a slash command would be appended to it. */
  | "dictation-pending"
  | GuardFailure;

export type SendOutcome =
  | { readonly kind: "sent"; readonly sessionId: string }
  | { readonly kind: "refused"; readonly reason: SendRefusal; readonly sessionId: string | null };

/** The key feedback for a send outcome: `ok` when sent, nothing for `busy`, else `alert` (`showAlert`). */
export function sendFeedback(outcome: SendOutcome): FlowResult {
  if (outcome.kind === "sent") return OK;
  return outcome.reason === "busy" ? IGNORED : ALERT;
}

/** Live_CLI_Sessions re-read right before the send: a fresh lease scan and liveness (R16.4). */
export type FreshLive = () => Promise<readonly { readonly sessionId: string; readonly tty: string | null }[]>;

export interface SendPipelineDeps {
  /** The watcher snapshot; its live list holds Live_CLI_Sessions only (R7.20). */
  snapshot: () => CliSnapshot;
  terminal: Pick<TerminalPort, "frontTab" | "running" | "focusTty">;
  /** Only `sendFixed`: the pipeline cannot send the Interrupt_Key (R32.9, Property 10). */
  keystroke: Pick<KeystrokePort, "sendFixed">;
  liveNow: FreshLive;
  /** Resolves after `ms`; the injected timer in the plugin. */
  delay: (ms: number) => Promise<void>;
  notify: CliNotify;
  log: CliLog;
}

export interface SendOptions {
  /**
   * Force the Send_Target to this Live_CLI_Session (the Voice stop step goes
   * to the recording session, design "Voice toggle"). Its tab is focused when
   * it is not the Front_Tab. A session that is no longer live refuses
   * `lease-gone`.
   */
  readonly target?: string;
  /**
   * The session whose input line holds dictated text (Voice `pending`), or
   * null. Read once the Send_Target is chosen: when it is that session the
   * send refuses `dictation-pending` before any focus or typing, because a
   * slash command only works on an empty input line.
   */
  readonly dictationPending?: () => string | null;
}

export interface SendPipeline {
  /** Choose the Send_Target, run the Send_Guard and type one Fixed_Command (R16, R17). */
  send(cmd: FixedCommand, options?: SendOptions): Promise<SendOutcome>;
  /** The Session_Id of the last send that passed, or null. The Tangent key's display target reads it (R22.2). */
  lastSent?(): string | null;
}

/** The notice for a GuardFailure (design "Notifications"). */
export function guardNotice(failure: GuardFailure): CliNotice {
  switch (failure) {
    case "lease-gone":
      return { kind: "sessionEnded" };
    case "ambiguous":
      return { kind: "ambiguousTty" };
    case "no-tty":
      return { kind: "tabNotFound" };
    default:
      return { kind: "guardFailed" };
  }
}

/** A permission failure, else null. */
function permissionOf(error: unknown): CliNotice | null {
  if (error instanceof OsaPortError && error.failure.kind === "permission") {
    return { kind: "permission", permission: error.failure.permission, app: error.failure.app };
  }
  return null;
}

class Refused extends Error {
  constructor(readonly outcome: SendOutcome) {
    super("send refused");
  }
}

/**
 * The command send pipeline (design "Send target and Send_Guard", R16.1 to
 * R16.7, R17.5): `frontTab`, `chooseSendTarget`, optional `focusTty` plus the
 * 150 ms settle, a fresh lease scan and liveness, a fresh `frontTab`,
 * `guardDecision`, then `sendFixed`, which re-checks inside its own script.
 * Every failure types nothing and shows a notification, except `busy` and an
 * osascript failure that is not a permission error (no fixed text exists for
 * it; it logs a warning and shows `alert`). The Send_Target is always a
 * Live_CLI_Session: a Tangent_Child is never one (R7.20).
 * Logs carry the command name and the reason only (R28.3, R28.4).
 */
export function createSendPipeline(deps: SendPipelineDeps): SendPipeline {
  const { terminal, log } = deps;
  let busy = false;
  let lastSent: string | null = null;

  const refuse = async (
    cmd: FixedCommand,
    reason: SendRefusal,
    sessionId: string | null,
    notice: CliNotice | null,
  ): Promise<never> => {
    log.command(`cli send refused (${reason})`, cmd, reason === "failed" ? "warn" : "info");
    if (notice !== null) await notifyCli(deps.notify, notice);
    throw new Refused({ kind: "refused", reason, sessionId });
  };

  /** `frontTab()`; a permission error refuses, any other failure reads as no front tab. */
  async function front(cmd: FixedCommand, sessionId: string | null): Promise<FrontTab> {
    try {
      return await terminal.frontTab();
    } catch (error) {
      const notice = permissionOf(error);
      if (notice !== null) return refuse(cmd, "permission", sessionId, notice);
      log.warn("cli send: front tab read failed");
      return { bundleId: null, tty: null };
    }
  }

  /** Focus the target's tab: the cached app first, then the other running app (R16.2, R12.1). */
  async function focus(cmd: FixedCommand, target: LiveView, tty: string): Promise<TerminalApp> {
    let running: ReadonlySet<TerminalApp>;
    try {
      running = await terminal.running();
    } catch {
      running = new Set();
    }
    for (const app of focusOrder(target.app, running)) {
      try {
        if ((await terminal.focusTty(app, tty)) === "focused") return app;
      } catch (error) {
        const notice = permissionOf(error);
        if (notice !== null) return refuse(cmd, "permission", target.sessionId, notice);
        log.warn(`cli send: focus failed in ${app}`);
      }
    }
    return refuse(cmd, "tab-not-found", target.sessionId, { kind: "tabNotFound" });
  }

  async function run(cmd: FixedCommand, options: SendOptions): Promise<SendOutcome> {
    const live: LiveView[] = deps.snapshot().live.map((s) => ({
      sessionId: s.sessionId,
      tty: s.tty,
      ambiguous: s.ambiguous,
      activityMs: s.activityMs,
      app: s.app,
    }));
    const first = await front(cmd, null);
    const forced = options.target;
    const choice = forced === undefined ? chooseSendTarget(first, live) : forcedSendTarget(first, live, forced);
    if (choice.kind === "none") {
      if (forced !== undefined) return refuse(cmd, "lease-gone", forced, guardNotice("lease-gone"));
      return refuse(cmd, "no-session", null, { kind: "noSession" });
    }
    const target = choice.target;
    const tty = target.tty;
    if (tty === null) return refuse(cmd, "no-tty", target.sessionId, guardNotice("no-tty"));
    // An Ambiguous_TTY is never focused or typed into (R16.6, R12.2).
    if (target.ambiguous) return refuse(cmd, "ambiguous", target.sessionId, guardNotice("ambiguous"));
    if (options.dictationPending?.() === target.sessionId) {
      return refuse(cmd, "dictation-pending", target.sessionId, { kind: "dictationPending" });
    }

    let app: TerminalApp | null;
    if (choice.kind === "front") {
      app = terminalAppForBundle(first.bundleId);
    } else {
      app = await focus(cmd, target, tty);
      await deps.delay(FOCUS_SETTLE_MS);
    }

    const liveNow = await deps.liveNow();
    const fresh = await front(cmd, target.sessionId);
    const decision = guardDecision({
      frontBundleId: fresh.bundleId,
      frontTty: fresh.tty,
      target: { sessionId: target.sessionId, tty, app },
      liveNow,
    });
    if (decision !== "pass") return refuse(cmd, decision, target.sessionId, guardNotice(decision));
    // `pass` implies a Terminal_App, so `app` is set.
    const bundleId = TERMINAL_BUNDLE_IDS[app!];

    let result: "sent" | GuardFailure;
    try {
      result = await deps.keystroke.sendFixed(cmd, { bundleId, tty });
    } catch (error) {
      const notice = permissionOf(error);
      if (notice !== null) return refuse(cmd, "permission", target.sessionId, notice);
      return refuse(cmd, "failed", target.sessionId, null);
    }
    if (result !== "sent") return refuse(cmd, result, target.sessionId, guardNotice(result));
    log.command("cli send", cmd);
    log.debug("cli send: sent", { sessionId: target.sessionId });
    lastSent = target.sessionId;
    return { kind: "sent", sessionId: target.sessionId };
  }

  return {
    lastSent: () => lastSent,
    async send(cmd, options = {}) {
      if (busy) {
        log.command("cli send refused (busy)", cmd, "debug");
        return { kind: "refused", reason: "busy", sessionId: null };
      }
      busy = true;
      try {
        return await run(cmd, options);
      } catch (error) {
        if (error instanceof Refused) return error.outcome;
        log.warn("cli send: unexpected failure");
        return { kind: "refused", reason: "failed", sessionId: null };
      } finally {
        busy = false;
      }
    },
  };
}

/**
 * The pipeline's fresh live check: a lease scan with liveness, then a
 * `process.kill(pid, 0)` of each pid now, kept only for the Live_CLI_Sessions
 * of the snapshot with the same pid. Tangent_Childs are not in the snapshot's
 * live list, so they never enter the result (R7.20). The ttys come from the
 * snapshot: a live pid keeps its tty.
 */
export function createFreshLive(leases: LeaseReader, snapshot: () => CliSnapshot, isAlive: PidLiveness): FreshLive {
  return async () => {
    const scanned = await leases.scan();
    const pids = new Map(scanned.map((l) => [l.sessionId, l.pid]));
    return snapshot()
      .live.filter((s) => pids.get(s.sessionId) === s.pid && isAlive(s.pid))
      .map((s) => ({ sessionId: s.sessionId, tty: s.tty }));
  };
}

export interface CliDrawerHandlers {
  /** New Session flow (task 1.27). Without it the key is ignored. */
  newSession?: NewSessionFlow;
  /** Drawer visibility for the watcher (R26.1, R26.2): true on show, false on hide. */
  onDrawerOpen?: (open: boolean) => void;
  /** Session cards on the slots (task 2.20). Without it every slot is an empty tile. */
  slots?: SlotView;
  /**
   * Live card press (task 2.22), run at key-up as the Short_Press (R32.1).
   * Without it every slot press is ignored.
   */
  cardPress?: CardPressFlow;
  /**
   * Hold to stop on the slots (task 4.5). Without it a hold is never consumed,
   * so every slot key-up runs the card press.
   */
  holdStop?: HoldStopFlow;
  /**
   * The command send pipeline (task 4.1). The command keys use it from their
   * own tasks (Voice 4.2, Compact 5.1, Tangent 6.1, Model 7.2). Without it
   * Compact is ignored.
   */
  send?: SendPipeline;
  /** The Voice key over the send pipeline (task 4.2). Without it the key is ignored. */
  voice?: VoiceKey;
  /** The Tangent key over the send pipeline (task 6.1). Without it the key is ignored. */
  tangent?: TangentKey;
  /**
   * The Model key and the Model_Drawer sub-page (task 7.2). Without it the
   * Model key is ignored and the sub-page keys show their placeholders.
   */
  model?: ModelDrawer;
  /**
   * The Approval_Pulse on the home opener (task 8.2, R23). Without it the
   * opener shows its art only.
   */
  pulse?: Pick<ApprovalPulse, "onOpenerShow" | "onOpenerHide">;
}

/**
 * The Kiro_CLI_Drawer contribution. New Session runs its flow and keeps the
 * drawer open; Voice toggles `/voice` and keeps the drawer open (task 4.2);
 * Compact sends `/compact` and keeps the drawer open (task 5.1); Tangent
 * sends `/tangent`, flips the session's tangent flag and keeps the drawer
 * open (task 6.1); Model opens the `model` sub-page, whose cards send
 * `/model <id>` and return to the drawer page (task 7.2). The
 * Session_Slots show the watcher's cards and use the core hold gesture
 * (decision 10): a Short_Press acts at key-up and focuses the card's tab
 * (task 2.22), a hold of `HOLD_MS` on a `working` or `waiting` card stops its
 * turn (task 4.5). The drawer stays open after both.
 */
export function createCliDrawer(handlers: CliDrawerHandlers = {}): DrawerContribution {
  const { slots, voice, tangent, model, pulse } = handlers;
  /** The session with dictated text waiting in its input (Voice `pending`), else null. */
  const pendingSession = (): string | null => {
    const s = voice?.state();
    return s?.kind === "pending" ? s.sessionId : null;
  };
  /**
   * Compact (R21.1, R21.2, R25.3): `/compact` and one Enter through the send
   * pipeline, no confirmation, the drawer stays open. Refused with a
   * notification when the target's input holds dictated text.
   */
  const pressCompact = async (send: SendPipeline): Promise<FlowResult> =>
    sendFeedback(await send.send(COMPACT_CMD, { dictationPending: pendingSession }));
  return {
    drawer: CLI_DRAWER,
    page: CLI_DRAWER_PAGE,
    subPages: { [MODEL_SUB]: MODEL_SUB_PAGE },
    onPress(keyId: string, nav: DrawerNav): Promise<FlowResult> | FlowResult {
      if (keyId === CLI_KEY.newSession && handlers.newSession !== undefined) return handlers.newSession.press();
      if (keyId === CLI_KEY.voice && voice !== undefined) return voice.press();
      if (keyId === CLI_KEY.compact && handlers.send !== undefined) return pressCompact(handlers.send);
      // Tangent is a slash command too: refused while dictated text waits in the target's input.
      if (keyId === CLI_KEY.tangent && tangent !== undefined) return tangent.press({ dictationPending: pendingSession });
      if (keyId === CLI_KEY.model && model !== undefined) return model.open(nav);
      // Model cards send `/model <id>`, a slash command: refused while dictated text waits too.
      if (model?.handles(keyId) === true) return model.press(keyId, nav, { dictationPending: pendingSession });
      // Slots have a hold threshold, so the core never calls onPress for them.
      return IGNORED;
    },
    holdMsFor(keyId: string): number | undefined {
      return slotIds.has(keyId) ? HOLD_MS : undefined;
    },
    onHold(keyId: string, nav: DrawerNav): Promise<FlowResult> | FlowResult {
      if (!slotIds.has(keyId) || handlers.holdStop === undefined) return IGNORED;
      return handlers.holdStop.onHold(keyId, nav);
    },
    onRelease(keyId: string, nav: DrawerNav, info: HoldReleaseInfo): Promise<FlowResult> | FlowResult {
      if (!slotIds.has(keyId)) return IGNORED;
      if (handlers.holdStop !== undefined) return handlers.holdStop.onRelease(keyId, nav, info);
      return handlers.cardPress === undefined ? IGNORED : handlers.cardPress.press(keyId, nav);
    },
    imageFor(keyId: string): string | undefined {
      // Slots draw their card or the empty tile; Voice draws REC while recording;
      // every other key falls through to its art or placeholder.
      if (keyId === CLI_KEY.voice) return voice?.imageFor();
      if (keyId === CLI_KEY.tangent) return tangent?.imageFor();
      if (model?.handles(keyId) === true) return model.imageFor(keyId);
      if (!slotIds.has(keyId)) return undefined;
      return slots === undefined ? EMPTY_SLOT_IMAGE : slots.imageFor(keyId);
    },
    onShow(view, surface): void {
      if (view.sub === MODEL_SUB) {
        model?.show(surface);
        handlers.onDrawerOpen?.(true);
        return;
      }
      slots?.show(surface);
      voice?.show(surface);
      tangent?.show(surface);
      handlers.onDrawerOpen?.(true);
    },
    onHide(): void {
      // Every key animation stops here, before the core restores the parent Screen (R22.11).
      tangent?.hide();
      model?.hide();
      slots?.hide();
      voice?.hide();
      handlers.onDrawerOpen?.(false);
    },
    ...(pulse === undefined
      ? {}
      : {
          onOpenerShow: (surface) => pulse.onOpenerShow(surface),
          onOpenerHide: () => pulse.onOpenerHide(),
        }),
  };
}
