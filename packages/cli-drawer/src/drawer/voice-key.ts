/**
 * The Kiro_CLI_Drawer Voice key (R18, R8.5, R25.3; design "Voice toggle").
 *
 * - The first press sends `/voice` and Enter through the send pipeline and,
 *   when the Send_Guard passes, shows `REC` for the session it went to.
 * - The second press sends one Enter to the recording session (the pipeline
 *   target is forced to it, its tab is focused when it is not in front). The
 *   transcribed text stays unsent; the user sends it with their own Enter.
 * - A refused send keeps the state (R18.2, R18.4). A `lease-gone` refusal is
 *   the recording session ending (design "Error handling").
 * - Watcher polls deliver ticks (the 120 000 ms reset, R18.5) and the ended
 *   sessions (R18.6), also while the drawer is closed.
 * - The drawer stays open: no press calls `nav.close()` (R25.3).
 *
 * Separate from the core home Voice key; no macOS Dictation (R18.8).
 * Logs come from the send pipeline and name only the command (R28.4).
 */
import type { FlowResult, KeySurface } from "@phantomdeck/core";
import { type VoiceEvent, type VoiceState, VOICE_NORMAL, voicePressCommand, voiceStep } from "../model/voice";
import { type SendPipeline, sendFeedback } from "./cli-drawer";
import { CLI_KEY } from "./layout";
import type { CliWatcherChange } from "./watcher";

/** The watcher part the Voice key reads. */
export interface VoiceWatcher {
  subscribe(listener: (change: CliWatcherChange) => void): () => void;
  subscribePolls(listener: () => void): () => void;
}

export interface VoiceKeyOptions {
  send: SendPipeline;
  now: () => number;
  /** Without it the key resets only on presses. */
  watcher?: VoiceWatcher;
  /** The `REC` image (data URI). */
  recImage: () => string;
  /** The normal image (data URI) the key gets back while the drawer is shown. */
  normalImage: () => string;
}

export interface VoiceKey {
  press(): Promise<FlowResult>;
  /** The `REC` image while recording, else undefined so the core draws the `voice` art. */
  imageFor(): string | undefined;
  show(surface: KeySurface): void;
  hide(): void;
  state(): VoiceState;
  /** Drop the watcher subscriptions. */
  dispose(): void;
}

const IGNORED: FlowResult = { feedback: "ignored" };

export function createVoiceKey(opts: VoiceKeyOptions): VoiceKey {
  let state: VoiceState = VOICE_NORMAL;
  let surface: KeySurface | null = null;
  let pressing = false;

  function draw(): void {
    const target = surface;
    if (target === null || !target.isLive()) return;
    target.setImage(CLI_KEY.voice, state.kind === "rec" ? opts.recImage() : opts.normalImage());
  }

  function apply(e: VoiceEvent, now: number): void {
    const [next] = voiceStep(state, e, now);
    if (next === state) return;
    const redraw = next.kind !== state.kind;
    state = next;
    if (redraw) draw();
  }

  const unsubscribes: (() => void)[] = [];
  if (opts.watcher !== undefined) {
    unsubscribes.push(
      opts.watcher.subscribe((change) => {
        for (const sessionId of change.ended) apply({ type: "ended", sessionId }, opts.now());
      }),
      opts.watcher.subscribePolls(() => {
        const now = opts.now();
        apply({ type: "tick", now }, now);
      }),
    );
  }

  return {
    async press() {
      if (pressing) return IGNORED;
      pressing = true;
      try {
        const now = opts.now();
        apply({ type: "tick", now }, now);
        const start = state;
        const cmd = voicePressCommand(start, now);
        const outcome = await opts.send.send(cmd, start.kind === "rec" ? { target: start.sessionId } : {});
        if (outcome.kind === "refused" && outcome.reason === "busy") return IGNORED;
        // A tick or a session end while the send ran already decided the state.
        if (state === start) {
          const target = start.kind === "rec" ? start.sessionId : outcome.sessionId;
          apply({ type: "press", target, guard: outcome.kind === "sent" ? "pass" : "fail" }, now);
          if (outcome.kind === "refused" && outcome.reason === "lease-gone" && target !== null) {
            apply({ type: "ended", sessionId: target }, now);
          }
        }
        return sendFeedback(outcome);
      } finally {
        pressing = false;
      }
    },
    imageFor() {
      return state.kind === "rec" ? opts.recImage() : undefined;
    },
    show(next) {
      surface = next;
      // The core drew `imageFor` already; nothing to write here.
    },
    hide() {
      surface = null;
    },
    state: () => state,
    dispose() {
      for (const u of unsubscribes.splice(0)) u();
    },
  };
}
