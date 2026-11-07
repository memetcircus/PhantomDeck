/**
 * Registry of the keys that are currently visible on the deck (R4.7).
 * Maps a key id to its position and action. The plugin fills it from
 * willAppear and willDisappear; the renderer reads the positions.
 */
import { posIndex } from "./layout/types";
import type { ActionId, Pos } from "./layout/types";

export interface RegisteredKey {
  id: string;
  pos: Pos;
  action?: ActionId;
}

export class KeyRegistry {
  private readonly keys = new Map<string, RegisteredKey>();

  /** Adds or replaces a key. */
  register(id: string, pos: Pos, action?: ActionId): void {
    const entry: RegisteredKey = action === undefined ? { id, pos } : { id, pos, action };
    this.keys.set(id, entry);
  }

  /** Removes a key. Returns the removed entry, or undefined if it was not registered. */
  unregister(id: string): RegisteredKey | undefined {
    const entry = this.keys.get(id);
    this.keys.delete(id);
    return entry;
  }

  get(id: string): RegisteredKey | undefined {
    return this.keys.get(id);
  }

  has(id: string): boolean {
    return this.keys.has(id);
  }

  /** Visible positions, one per tile index, in tile order. */
  positions(): Pos[] {
    const byIndex = new Map<number, Pos>();
    for (const k of this.keys.values()) byIndex.set(posIndex(k.pos), k.pos);
    return [...byIndex.entries()].sort((a, b) => a[0] - b[0]).map(([, p]) => p);
  }

  isVisible(pos: Pos): boolean {
    const index = posIndex(pos);
    for (const k of this.keys.values()) if (posIndex(k.pos) === index) return true;
    return false;
  }

  get size(): number {
    return this.keys.size;
  }
}
