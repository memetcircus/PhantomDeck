/**
 * Send target and Send_Guard (design "Send target and Send_Guard", R16, R7.20).
 * Pure functions, no I/O.
 *
 * Every list here holds Live_CLI_Sessions only. A Tangent_Child shares its
 * parent's tty, so it is never a Send_Target and never enters `liveNow`; its
 * parent stands in for it (R7.20).
 */
import { TERMINAL_BUNDLE_IDS, type TerminalApp } from "../mac/scripts";

/** A Live_CLI_Session as the send pipeline sees it. */
export interface LiveView {
  readonly sessionId: string;
  readonly tty: string | null;
  readonly ambiguous: boolean;
  readonly activityMs: number;
  readonly app: TerminalApp | null;
}

/** The frontmost app and its front tab tty (normalized), as `frontTab()` reports them. */
export interface FrontTab {
  readonly bundleId: string | null;
  readonly tty: string | null;
}

export type SendTargetChoice =
  | { readonly kind: "front"; readonly target: LiveView }
  | { readonly kind: "focus"; readonly target: LiveView }
  | { readonly kind: "none" };

export type GuardFailure = "not-terminal" | "wrong-app" | "wrong-tab" | "lease-gone" | "ambiguous" | "no-tty";

export const GUARD_FAILURES: readonly GuardFailure[] = [
  "not-terminal",
  "wrong-app",
  "wrong-tab",
  "lease-gone",
  "ambiguous",
  "no-tty",
];

export function isGuardFailure(value: unknown): value is GuardFailure {
  return typeof value === "string" && (GUARD_FAILURES as readonly string[]).includes(value);
}

/** The Terminal_App with this bundle id, else null. */
export function terminalAppForBundle(bundleId: string | null): TerminalApp | null {
  if (bundleId === TERMINAL_BUNDLE_IDS.iterm2) return "iterm2";
  if (bundleId === TERMINAL_BUNDLE_IDS.terminal) return "terminal";
  return null;
}

/**
 * - The front session (R16.1): the front bundle id is a Terminal_App and its
 *   tty is the tty of exactly one live session, which is not Ambiguous_TTY.
 * - Else the live session with a tty and the newest Activity_Time, ties broken
 *   by the smaller Session_Id; it must be focused first (R16.2).
 * - Else `none` (R16.3).
 */
export function chooseSendTarget(front: FrontTab, live: readonly LiveView[]): SendTargetChoice {
  if (terminalAppForBundle(front.bundleId) !== null && front.tty !== null) {
    const matches = live.filter((s) => s.tty === front.tty);
    if (matches.length === 1 && !matches[0]!.ambiguous) return { kind: "front", target: matches[0]! };
  }
  let best: LiveView | null = null;
  for (const s of live) {
    if (s.tty === null) continue;
    if (
      best === null ||
      s.activityMs > best.activityMs ||
      (s.activityMs === best.activityMs && s.sessionId < best.sessionId)
    ) {
      best = s;
    }
  }
  return best === null ? { kind: "none" } : { kind: "focus", target: best };
}

/**
 * The Send_Target forced to one Live_CLI_Session (the Voice stop step,
 * design "Voice toggle"): `front` when the frontmost Terminal_App shows its
 * tty, else `focus`; `none` when the session is not in `live` any more.
 */
export function forcedSendTarget(front: FrontTab, live: readonly LiveView[], sessionId: string): SendTargetChoice {
  const target = live.find((s) => s.sessionId === sessionId);
  if (target === undefined) return { kind: "none" };
  const shown = terminalAppForBundle(front.bundleId) !== null && target.tty !== null && front.tty === target.tty;
  return shown ? { kind: "front", target } : { kind: "focus", target };
}

export interface GuardInput {
  readonly frontBundleId: string | null;
  readonly frontTty: string | null;
  readonly target: { readonly sessionId: string; readonly tty: string | null; readonly app: TerminalApp | null };
  /** Live_CLI_Sessions re-read immediately before the send. */
  readonly liveNow: readonly { readonly sessionId: string; readonly tty: string | null }[];
}

/**
 * `pass` only if the target has a tty, is still live, shares its tty with no
 * other live session (R16.6), the front bundle id is the Terminal_App that
 * holds the target, and the front tty is the target tty (R16.7). The first
 * failing rule names the reason, in that order.
 */
export function guardDecision(i: GuardInput): "pass" | GuardFailure {
  const { target } = i;
  if (target.tty === null) return "no-tty";
  if (!i.liveNow.some((s) => s.sessionId === target.sessionId)) return "lease-gone";
  if (i.liveNow.some((s) => s.sessionId !== target.sessionId && s.tty === target.tty)) return "ambiguous";
  const frontApp = terminalAppForBundle(i.frontBundleId);
  if (frontApp === null) return "not-terminal";
  if (target.app === null || frontApp !== target.app) return "wrong-app";
  if (i.frontTty !== target.tty) return "wrong-tab";
  return "pass";
}
