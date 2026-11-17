/**
 * Contribution host (phantomdeck-cli X1, X4; R31.2, R31.4).
 * Hands a `KEY` effect of a contributed drawer to its `onPress` handler and
 * gives the handler a `DrawerNav` bound to the view the press came from.
 * Keys with a hold threshold (X10, R31.10) are deferred to `onHold` and `onRelease`.
 * `setAlert` (X5, R31.5) asks for a drawer's home opener on the working screen.
 */
import type { FlowResult } from "../flows/action-runner";
import type { PollTimer } from "../health/poller";
import type { DrawerContribution, DrawerRegistry } from "../layout/drawer-registry";
import type { DrawerId, Pos } from "../layout/types";
import type { Logger } from "../logger";
import { createSilentLogger } from "../logger";
import type { Effect, SubPageId } from "../router/types";

export type KeyEffect = Extract<NonNullable<Effect>, { type: "KEY" }>;

/**
 * Navigation a contributed key handler may request (X4, X6). Every call is
 * ignored once the view the press came from has ended.
 */
export interface DrawerNav {
  /** Close the drawer and show the parent screen. */
  close(): void;
  /** Open the sub-page `sub` of the drawer. Ignored when the drawer has no such sub-page. */
  openSub(sub: SubPageId): void;
  /** Return from the open sub-page to the drawer page. */
  closeSub(): void;
}

/** Key surface handed to `onShow`. Implemented with the renderer order (X2, X7). */
export interface KeySurface {
  /** False once this view ended. */
  isLive(): boolean;
  /** Dropped when the view is not live or the key is not on the shown page. */
  setImage(keyId: string, image: string): void;
  play(keyId: string, anim: { intervalMs: number; frame(tick: number): string }): void;
  /** Stop one key or all keys; a key keeps its last image. */
  stop(keyId?: string): void;
}

/**
 * Surface handed to `onOpenerShow` (X3). Animates the home opener of the
 * contributed drawer while that opener is a visible key cell.
 */
export interface OpenerSurface {
  /** False once the view that showed the opener ended. */
  isLive(): boolean;
  play(anim: { intervalMs: number; frame(tick: number): string }): void;
  /** Stop the animation and redraw the opener's normal image. */
  stop(): void;
}

/** The part of the store the host reads and drives. `DeckStore` implements it. */
export interface ContributionHostStore {
  getSnapshot(): { readonly epoch: number };
  closeDrawer(drawer: DrawerId): void;
  /** Sub-page navigation (X6). A store without it ignores `openSub` and `closeSub`. */
  openSub?(drawer: DrawerId, sub: SubPageId): void;
  closeSub?(drawer: DrawerId): void;
  /** Working-screen alert (X5). A store without it ignores `setAlert`. */
  setAlert?(drawer: DrawerId, on: boolean): void;
}

/** One-shot timer port of the hold gesture. `PollTimer` satisfies it. */
export type HoldTimer = Pick<PollTimer, "setTimeout" | "clearTimeout">;

/** Receives the result of a contributed key callback, for the key it came from. */
export type KeyFeedback = (result: FlowResult) => void;

export interface ContributionHostOptions {
  registry: DrawerRegistry;
  store: ContributionHostStore;
  logger?: Logger;
  /** Hold gesture timer (X10). Default: the global `setTimeout`. */
  timer?: HoldTimer;
  /** Hold gesture clock (X10). Default: `Date.now`. */
  now?: () => number;
}

/** Largest hold threshold a contribution may declare (X10). */
export const MAX_HOLD_MS = 10_000;

const IGNORED: FlowResult = { feedback: "ignored" };
const ALERT: FlowResult = { feedback: "alert" };

const defaultTimer: HoldTimer = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** One deferred key-down (X10). */
interface Gesture {
  readonly effect: KeyEffect;
  readonly downAt: number;
  /** Store epoch at key-down. */
  readonly token: number;
  readonly holdMs: number;
  readonly nav: DrawerNav;
  /** Feedback for the key of this key-down; used by `onHold` and `onRelease`. */
  readonly feedback: KeyFeedback;
  held: boolean;
  timer: unknown;
  /** The running `onHold`, so `onRelease` starts after it. */
  hold: Promise<void> | null;
}

const posKey = (pos: Pos): string => `${pos.row},${pos.col}`;

export class ContributionHost {
  private readonly logger: Logger;
  private readonly timer: HoldTimer;
  private readonly now: () => number;
  private readonly gestures = new Map<string, Gesture>();
  /** Last alert value sent per drawer, so a repeated value dispatches nothing. */
  private readonly alerts = new Map<DrawerId, boolean>();

  constructor(private readonly opts: ContributionHostOptions) {
    this.logger = opts.logger ?? createSilentLogger();
    this.timer = opts.timer ?? defaultTimer;
    this.now = opts.now ?? Date.now;
  }

