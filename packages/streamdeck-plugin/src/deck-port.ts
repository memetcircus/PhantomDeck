import { posIndex } from "@phantomdeck/core";
import type { DeckPort, KeyRegistry, Pos } from "@phantomdeck/core";

/** The part of an SDK key action the deck port draws on. */
export interface KeyHandle {
  setImage(image?: string): Promise<void>;
  setTitle(title?: string): Promise<void>;
  showOk(): Promise<void>;
  showAlert(): Promise<void>;
}

/**
 * DeckPort on the key registry (R4.7). The registry decides which positions are
 * visible; this class keeps the SDK action behind each position. A write to a
 * position with no visible key resolves without doing anything.
 */
export class PluginDeckPort implements DeckPort {
  private readonly handles = new Map<string, KeyHandle>();
  private readonly idByIndex = new Map<number, string>();

  constructor(private readonly registry: KeyRegistry) {}

  /** Remembers the SDK action of a key that has appeared. The registry entry is added by the caller. */
  attach(id: string, pos: Pos, handle: KeyHandle): void {
    this.handles.set(id, handle);
    this.idByIndex.set(posIndex(pos), id);
  }

  /** Forgets the SDK action of a key that has disappeared. */
  detach(id: string, pos: Pos): void {
    this.handles.delete(id);
    const index = posIndex(pos);
    if (this.idByIndex.get(index) === id) this.idByIndex.delete(index);
  }

  setImage(pos: Pos, image: string): Promise<void> {
    return this.handle(pos)?.setImage(image) ?? Promise.resolve();
  }

  setTitle(pos: Pos, title: string): Promise<void> {
    return this.handle(pos)?.setTitle(title) ?? Promise.resolve();
  }

  showOk(pos: Pos): Promise<void> {
    return this.handle(pos)?.showOk() ?? Promise.resolve();
  }

  showAlert(pos: Pos): Promise<void> {
    return this.handle(pos)?.showAlert() ?? Promise.resolve();
  }

  visiblePositions(): Pos[] {
    return this.registry.positions();
  }

  private handle(pos: Pos): KeyHandle | undefined {
    const id = this.idByIndex.get(posIndex(pos));
    return id === undefined ? undefined : this.handles.get(id);
  }
}
