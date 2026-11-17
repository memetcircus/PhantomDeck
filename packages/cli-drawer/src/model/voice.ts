/**
 * Voice three-press cycle (R18, design "Voice toggle"). Pure, no I/O.
 *
 * Owner-verified on kiro-cli 3.3.0: `/voice` works only on an empty input
 * line. One Enter stops a recording and leaves the dictated text unsent in
 * the input, where `/voice` would be appended to it. So the cycle has three
 * presses: `/voice` (recording), Enter (stop, text stays: `pending`), Enter
 * (the user's own dictated text is submitted, back to normal). `/voice` is
 * never sent while `pending`.
 */
import type { FixedCommand } from "./commands";
/** REC resets to normal after this long without a second press (R18.5). */
export const VOICE_REC_RESET_MS = 120_000;
/** SEND (pending) resets to normal after this long without a press. */
export const VOICE_PENDING_RESET_MS = 600_000;
export type VoiceState =
  | { readonly kind: "normal" }
  | { readonly kind: "rec"; readonly sessionId: string; readonly since: number }
  | {
      readonly kind: "pending";
      readonly sessionId: string;
      readonly since: number;
      /** `turn_start` count of the session when the recording stopped; null when unknown. */
      readonly baseline: number | null;
    };
export type VoiceEvent =
  /** A press and its Send_Guard result. In REC and pending the drawer forces `target` to the cycle's session. `turns` is the session's current `turn_start` count. */
  | { readonly type: "press"; readonly target: string | null; readonly guard: "pass" | "fail"; readonly turns?: number | null }
  /** A watcher poll. */
  | { readonly type: "tick"; readonly now: number }
  /** A Live_CLI_Session ended. */
  | { readonly type: "ended"; readonly sessionId: string }
  /** The `turn_start` count of a session, from a watcher poll. */
  | { readonly type: "turns"; readonly sessionId: string; readonly count: number };
export const VOICE_NORMAL: VoiceState = Object.freeze({ kind: "normal" });
const VOICE_CMD: FixedCommand = Object.freeze({ name: "voice" });
const ENTER_CMD: FixedCommand = Object.freeze({ name: "enter" });
/** True when REC or pending began long enough before `now` to reset. */
function expired(s: VoiceState, now: number): boolean {
  if (s.kind === "rec") return now - s.since >= VOICE_REC_RESET_MS;
  if (s.kind === "pending") return now - s.since >= VOICE_PENDING_RESET_MS;
  return false;
}
/**
 * One step. A step that changes nothing returns the same state object.
 *
 * - `normal` + passing press with a target: send `voice`, go to REC (R18.1).
 * - `rec` + passing press for the recording session: send one `enter`, go to
 *   `pending` (R18.3).
 * - `pending` + passing press for that session: send one `enter` (submits the
 *   user's own dictated text), go to `normal`. Never `voice`.
 * - A failing press, or a press for another session, changes nothing (R18.2, R18.4).
 * - Tick: REC resets after 120 000 ms, pending after 600 000 ms, nothing sent
 *   (R18.5). A press that finds the state expired is a press in `normal`.
 * - `ended` for the cycle's session: `normal` (R18.6).
 * - `turns` above the baseline for the pending session: `normal`, nothing
 *   sent (the user pressed Enter on the keyboard).
 * - Every event yields at most one command (R18.7).
 */
export function voiceStep(s: VoiceState, e: VoiceEvent, now: number): [VoiceState, FixedCommand[]] {
  if (e.type === "tick") return [expired(s, e.now) ? VOICE_NORMAL : s, []];
  if (e.type === "ended") return [s.kind !== "normal" && s.sessionId === e.sessionId ? VOICE_NORMAL : s, []];
  if (e.type === "turns") {
    if (s.kind !== "pending" || s.sessionId !== e.sessionId) return [s, []];
    if (s.baseline === null) return [{ ...s, baseline: e.count }, []];
    return [e.count > s.baseline ? VOICE_NORMAL : s, []];
  }
  const state = expired(s, now) ? VOICE_NORMAL : s;
  if (e.guard !== "pass" || e.target === null) return [state, []];
  if (state.kind === "normal") return [{ kind: "rec", sessionId: e.target, since: now }, [VOICE_CMD]];
  if (e.target !== state.sessionId) return [state, []];
  if (state.kind === "rec") return [{ kind: "pending", sessionId: e.target, since: now, baseline: e.turns ?? null }, [ENTER_CMD]];
  return [VOICE_NORMAL, [ENTER_CMD]];
}
/** The command a press in state `s` at `now` sends when its guard passes: `voice` in normal, `enter` in REC and pending. */
export function voicePressCommand(s: VoiceState, now: number): FixedCommand {
  return s.kind !== "normal" && !expired(s, now) ? ENTER_CMD : VOICE_CMD;
}
