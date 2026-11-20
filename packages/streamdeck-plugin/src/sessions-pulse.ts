/**
 * Approval pulse on the home Sessions opener while any Kiro IDE session waits for a tool approval.
 *
 * The turn watcher reports the session ids (newest pending first). The pulse is the same one the Kiro CLI and
 * Kiro Crew openers use. The Sessions key is already live on the working screen, so no `setAlert` is needed.
 * The deck never approves or denies; a press still opens the Sessions drawer.
 * A press while a session waits jumps to its tab with tab presses (`createSessionJump`). On success the deck stays
 * where it is; on a fallback it opens the Sessions drawer and alerts on the key.
 */
import type { DrawerRegistry, JumpResult, Logger, OpenerSurface } from "@phantomdeck/core";
import { LAYOUT } from "@phantomdeck/core";
import { createApprovalPulse, type PulseWatcher } from "@phantomdeck/cli-drawer";
type Change = Parameters<Parameters<PulseWatcher["subscribe"]>[0]>[0];
export interface SessionsApproval extends PulseWatcher {
  /** Replace the waiting session ids (newest first). */
  set(ids: readonly string[]): void;
  ids(): readonly string[];
}
export function createSessionsApproval(): SessionsApproval {
  let ids: readonly string[] = [];
  const listeners = new Set<(change: Change) => void>();
  return {
    snapshot: () => ({ waiting: ids.length > 0 }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ids: () => ids,
    set(next) {
      const was = ids.length > 0;
      ids = [...next];
      const waiting = ids.length > 0;
      for (const l of [...listeners]) l({ snapshot: { waiting }, waitingChanged: waiting !== was });
    },
  };
}
export interface SessionsPulseDeps {
  registry: DrawerRegistry;
  source: SessionsApproval;
  /** The pulse frames as images (the `sessions` art under the pulse overlay). */
  frames: () => readonly string[];
  /** Jumps to the newest waiting session tab. */
  jump: { run(ids: readonly string[]): Promise<JumpResult> };
  /** Opens the Sessions drawer as a normal press would. Runs synchronously inside the press. */
  openDrawer(): void;
  /** `showAlert` on the Sessions key. */
  alert(): void;
  logger: Pick<Logger, "info">;
}
/** Contribute the shipped Sessions page unchanged, only to receive the opener hooks. Call before `freeze()`. */
export function installSessionsPulse(deps: SessionsPulseDeps): void {
  let opening = false;
  const pulse = createApprovalPulse({ watcher: deps.source, frames: deps.frames, alert: () => {} });
  deps.registry.contributeDrawer({
    drawer: "sessions",
    page: LAYOUT.drawers.sessions,
    // No custom keys: the shortcut keys keep running through the action runner.
    onPress: () => ({ feedback: "ignored" }),
    onOpenerShow: (surface: OpenerSurface) => pulse.onOpenerShow(surface),
    onOpenerHide: () => pulse.onOpenerHide(),
    onOpenerPress: () => {
      if (opening) return "default";
      const ids = deps.source.ids();
      if (ids.length === 0) return "default";
      void deps.jump
        .run(ids)
        .then((result) => {
          if (result.status === "busy") return;
          if (result.status === "fallback") {
            // Fixed reasons only: no titles or ids at info level.
            deps.logger.info(`sessions jump fallback reason=${result.reason}`);
            opening = true;
            try {
              deps.openDrawer();
            } finally {
              opening = false;
            }
            deps.alert();
          }
        })
        .catch(() => undefined);
      return "handled";
    },
  });
}
