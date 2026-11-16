/**
 * Voice toggle state machine (R18, design "Voice toggle"). Pure, no I/O.
 *
 * Owner-verified on kiro-cli 3.3.0: `/voice` and Enter start recording; the
 * recording does not stop on silence or Escape; one Enter stops it and leaves
 * the text unsent in the input line. So the first press sends `voice`, the
 * second press sends one `enter` to the recording session.
 */
import type { FixedCommand } from "./commands";

/** REC resets to normal after this long without a second press (R18.5). */
export const VOICE_REC_RESET_MS = 120_000;

export type VoiceState =
  | { readonly kind: "normal" }
  | { readonly kind: "rec"; readonly sessionId: string; readonly since: number };

export type VoiceEvent =
  /** A press and its Send_Guard result. In REC the drawer forces `target` to the recording session. */
  | { readonly type: "press"; readonly target: string | null; readonly guard: "pass" | "fail" }
  /** A watcher poll. */
  | { readonly type: "tick"; readonly now: number }
  /** A Live_CLI_Session ended. */
  | { readonly type: "ended"; readonly sessionId: string };

export const VOICE_NORMAL: VoiceState = Object.freeze({ kind: "normal" });

const VOICE_CMD: FixedCommand = Object.freeze({ name: "voice" });
const ENTER_CMD: FixedCommand = Object.freeze({ name: "enter" });

/** True when REC began `VOICE_REC_RESET_MS` or more before `now`. */
function expired(s: VoiceState, now: number): boolean {
  return s.kind === "rec" && now - s.since >= VOICE_REC_RESET_MS;
}

/**
 * One step. A step that changes nothing returns the same state object, so a
 * caller can compare by reference.
 *
 * - `normal` + passing press with a target: send `voice`, go to REC for that
 *   target since `now` (R18.1). A failing press changes nothing (R18.2).
 * - `rec` + passing press for the recording session: send one `enter`, go to
 *   `normal` (R18.3). A failing press, or a press for another session,
 *   changes nothing (R18.4).
 * - `rec` + tick 120 000 ms or more after REC began: `normal`, nothing sent
 *   (R18.5). A press that finds REC expired is handled as a press in `normal`.
 * - `rec` + `ended` for the recording session: `normal` (R18.6).
 * - Every event yields at most one command (R18.7).
 */
export function voiceStep(s: VoiceState, e: VoiceEvent, now: number): [VoiceState, FixedCommand[]] {
  if (e.type === "tick") return [expired(s, e.now) ? VOICE_NORMAL : s, []];
  if (e.type === "ended") return [s.kind === "rec" && s.sessionId === e.sessionId ? VOICE_NORMAL : s, []];
  const state = expired(s, now) ? VOICE_NORMAL : s;
  if (e.guard !== "pass" || e.target === null) return [state, []];
  if (state.kind === "normal") return [{ kind: "rec", sessionId: e.target, since: now }, [VOICE_CMD]];
  if (e.target !== state.sessionId) return [state, []];
  return [VOICE_NORMAL, [ENTER_CMD]];
}

/** The command a press in state `s` at `now` sends when its guard passes: `voice` in normal, `enter` in REC. */
export function voicePressCommand(s: VoiceState, now: number): FixedCommand {
  return s.kind === "rec" && !expired(s, now) ? ENTER_CMD : VOICE_CMD;
}
