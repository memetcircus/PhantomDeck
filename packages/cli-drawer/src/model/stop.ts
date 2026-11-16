/**
 * Hold to stop decision (R32; design "Hold to stop (R32)"). Pure, no I/O.
 *
 * The order of the checks is the order of the stop flow, so a refusal names
 * the first failing step: the card state at the Hold_Threshold, the
 * Stop_Cooldown of the Session_TTY, the focus and the Send_Guard, then the
 * Fresh_Log_Read of the Session_Group.
 */
import type { CardState } from "./card-state";
import type { GuardFailure } from "./guard";
import type { LogState } from "./log-records";

/** Hold_Threshold of the Session_Slot keys (owner value, R32). */
export const HOLD_MS = 1000;
/** Stop_Cooldown per Session_TTY (R32.8). Starts when `sendInterrupt` is called. */
export const STOP_COOLDOWN_MS = 3000;

export type StopRefusal = "not-active" | "cooldown" | "no-open-turn" | "focus-failed" | GuardFailure;

export interface StopDecisionInput {
  /** State of the held slot's card from the snapshot at the Hold_Threshold; null for an empty slot. */
  readonly cardState: CardState | null;
  /** The focus result and `guardDecision` for the card's own Live_CLI_Session, fresh. */
  readonly guard: "pass" | GuardFailure | "focus-failed";
  /** Fresh_Log_Read: the parent first, then its Tangent_Childs. */
  readonly fresh: readonly LogState[];
  /** When the last Interrupt_Key went to this Session_TTY. */
  readonly lastInterruptAt: number | undefined;
  readonly now: number;
}

/** True while an earlier Interrupt_Key to the same tty is less than `STOP_COOLDOWN_MS` old (R32.8). */
export function inCooldown(lastInterruptAt: number | undefined, now: number): boolean {
  return lastInterruptAt !== undefined && now - lastInterruptAt < STOP_COOLDOWN_MS;
}

/** True when at least one member of the Session_Group has an Open_Turn (R32.7). */
export function hasOpenTurn(fresh: readonly LogState[]): boolean {
  return fresh.some((s) => s.lastTurn === "turn_start");
}

/** `send` only for a `working` or `waiting` card out of cooldown, after a passing guard and with an Open_Turn. */
export function stopDecision(i: StopDecisionInput): "send" | StopRefusal {
  if (i.cardState !== "working" && i.cardState !== "waiting") return "not-active";
  if (inCooldown(i.lastInterruptAt, i.now)) return "cooldown";
  if (i.guard !== "pass") return i.guard;
  if (!hasOpenTurn(i.fresh)) return "no-open-turn";
  return "send";
}
