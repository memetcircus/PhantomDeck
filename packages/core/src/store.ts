import { posIndex } from "./layout/types";
import type { DrawerRegistry } from "./layout/drawer-registry";
import type { DrawerId, Layout, Pos } from "./layout/types";
import { INITIAL_ROUTER_STATE } from "./router/types";
import type { Effect, RouterEvent, RouterState, SubPageId } from "./router/types";
import { route } from "./router/router";
import { createWorkState, healthSession, reduceWork, workActive } from "./work/work-tracker";
import type { SessionId, WorkEvent, WorkState, WorkTrackerOptions } from "./work/work-tracker";

export type Mood = "normal" | "worried" | "onfire";

/** Hook-driven events. The store adds the clock reading. */
export type HookEvent =
  | { type: "SUBMIT"; id: SessionId; cwd?: string }
  | { type: "STOP_HOOK"; id: SessionId }
  | { type: "ACTIVITY"; id: SessionId };

export type RunEffect = Extract<Effect, { type: "RUN" }>;
/** What a key press can return: a `RUN` effect, or a `KEY` effect for a contributed `custom` key (X1). */
export type PressEffect = NonNullable<Effect>;

export interface StoreSnapshot {
  readonly router: RouterState;
  readonly workActive: boolean;
  readonly healthSession: SessionId | null;
  readonly mood: Mood;
  /** Bumped on every screen change; renderers drop writes that carry an older value (R14.9). */
  readonly epoch: number;
}

export interface DeckStoreOptions {
  registry: DrawerRegistry;
  /** Shipped phase (config `shippedPhase`). */
  phase: number;
  /** Injected clock, milliseconds. */
  now: () => number;
  /** Receives every `RUN` effect from a key press. */
  onEffect: (effect: RunEffect) => void;
  /** Called once after any event that changed the snapshot. */
  onChange?: (snapshot: StoreSnapshot) => void;
  work?: WorkTrackerOptions;
}

/** An alert change redraws only the working screen with no drawer open (X5); elsewhere the view is the same. */
function alertsChangeView(before: RouterState, after: RouterState): boolean {
  if (after.mode !== "working" || after.drawer !== null) return false;
  const a = before.alerts ?? [];
  const b = after.alerts ?? [];
  return a.length !== b.length || a.some((d, i) => d !== b[i]);
}
/**
 * Wires router, work tracker, mood and epoch (R4.6, R4.9, R5.5, R5.6, R7, R8.9).
 * All state changes go through this class; it does no I/O of its own.
 */
export class DeckStore {
  private router: RouterState = INITIAL_ROUTER_STATE;
  private work: WorkState = createWorkState();
  private mood: Mood = "normal";
  private epoch = 0;
  private readonly layout: Layout;
  private readonly visible = new Set<number>();
  private dirty = false;
  /** Last session id that sent a `SUBMIT` or `STOP_HOOK` hook event, working or not (R26.9). */
  private lastHook: SessionId | null = null;
  /** Time of that hook event, from the injected clock. */
  private lastHookTime: number | null = null;
  /** `cwd` of the last SUBMIT hook that carried one. */
  private lastCwd: string | null = null;
  /** Time the deck's New Session key ran, until the next hook event (a new session is not on disk before its first prompt). */
  private newSessionTime: number | null = null;

  constructor(private readonly opts: DeckStoreOptions) {
    this.layout = opts.registry.freeze();
  }

  getSnapshot(): StoreSnapshot {
    return {
      router: this.router,
      workActive: workActive(this.work),
      healthSession: healthSession(this.work),
      mood: this.mood,
      epoch: this.epoch,
    };
  }

  /** The most recent session that sent a hook event, kept after its work ends (R26.9). */
  lastHookSession(): SessionId | null {
    return this.lastHook;
  }
  /** Time of the last hook event behind `lastHookSession()`, or null. */
  lastHookAt(): number | null {
    return this.lastHookTime;
  }
  /** `cwd` of the last hook event that carried one, or null. */
  lastHookCwd(): string | null {
    return this.lastCwd;
  }
  /** Time of the deck's New Session press, or null once a hook event arrived. */
  pendingNewSessionAt(): number | null {
    return this.newSessionTime;
  }
  /** The deck's New Session key sent its keystroke. Stats blank until the next hook or a newer session on disk. */
  markNewSession(): void {
    this.newSessionTime = this.opts.now();
  }
  isVisible(pos: Pos): boolean {
    return this.visible.has(posIndex(pos));
  }

