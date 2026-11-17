/**
 * Renderer (R4.2, R4.3, R4.5, R4.7, R14.9, R14.10; phantomdeck-cli X2, X7).
 * Draws the cells of the current view on the visible keys and starts or stops the
 * scene scheduler from the presence of scene cells. It owns the render epoch.
 *
 * Order on a view change (X7): stop the key animator, `onHide` and `onOpenerHide`
 * for the views that end, scene stop and epoch bump, draw the key cells, start the
 * scene if needed, then `onShow(view, surface)` for a contributed view and
 * `onOpenerShow(surface)` for each contributed drawer whose home opener is a key
 * cell of the new view (X3: home, and the working screen while it alerts, X5). A sub-page (X6)
 * is its own view: opening or closing one ends the drawer view and starts a new one. Without a
 * contribution the animator is idle and the order equals the pre-X7 order.
 */
import { createKeyAnimator } from "./contrib/key-animator";
import type { KeyAnimation, KeyAnimator } from "./contrib/key-animator";
import type { KeySurface, OpenerSurface } from "./contrib/host";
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

/** A home opener of a contributed drawer that is a key cell of the shown view (X3). */
interface ShownOpener {
  drawer: DrawerId;
  contribution: DrawerContribution;
  keyId: string;
  /** Position index of the opener cell. */
  index: number;
  epoch: number;
}

export class Renderer {
  private epochValue = 0;
  private cells: Cell[] = [];
  private scheduler: SceneScheduler | undefined;
  private shown: ShownContribution | undefined;
  private openers: ShownOpener[] = [];
  private readonly logger: Logger;
  /** Plays frame functions on contributed keys. Stopped first on every view change. */
  readonly keyAnimator: KeyAnimator;

  constructor(private readonly opts: RendererOptions) {
    this.cells = resolveView({ mode: "idle", drawer: null }, opts.layout, opts.phase);
    this.logger = opts.logger ?? createSilentLogger();
    this.keyAnimator = createKeyAnimator({
      clock: opts.keyClock ?? GLOBAL_CLOCK,
      write: (keyId, image) => this.writeAnimated(keyId, image),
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
    const endedOpeners = this.openers;
    this.openers = [];
    for (const o of endedOpeners) this.callHook(o.drawer, "onOpenerHide", () => o.contribution.onOpenerHide?.());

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
    if (drawer !== null && contribution !== undefined) {
      const shown: ShownContribution = { drawer, contribution, epoch: this.epochValue };
      this.shown = shown;
      if (contribution.onShow !== undefined) {
        const surface = this.surfaceFor(shown);
        const sub = state.sub ?? null;
        this.callHook(drawer, "onShow", () => contribution.onShow?.({ sub }, surface));
      }
    }
    this.showOpeners();
  }

  /** Calls `onOpenerShow` for every available home opener of a contributed drawer in the new view (X3). */
  private showOpeners(): void {
    const epoch = this.epochValue;
    this.cells.forEach((cell, index) => {
      if (cell.kind !== "key" || cell.page !== "home") return;
      const { key } = cell;
      if (key.kind !== "opener" || key.opens === undefined || !isKeyAvailable(key, this.opts.phase)) return;
      const contribution = this.opts.contribution?.(key.opens);
      if (contribution === undefined || (contribution.onOpenerShow === undefined && contribution.onOpenerHide === undefined)) return;
      const opener: ShownOpener = { drawer: key.opens, contribution, keyId: key.id, index, epoch };
      this.openers.push(opener);
      if (contribution.onOpenerShow === undefined) return;
      const surface = this.openerSurfaceFor(opener);
      this.callHook(opener.drawer, "onOpenerShow", () => contribution.onOpenerShow?.(surface));
    });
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

  /** A key animator frame: an opener track or a contributed key of the shown page. Key ids are unique, so they never collide. */
  private writeAnimated(keyId: string, image: string): Promise<void> | void {
    const opener = this.openers.find((o) => o.keyId === keyId);
    if (opener !== undefined) return this.writeOpener(opener, image);
    return this.writeContributed(this.shown?.epoch, keyId, image);
  }

  private openerLive(opener: ShownOpener): boolean {
    return this.openers.includes(opener) && this.epochValue === opener.epoch;
  }

  /** Visible position of the opener cell, or undefined when its key is not on the deck. */
  private openerPos(opener: ShownOpener): Pos | undefined {
    return this.opts.registry.positions().find((p) => posIndex(p) === opener.index);
  }

  /** Writes an opener frame only while its view is shown and its key is visible (checked right before the deck write). */
  private writeOpener(opener: ShownOpener, image: string): Promise<void> | void {
    if (!this.openerLive(opener)) return;
    const pos = this.openerPos(opener);
    if (pos === undefined) return;
    const result = this.opts.deck.setImage(pos, image);
    this.write(result);
    return result;
  }

  /** The surface handed to `onOpenerShow`, bound to the epoch of `opener` (X3). */
  private openerSurfaceFor(opener: ShownOpener): OpenerSurface {
    let playing = false;
    const isLive = (): boolean => this.openerLive(opener);
    return {
      isLive,
      play: (anim: KeyAnimation) => {
        if (!isLive()) return;
        playing = true;
        this.keyAnimator.play(opener.keyId, anim);
      },
      stop: () => {
        if (!isLive()) return; // the animator was already stopped when the view ended
        if (playing) this.keyAnimator.stop(opener.keyId);
        playing = false;
        const pos = this.openerPos(opener);
        const cell = this.cells[opener.index];
        if (pos !== undefined && cell?.kind === "key") this.drawKey(pos, cell);
      },
    };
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
