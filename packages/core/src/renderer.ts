/**
 * Renderer (R4.2, R4.3, R4.5, R4.7, R14.9, R14.10; phantomdeck-cli X2, X7).
 * Draws the cells of the current view on the visible keys and starts or stops the
 * scene scheduler from the presence of scene cells. It owns the render epoch.
 *
 * Order on a view change (X7): stop the key animator, `onHide` for the contributed
 * view that ends, scene stop and epoch bump, draw the key cells, start the scene if
 * needed, then `onShow(view, surface)` for a contributed view. A sub-page (X6)
 * is its own view: opening or closing one ends the drawer view and starts a new one. Without a
 * contribution the animator is idle and the order equals the pre-X7 order.
 */
import { createKeyAnimator } from "./contrib/key-animator";
import type { KeyAnimation, KeyAnimator } from "./contrib/key-animator";
import type { KeySurface } from "./contrib/host";
import type { DrawerContribution } from "./layout/drawer-registry";
import type { Logger } from "./logger";
import { createSilentLogger } from "./logger";
import type { DeckPort } from "./deck-port";
import type { KeyRegistry } from "./key-registry";
import { isKeyAvailable, posIndex } from "./layout/types";
import type { DrawerId, KeyDef, Layout, Pos } from "./layout/types";
import type { KeyImage } from "./images/key-image";
import type { SceneLibrary } from "./scene/library";
import type { SceneScheduler, SchedulerClock, SchedulerView } from "./scene/scheduler";
import { resolveView } from "./router/view";
import type { Cell } from "./router/view";
import type { RouterState } from "./router/types";
import type { Mood } from "./store";

export interface RendererOptions {
  deck: Pick<DeckPort, "setImage" | "setTitle">;
  registry: KeyRegistry;
  layout: Layout;
  /** Shipped phase. */
  phase: number;
  library: SceneLibrary;
  getMood(): Mood;
  /** Key image resolver (task 6.4). */
  imageFor(key: KeyDef, available: boolean): KeyImage;
  /** Contribution of a drawer, if any (X2). Without it no key is drawn through a contribution. */
  contribution?(drawer: DrawerId): DrawerContribution | undefined;
  /** Interval clock of the key animator for contributed keys. Defaults to the global timers. */
  keyClock?: SchedulerClock;
  logger?: Logger;
}

const GLOBAL_CLOCK: SchedulerClock = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
};

/** The contributed drawer view that is shown, with the epoch its surface is bound to. */
interface ShownContribution {
  drawer: DrawerId;
  contribution: DrawerContribution;
  epoch: number;
}

export class Renderer {
  private epochValue = 0;
  private cells: Cell[] = [];
  private scheduler: SceneScheduler | undefined;
  private shown: ShownContribution | undefined;
  private readonly logger: Logger;
  /** Plays frame functions on contributed keys. Stopped first on every view change. */
  readonly keyAnimator: KeyAnimator;

  constructor(private readonly opts: RendererOptions) {
    this.cells = resolveView({ mode: "idle", drawer: null }, opts.layout, opts.phase);
    this.logger = opts.logger ?? createSilentLogger();
    this.keyAnimator = createKeyAnimator({
      clock: opts.keyClock ?? GLOBAL_CLOCK,
      write: (keyId, image) => this.writeContributed(this.shown?.epoch, keyId, image),
      logger: this.logger,
    });
  }

  /** Connects the scheduler. It needs `getView()` of this renderer, so it is created afterwards. */
  attachScheduler(scheduler: SceneScheduler): void {
    this.scheduler = scheduler;
  }

  get epoch(): number {
    return this.epochValue;
  }

  /** The view the scheduler reads: epoch and the visible scene positions. */
  getView(): SchedulerView {
    const sceneCells: Pos[] = [];
    for (const pos of this.opts.registry.positions()) {
      if (this.cells[posIndex(pos)]?.kind === "scene") sceneCells.push(pos);
    }
    return { epoch: this.epochValue, sceneCells };
  }

  /**
   * Applies a new screen. A view without scene cells stops the scheduler before
   * restoring any key cells, so the restored view is the lifecycle boundary.
   */
  applyView(state: RouterState): void {
    const nextCells = resolveView(state, this.opts.layout, this.opts.phase);
    const scheduler = this.scheduler;
    const hasScene = this.opts.registry.positions().some((pos) => nextCells[posIndex(pos)]?.kind === "scene");

    this.keyAnimator.stopAll();
    const ended = this.shown;
    this.shown = undefined;
    if (ended !== undefined) this.callHook(ended.drawer, "onHide", () => ended.contribution.onHide?.());

    if (scheduler !== undefined && !hasScene && scheduler.isRunning()) scheduler.stop();

    this.epochValue += 1;
    this.cells = nextCells;
    for (const pos of this.opts.registry.positions()) {
      const cell = this.cells[posIndex(pos)];
      if (cell === undefined) continue;
      if (cell.kind !== "scene") this.drawKey(pos, cell);
    }

    if (scheduler !== undefined && hasScene && !scheduler.isRunning()) scheduler.start();

    const drawer = state.drawer;
    const contribution = drawer === null ? undefined : this.opts.contribution?.(drawer);
    if (drawer === null || contribution === undefined) return;
    const shown: ShownContribution = { drawer, contribution, epoch: this.epochValue };
    this.shown = shown;
    if (contribution.onShow !== undefined) {
      const surface = this.surfaceFor(shown);
      const sub = state.sub ?? null;
      this.callHook(drawer, "onShow", () => contribution.onShow?.({ sub }, surface));
    }
  }