  /** `onEffect` sees only `RUN`; a `KEY` effect is returned for the caller to route (X1). */
  press(pos: Pos): PressEffect | undefined {
    if (this.openerPressHandled(pos)) return undefined;
    const effect = this.dispatch({ type: "PRESS", pos });
    this.settle();
    return effect;
  }

  /** True when the press would open a drawer whose contribution handles the opener press itself. */
  private openerPressHandled(pos: Pos): boolean {
    const [next] = route(this.router, { type: "PRESS", pos }, this.layout, this.opts.phase);
    if (this.router.drawer !== null || next.drawer === null) return false;
    const hook = this.opts.registry.contribution(next.drawer)?.onOpenerPress;
    return hook?.() === "handled";
  }
  /** A contributed key handler closes its drawer (X4). Ignored unless `drawer` is open. */
  closeDrawer(drawer: DrawerId): void {
    this.dispatch({ type: "CLOSE_DRAWER", drawer });
    this.settle();
  }

  /** A contributed key handler opens a sub-page of its drawer (X6). Ignored unless `drawer` is open and has `sub`. */
  openSub(drawer: DrawerId, sub: SubPageId): void {
    this.dispatch({ type: "SUB_OPEN", drawer, sub });
    this.settle();
  }

  /** A contributed key handler returns from a sub-page to its drawer (X6). Ignored unless `drawer` is open. */
  closeSub(drawer: DrawerId): void {
    this.dispatch({ type: "SUB_CLOSE", drawer });
    this.settle();
  }
  /** A contribution starts or ends a working-screen alert for its drawer (X5). Ignored when nothing changes. */
  setAlert(drawer: DrawerId, on: boolean): void {
    this.dispatch({ type: "ALERT", drawer, on });
    this.settle();
  }
  hookEvent(event: HookEvent): void {
    if (event.type === "SUBMIT" || event.type === "STOP_HOOK") {
      this.lastHook = event.id;
      this.lastHookTime = this.opts.now();
      this.newSessionTime = null;
    }
    if (event.type === "SUBMIT" && event.cwd !== undefined) this.lastCwd = event.cwd;
    this.applyWork({ ...event, now: this.opts.now() } as WorkEvent);
  }

  /** The Stop key: release the deck and suppress `SUBMIT` for the window (R7.5). */
  stopKey(): void {
    this.applyWork({ type: "STOP_KEY", now: this.opts.now() });
  }

  /** Clock tick: expires sessions that passed their deadline (R7.6). */
  tick(): void {
    this.applyWork({ type: "TICK", now: this.opts.now() });
  }

  setMood(mood: Mood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.dirty = true;
    this.settle();
  }

  keyAppeared(pos: Pos): void {
    const index = posIndex(pos);
    if (this.visible.has(index)) return;
    this.visible.add(index);
    this.dirty = true;
    this.settle();
  }

  /** A key disappeared. An open drawer closes, work state stays (R4.6). */
  keyLost(pos: Pos): void {
    if (!this.visible.delete(posIndex(pos))) return;
    this.dirty = true;
    this.dispatch({ type: "KEYS_LOST" });
    this.settle();
  }

  private applyWork(event: WorkEvent): void {
    const before = workActive(this.work);
    this.work = reduceWork(this.work, event, this.opts.work);
    const after = workActive(this.work);
    if (before !== after) {
      this.dispatch({ type: after ? "WORK_START" : "WORK_END" });
    }
    this.dirty = true;
    this.settle();
  }

  private dispatch(event: RouterEvent): PressEffect | undefined {
    const [next, effect] = route(this.router, event, this.layout, this.opts.phase);
    if (
      next.mode !== this.router.mode ||
      next.drawer !== this.router.drawer ||
      (next.sub ?? null) !== (this.router.sub ?? null) ||
      alertsChangeView(this.router, next)
    ) {
      this.epoch += 1;
      this.dirty = true;
    }
    this.router = next;
    if (effect === null) return undefined;
    // A `KEY` effect (contributed custom key) is not a flow; SlotAction hands it to the contribution host.
    if (effect.type === "RUN") this.opts.onEffect(effect);
    return effect;
  }

  /** Evaluate the open drawer's auto-close predicate, then notify once (R4.9). */
  private settle(): void {
    const drawer = this.router.drawer;
    if (drawer !== null) {
      const predicate = this.opts.registry.getAutoClose(drawer);
      if (predicate?.({ workActive: workActive(this.work), openDrawer: drawer }) === true) {
        this.dispatch({ type: "AUTO_CLOSE", drawer });
      }
    }
    if (this.dirty) {
      this.dirty = false;
      this.opts.onChange?.(this.getSnapshot());
    }
  }
}