  /**
   * Key-down of a contributed key (X10). Without a valid hold threshold this is
   * `press(effect)` at once. With one, the press is deferred: `onHold` runs at
   * most once at the threshold and `onRelease` once at key-up.
   */
  keyDown(effect: KeyEffect, pos: Pos, feedback: KeyFeedback): void {
    const key = posKey(pos);
    const previous = this.gestures.get(key);
    if (previous !== undefined) {
      this.timer.clearTimeout(previous.timer);
      this.gestures.delete(key);
    }
    const contribution = this.opts.registry.contribution(effect.drawer);
    let holdMs: number | undefined;
    try {
      holdMs = contribution?.holdMsFor?.(effect.keyId);
    } catch (err) {
      this.fail(effect, err);
      deliver(feedback, ALERT);
      return;
    }
    if (!validHoldMs(holdMs)) {
      void this.press(effect).then((result) => deliver(feedback, result));
      return;
    }
    const token = this.opts.store.getSnapshot().epoch;
    const gesture: Gesture = {
      effect,
      downAt: this.now(),
      token,
      holdMs,
      nav: this.navFor(effect.drawer, token),
      feedback,
      held: false,
      timer: null,
      hold: null,
    };
    gesture.timer = this.timer.setTimeout(() => {
      if (this.gestures.get(key) !== gesture) return;
      if (!this.live(gesture)) {
        this.gestures.delete(key);
        return;
      }
      this.startHold(gesture);
    }, holdMs);
    this.gestures.set(key, gesture);
  }

  /** Key-up of a contributed key (X10). Does nothing for a key that was not deferred. */
  keyUp(pos: Pos): void {
    const key = posKey(pos);
    const gesture = this.gestures.get(key);
    if (gesture === undefined) return;
    this.gestures.delete(key);
    this.timer.clearTimeout(gesture.timer);
    if (!this.live(gesture)) return;
    const heldMs = this.now() - gesture.downAt;
    // A late timer: the threshold passed but the callback has not run yet.
    if (!gesture.held && heldMs >= gesture.holdMs) this.startHold(gesture);
    void this.release(gesture, heldMs);
  }

  /** The key disappeared (X10): drop its gesture with no callback. */
  cancel(pos: Pos): void {
    const key = posKey(pos);
    const gesture = this.gestures.get(key);
    if (gesture === undefined) return;
    this.timer.clearTimeout(gesture.timer);
    this.gestures.delete(key);
  }

  private live(gesture: Gesture): boolean {
    return this.opts.store.getSnapshot().epoch === gesture.token;
  }

  private startHold(gesture: Gesture): void {
    gesture.held = true;
    const { effect } = gesture;
    gesture.hold = this.call(effect, (c) => c.onHold?.(effect.keyId, gesture.nav) ?? IGNORED).then((result) =>
      deliver(gesture.feedback, result),
    );
  }

  private async release(gesture: Gesture, heldMs: number): Promise<void> {
    if (gesture.hold !== null) await gesture.hold;
    if (!this.live(gesture)) return;
    const { effect } = gesture;
    const info = { heldMs, held: gesture.held };
    const result = await this.call(effect, (c) => c.onRelease?.(effect.keyId, gesture.nav, info) ?? IGNORED);
    deliver(gesture.feedback, result);
  }

  /** Run one contribution callback. Never rejects: a failure gives `alert` with one warning. */
  private async call(
    effect: KeyEffect,
    fn: (c: DrawerContribution) => Promise<FlowResult> | FlowResult,
  ): Promise<FlowResult> {
    const contribution = this.opts.registry.contribution(effect.drawer);
    if (contribution === undefined) return IGNORED;
    try {
      return await fn(contribution);
    } catch (err) {
      this.fail(effect, err);
      return ALERT;
    }
  }

  private fail(effect: KeyEffect, err: unknown): void {
    this.logger.warn(`Contributed key "${effect.keyId}" of drawer "${effect.drawer}" failed`);
    this.logger.debug("Contributed key failure detail", err);
  }

  /**
   * Run the contributed handler for `effect`. Never rejects: a throwing or
   * rejecting handler gives `alert` with one warning.
   */
  async press(effect: KeyEffect): Promise<FlowResult> {
    const contribution = this.opts.registry.contribution(effect.drawer);
    if (contribution === undefined) {
      this.logger.warn(`No contribution for drawer "${effect.drawer}"; key "${effect.keyId}" ignored`);
      return IGNORED;
    }
    const nav = this.navFor(effect.drawer, this.opts.store.getSnapshot().epoch);
    try {
      return await contribution.onPress(effect.keyId, nav);
    } catch (err) {
      this.fail(effect, err);
      return ALERT;
    }
  }

  /**
   * Start or end the working-screen alert of `drawer` (X5). Dispatches `ALERT`
   * only when the value changes; a repeated value does nothing.
   */
  setAlert(drawer: DrawerId, on: boolean): void {
    if ((this.alerts.get(drawer) ?? false) === on) return;
    this.alerts.set(drawer, on);
    this.opts.store.setAlert?.(drawer, on);
  }

  /** A nav bound to an open token (store epoch). */
  private navFor(drawer: DrawerId, token: number): DrawerNav {
    const { store } = this.opts;
    const live = (): boolean => store.getSnapshot().epoch === token;
    const guarded =
      (name: string, run: () => void) =>
      (): void => {
        if (!live()) {
          this.logger.debug(`Stale ${name} for drawer "${drawer}" ignored`);
          return;
        }
        run();
      };
    return {
      close: guarded("close", () => store.closeDrawer(drawer)),
      openSub: (sub) => guarded("openSub", () => store.openSub?.(drawer, sub))(),
      closeSub: guarded("closeSub", () => store.closeSub?.(drawer)),
    };
  }
}

function validHoldMs(ms: number | undefined): ms is number {
  return typeof ms === "number" && Number.isInteger(ms) && ms > 0 && ms <= MAX_HOLD_MS;
}

/** Hand a result to the key; a throwing feedback callback must not escape a timer or SDK callback. */
function deliver(feedback: KeyFeedback, result: FlowResult): void {
  try {
    feedback(result);
  } catch {
    // The caller owns its feedback errors.
  }
}