  /**
   * Invalidates the current scene run without changing router or work state.
   * Stop-flow composition uses this as its source-neutral visual boundary.
   */
  cancelAnimation(): void {
    this.scheduler?.stop();
    this.epochValue += 1;
  }

  /** Redraws the visible `stat` keys of the current view, for example after new Stats values (R26.6). */
  redrawStats(): void {
    for (const pos of this.opts.registry.positions()) {
      const cell = this.cells[posIndex(pos)];
      if (cell?.kind === "key" && cell.key.kind === "stat") this.drawKey(pos, cell);
    }
  }

  /** Position of the visible, available Model key of the current view, or undefined. Used by the model marquee. */
  statsModelPos(): Pos | undefined {
    for (const pos of this.opts.registry.positions()) {
      const cell = this.cells[posIndex(pos)];
      if (cell?.kind === "key" && cell.key.action === "stats.model" && isKeyAvailable(cell.key, this.opts.phase)) return pos;
    }
    return undefined;
  }
  /** Draws one position for the current state. Used when a key appears (R4.7, R14.10). */
  renderPosition(pos: Pos): void {
    const cell = this.cells[posIndex(pos)];
    if (cell === undefined) return;
    if (cell.kind === "key") {
      this.drawKey(pos, cell);
      return;
    }
    const scheduler = this.scheduler;
    const epoch = this.epochValue;
    if (scheduler === undefined || !scheduler.isRunning()) return; // never leave a frozen frame
    const mood = this.opts.getMood();
    const frame = Math.max(0, scheduler.frame() - 1);
    const tile = this.opts.library.tile(mood, pos.row, pos.col, frame);
    if (tile !== undefined && this.epochValue === epoch && scheduler.isRunning()) {
      this.write(this.opts.deck.setImage(pos, tile));
    }
  }

  private drawKey(pos: Pos, cell: Extract<Cell, { kind: "key" }>): void {
    const image = this.keyImage(cell);
    this.write(this.opts.deck.setImage(pos, image));
    this.write(this.opts.deck.setTitle(pos, ""));
  }

  /** A `custom` key through its contribution's `imageFor`, then art, then placeholder (X7). */
  private keyImage(cell: Extract<Cell, { kind: "key" }>): string {
    const { key, page } = cell;
    const available = isKeyAvailable(key, this.opts.phase);
    if (key.kind === "custom" && available && page !== "home") {
      const contribution = this.opts.contribution?.(page);
      if (contribution?.imageFor !== undefined) {
        try {
          const image = contribution.imageFor(key.id);
          if (image !== undefined) return image;
        } catch (err) {
          this.logger.warn(`imageFor of drawer "${page}" failed for key "${key.id}"; placeholder shown`);
          this.logger.debug("imageFor failure detail", err);
          const { art: _art, ...withoutArt } = key;
          return this.opts.imageFor(withoutArt, available).image;
        }
      }
    }
    return this.opts.imageFor(key, available).image;
  }

  /** Visible position of `keyId` when it is an available `custom` key of the shown contributed page. */
  private contributedPos(drawer: DrawerId, keyId: string): Pos | undefined {
    for (const pos of this.opts.registry.positions()) {
      const cell = this.cells[posIndex(pos)];
      if (cell?.kind !== "key" || cell.page !== drawer || cell.key.id !== keyId) continue;
      if (cell.key.kind !== "custom" || !isKeyAvailable(cell.key, this.opts.phase)) return undefined;
      return pos;
    }
    return undefined;
  }

  /** Writes a contributed key image only while the view of `epoch` is shown (checked right before the deck write). */
  private writeContributed(epoch: number | undefined, keyId: string, image: string): Promise<void> | void {
    const shown = this.shown;
    if (epoch === undefined || shown === undefined || shown.epoch !== epoch || this.epochValue !== epoch) return;
    const pos = this.contributedPos(shown.drawer, keyId);
    if (pos === undefined) return;
    const result = this.opts.deck.setImage(pos, image);
    this.write(result);
    return result;
  }

  /** The surface handed to `onShow`, bound to the epoch of `shown`. */
  private surfaceFor(shown: ShownContribution): KeySurface {
    const played = new Set<string>();
    const isLive = (): boolean => this.shown === shown && this.epochValue === shown.epoch;
    return {
      isLive,
      setImage: (keyId, image) => {
        void this.writeContributed(shown.epoch, keyId, image);
      },
      play: (keyId, anim: KeyAnimation) => {
        if (!isLive() || this.contributedPos(shown.drawer, keyId) === undefined) return;
        played.add(keyId);
        this.keyAnimator.play(keyId, anim);
      },
      stop: (keyId) => {
        if (!isLive()) return; // the animator was already stopped when the view ended
        const keys = keyId === undefined ? [...played] : [keyId];
        for (const k of keys) {
          if (!played.has(k)) continue;
          played.delete(k);
          this.keyAnimator.stop(k);
        }
      },
    };
  }

  /** A throwing contributor hook is logged and ignored, so the core keeps running. */
  private callHook(drawer: DrawerId, name: string, run: () => void): void {
    try {
      run();
    } catch (err) {
      this.logger.warn(`${name} of drawer "${drawer}" failed`);
      this.logger.debug(`${name} failure detail`, err);
    }
  }

  private write(result: Promise<void>): void {
    result.catch(() => undefined); // a failed write on one key must not stop the others
  }
}
