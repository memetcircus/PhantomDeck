/**
 * Approval_Pulse on the Kiro CLI opener at (0,0) (R23; design "Approval_Pulse").
 *
 * - Each change of the watcher's `waiting` flag calls
 *   `alert(waiting)` once (the plugin binds it to `host.setAlert('kiro-cli', on)`),
 *   so the core shows the opener on the Working_Screen while a CLI approval
 *   waits and the scene tile after (R23.5, R23.6, R23.8). This is the only
 *   thing the pulse sends to the core: no work event (R24.1).
 * - `onOpenerShow(surface)` plays the pulse when `waiting` is set, else does
 *   nothing. `onOpenerHide()` forgets the surface; the core already stopped
 *   its animation.
 * - A `waiting` change calls `alert` first, then plays the pulse on a live
 *   surface (true) or calls `surface.stop()` in the same poll (false), so the
 *   opener's normal art returns within one poll interval (R23.2).
 * - `waiting` comes from the group Card_State, so a Tangent_Child approval
 *   counts (R23.10, R23.12). The watcher polls while the drawer is closed, so
 *   the pulse starts within two poll intervals of the record (R23.4, R23.11).
 */
import type { OpenerSurface } from "@phantomdeck/core";
import { PULSE_FRAME_MS } from "./card-renderer";
/**
 * The watcher part the pulse reads: only the `waiting` flag and its changes.
 * The `CliWatcher` fits, and so does any other poller with the same shape
 * (the plugin's Crew poller).
 */
export interface PulseWatcher {
  snapshot(): { readonly waiting: boolean };
  subscribe(listener: (change: { readonly snapshot: { readonly waiting: boolean }; readonly waitingChanged: boolean }) => void): () => void;
}

export interface ApprovalPulseDeps {
  watcher: PulseWatcher;
  /** The pulse frames as images, built once (eight, `PULSE_FRAME_MS` each). */
  frames: () => readonly string[];
  /** Called once per `waiting` change with the new value. */
  alert: (on: boolean) => void;
}

export interface ApprovalPulse {
  onOpenerShow(surface: OpenerSurface): void;
  onOpenerHide(): void;
  /** Unsubscribe from the watcher. */
  dispose(): void;
}

export function createApprovalPulse(deps: ApprovalPulseDeps): ApprovalPulse {
  const { watcher } = deps;
  let surface: OpenerSurface | undefined;
  let playing = false;

  const play = (s: OpenerSurface): void => {
    if (playing || !s.isLive()) return;
    const frames = deps.frames();
    if (frames.length === 0) return;
    playing = true;
    s.play({ intervalMs: PULSE_FRAME_MS, frame: (tick) => frames[tick % frames.length]! });
  };

  const unsubscribe = watcher.subscribe((change) => {
    if (!change.waitingChanged) return;
    const on = change.snapshot.waiting;
    // The alert first: on the Working_Screen it redraws the view, whose
    // `onOpenerShow` plays (on) or whose `onOpenerHide` drops the surface (off),
    // so the scene tile returns with no art frame in between. On home the view
    // stays, and the surface below plays or stops.
    deps.alert(on);
    if (surface === undefined) return;
    if (on) play(surface);
    else if (playing) {
      playing = false;
      surface.stop();
    }
  });

  return {
    onOpenerShow(s) {
      surface = s;
      playing = false;
      if (watcher.snapshot().waiting) play(s);
    },
    onOpenerHide() {
      surface = undefined;
      playing = false;
    },
    dispose: unsubscribe,
  };
}
