/**
 * The Kiro_CLI_Drawer Tangent key (R22, R7.20, R8.5, R25.3; design "Tangent
 * toggle").
 *
 * - A press sends `/tangent` and Enter through the send pipeline. The flag of
 *   the session it went to flips only when the send passes (R22.1, R22.3).
 *   A Tangent_Child is never a Send_Target; the pipeline's live list holds
 *   Live_CLI_Sessions only (R7.20).
 * - Like `/voice` and `/compact`, `/tangent` works only on an empty input
 *   line: while the Voice key holds dictated text for the Send_Target the
 *   pipeline refuses `dictation-pending` (the drawer passes the check in).
 * - Every watcher change: ended sessions lose their flag (R22.4), new
 *   sessions get their baseline (`seen`), then the poll's `turnStart` events
 *   from the parent's and each child's `lastTurnStartAt` correct the flag
 *   (R22.5).
 * - The key shows the view of the display target (the last Send_Target if
 *   live, else the newest live session with a tty): `TANGENT` from the flag
 *   and the blink or the strip from the Tangent_Child files (R22.2, R22.7 to
 *   R22.10). While the drawer is shown the key plays through the
 *   `KeySurface` and the animation is replaced when the view changes. `hide`
 *   stops it and drops the surface, so no Tangent image is written after the
 *   drawer closes (R22.11).
 * - The drawer stays open: no press calls `nav.close()` (R25.3).
 *
 * Logs come from the send pipeline and name only the command (R28.4).
 */
import type { FlowResult, KeySurface } from "@phantomdeck/core";
import type { FixedCommand } from "../model/commands";
import {
  applyTurnStarts,
  displayTarget,
  EMPTY_TANGENT_FLAGS,
  type TangentFlags,
  type TangentKeyView,
  tangentKeyView,
  tangentStep,
  turnStartEvents,
} from "../model/tangent";
import { type SendOptions, type SendPipeline, sendFeedback } from "./cli-drawer";
import { CLI_KEY } from "./layout";
import { CARD_TICK_MS } from "./slot-view";
import type { CliSnapshot, CliWatcherChange } from "./watcher";

const TANGENT_CMD: FixedCommand = Object.freeze({ name: "tangent" });
const IGNORED: FlowResult = { feedback: "ignored" };

/** The watcher part the Tangent key reads. */
export interface TangentWatcher {
  snapshot(): CliSnapshot;
  subscribe(listener: (change: CliWatcherChange) => void): () => void;
}

export interface TangentKeyOptions {
  send: SendPipeline;
  now: () => number;
  watcher: TangentWatcher;
  /** Frames (data URIs) of a view, one per tick; cached by the caller. */
  frames: (view: TangentKeyView) => readonly string[];
  intervalMs?: number;
}

export interface TangentKey {
  /** Send `/tangent`; `dictationPending` comes from the Voice key. */
  press(options?: Pick<SendOptions, "dictationPending">): Promise<FlowResult>;
  /** The resting frame while the view differs from the plain art, else undefined so the core draws the `tanjent` art. */
  imageFor(): string | undefined;
  show(surface: KeySurface): void;
  hide(): void;
  view(): TangentKeyView;
  flags(): TangentFlags;
  /** The last Send_Target of a passing Tangent press, or null. */
  lastSent(): string | null;
  dispose(): void;
}

const viewKey = (v: TangentKeyView): string => `${v.on ? "on" : "off"}:${v.activity}`;
const isArt = (v: TangentKeyView): boolean => !v.on && v.activity === "none";

export function createTangentKey(opts: TangentKeyOptions): TangentKey {
  const intervalMs = opts.intervalMs ?? CARD_TICK_MS;
  let flags: TangentFlags = EMPTY_TANGENT_FLAGS;
  let surface: KeySurface | null = null;
  let drawn: string | null = null;
  let pressing = false;
  /** The Send_Target of the last passing send of this key. */
  let last: string | null = null;

  function view(snapshot: CliSnapshot = opts.watcher.snapshot()): TangentKeyView {
    const target = displayTarget(snapshot.live, opts.send.lastSent?.() ?? last);
    if (target === null) return { on: false, activity: "none" };
    return tangentKeyView({ flag: flags.get(target.sessionId)?.on ?? false, children: target.children.map((c) => c.log) });
  }

  function draw(snapshot?: CliSnapshot): void {
    const target = surface;
    if (target === null || !target.isLive()) return;
    const v = view(snapshot);
    const key = viewKey(v);
    if (key === drawn) return;
    drawn = key;
    const frames = opts.frames(v);
    if (frames.length > 1) {
      // `play` replaces the running animation of the key.
      target.play(CLI_KEY.tangent, {
        intervalMs,
        frame: (tick) => frames[Number.isFinite(tick) && tick > 0 ? Math.floor(tick) % frames.length : 0]!,
      });
      return;
    }
    target.stop(CLI_KEY.tangent);
    target.setImage(CLI_KEY.tangent, frames[0]!);
  }

  function onChange(change: CliWatcherChange): void {
    for (const sessionId of change.ended) [flags] = tangentStep(flags, { type: "ended", sessionId });
    const now = opts.now();
    for (const s of change.snapshot.live) {
      [flags] = tangentStep(flags, { type: "seen", sessionId: s.sessionId, now });
      flags = applyTurnStarts(flags, turnStartEvents(s));
    }
    draw(change.snapshot);
  }

  const unsubscribe = opts.watcher.subscribe(onChange);

  return {
    async press(options = {}) {
      if (pressing) return IGNORED;
      pressing = true;
      try {
        const outcome = await opts.send.send(TANGENT_CMD, options);
        if (outcome.kind === "refused" && outcome.reason === "busy") return IGNORED;
        if (outcome.kind === "sent") {
          last = outcome.sessionId;
          [flags] = tangentStep(flags, { type: "press", target: outcome.sessionId, guard: "pass", now: opts.now() });
        }
        // A refused send changes no flag (R22.3).
        draw();
        return sendFeedback(outcome);
      } finally {
        pressing = false;
      }
    },
    imageFor() {
      const v = view();
      return isArt(v) ? undefined : opts.frames(v)[0];
    },
    show(next) {
      surface = next;
      // The core drew `imageFor` (the art or the resting frame); only an animation needs starting.
      const v = view();
      drawn = viewKey(v);
      if (opts.frames(v).length > 1) {
        drawn = null;
        draw();
      }
    },
    hide() {
      const target = surface;
      surface = null;
      drawn = null;
      target?.stop(CLI_KEY.tangent);
    },
    view: () => view(),
    flags: () => flags,
    lastSent: () => opts.send.lastSent?.() ?? last,
    dispose() {
      unsubscribe();
    },
  };
}
