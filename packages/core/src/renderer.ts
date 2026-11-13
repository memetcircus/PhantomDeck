/**
 * Renderer (R4.2, R4.3, R4.5, R4.7, R14.9, R14.10).
 * Draws the cells of the current view on the visible keys and starts or stops the
 * scene scheduler from the presence of scene cells. It owns the render epoch.
 */
import type { DeckPort } from "./deck-port";
import type { KeyRegistry } from "./key-registry";
import { isKeyAvailable, posIndex } from "./layout/types";
import type { KeyDef, Layout, Pos } from "./layout/types";
import type { KeyImage } from "./images/key-image";
import type { SceneLibrary } from "./scene/library";
import type { SceneScheduler, SchedulerView } from "./scene/scheduler";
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
}

export class Renderer {
  private epochValue = 0;
  private cells: Cell[] = [];
  private scheduler: SceneScheduler | undefined;

  constructor(private readonly opts: RendererOptions) {
    this.cells = resolveView({ mode: "idle", drawer: null }, opts.layout, opts.phase);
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

    if (scheduler !== undefined && !hasScene && scheduler.isRunning()) scheduler.stop();

    this.epochValue += 1;
    this.cells = nextCells;
    for (const pos of this.opts.registry.positions()) {
      const cell = this.cells[posIndex(pos)];
      if (cell === undefined) continue;
      if (cell.kind !== "scene") this.drawKey(pos, cell);
    }

    if (scheduler === undefined) return;
    if (hasScene && !scheduler.isRunning()) scheduler.start();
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
    const { image } = this.opts.imageFor(cell.key, isKeyAvailable(cell.key, this.opts.phase));
    this.write(this.opts.deck.setImage(pos, image));
    this.write(this.opts.deck.setTitle(pos, ""));
  }

  private write(result: Promise<void>): void {
    result.catch(() => undefined); // a failed write on one key must not stop the others
  }
}
