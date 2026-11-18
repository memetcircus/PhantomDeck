/**
 * Session_Slots on the drawer surface (R8.3, R9.7, R10.3, R10.8, R25.2,
 * R25.4; design "Card rendering", "Watcher loop and resource limits").
 *
 * - `show(surface)` maps the watcher snapshot onto the nine slots with
 *   `fillSlots` and plays one `CARD_TICK_MS` frame function per filled slot
 *   on the `KeySurface`. The core `KeyAnimator` writes a frame only when it
 *   differs from the last one, so a static card costs one write. Empty slots
 *   get the core empty tile.
 * - Each watcher change (the 2000 ms poll) redraws only the slots whose card
 *   changed. A card is its `(state, name)` (and the time badge of a past
 *   card), so a Card_State change restarts
 *   that slot with the new state's frames (R10.4, R10.5).
 * - `hide()` stops every slot animation and drops the surface before the core
 *   restores the parent Screen; nothing is written after it.
 * - `flash(slotKey)` plays the Stopped_Flash on a shown slot for
 *   `STOPPED_FLASH_TICKS` ticks, then that slot's current card frames
 *   (R32.10). Watcher changes during the flash update the card it returns to
 *   without cutting the flash; an emptied slot ends it. The flash runs on the
 *   surface like every card animation, so it stops on a view change.
 * - `imageFor(slotKey)` returns the current static frame for a slot key that
 *   is drawn later (core R4.7).
 *
 * The card name may be a session title, so nothing here logs (R28.3).
 */
import { emptyTileSvg, type KeySurface } from "@phantomdeck/core";
import { fillSlots } from "../model/order";
import { cardKey, cardName, type CardRenderer, type CardSpec, STOPPED_FLASH_TICKS, STOPPED_PHASE_TICKS } from "./card-renderer";
import { SLOT_KEY_IDS } from "./layout";
import type { CliSnapshot, CliWatcherChange } from "./watcher";

/** Contributed-key animation tick (design "Drawer refresh interval"). */
export const CARD_TICK_MS = 100;

const svgUri = (svg: string): string => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
/** Plain dark tile of an unused Session_Slot (R8.3). Built once. */
export const EMPTY_SLOT_IMAGE = svgUri(emptyTileSvg());

/** The watcher part the slots read. */
export interface SlotWatcher {
  snapshot(): CliSnapshot;
  subscribe(listener: (change: CliWatcherChange) => void): () => void;
}

export interface SlotViewOptions {
  watcher: SlotWatcher;
  renderer: CardRenderer;
  intervalMs?: number;
}

export interface SlotView {
  show(surface: KeySurface): void;
  hide(): void;
  /** Play the Stopped_Flash on a shown slot key, then its card again. Does nothing while hidden. */
  flash(keyId: string): void;
  /** Current static frame of a slot key, or undefined for any other key. */
  imageFor(keyId: string): string | undefined;
}

/** One slot's card, or null for an empty slot. */
type SlotCard = { readonly key: string; readonly frames: readonly string[] } | null;

export function createSlotView(opts: SlotViewOptions): SlotView {
  const { watcher, renderer } = opts;
  const intervalMs = opts.intervalMs ?? CARD_TICK_MS;
  const slotIndex = new Map(SLOT_KEY_IDS.map((id, i) => [id, i]));
  /** Data URI frames per card key, so a tick encodes nothing. Rebuilt per snapshot. */
  let uriCache = new Map<string, readonly string[]>();
  let surface: KeySurface | null = null;
  let unsubscribe: (() => void) | null = null;
  /** Card key drawn on each slot while shown; undefined means not drawn yet. */
  let drawn: (string | undefined)[] = [];
  /** Frames of the card on each slot while shown; a running flash returns to them. */
  let current: (readonly string[] | null)[] = [];
  /** The running flash per slot; a new flash, an emptied slot or `hide` replaces it. */
  let flashes: (object | undefined)[] = [];
  const flashUris: (string | undefined)[] = [];
  const flashUri = (phase: number): string => (flashUris[phase] ??= svgUri(renderer.stoppedFrame(phase)));

  function cardsOf(snapshot: CliSnapshot): SlotCard[] {
    const next = new Map<string, readonly string[]>();
    const cards = fillSlots([...snapshot.live, ...snapshot.past]).map((s): SlotCard => {
      if (s === null) return null;
      const name = cardName(s.title, s.folder);
      const spec: CardSpec = s.state === "past" ? { name, state: s.state, badge: s.badge } : { name, state: s.state };
      const key = cardKey(spec);
      let frames = next.get(key) ?? uriCache.get(key);
      if (frames === undefined) {
        // Repeated frames (blink, resting marquee) share one encoded URI.
        const bySvg = new Map<string, string>();
        frames = renderer.frames(spec).frames.map((svg) => {
          let u = bySvg.get(svg);
          if (u === undefined) {
            u = svgUri(svg);
            bySvg.set(svg, u);
          }
          return u;
        });
      }
      next.set(key, frames);
      return { key, frames };
    });
    uriCache = next;
    return cards;
  }

  function draw(target: KeySurface, cards: readonly SlotCard[]): void {
    cards.forEach((card, i) => {
      const keyId = SLOT_KEY_IDS[i]!;
      const key = card === null ? "" : card.key;
      if (drawn[i] === key) return;
      drawn[i] = key;
      current[i] = card === null ? null : card.frames;
      if (card === null) {
        flashes[i] = undefined;
        target.stop(keyId);
        target.setImage(keyId, EMPTY_SLOT_IMAGE);
        return;
      }
      // A running flash keeps playing and returns to the new frames.
      if (flashes[i] !== undefined) return;
      const frames = card.frames;
      target.play(keyId, {
        intervalMs,
        frame: (tick) => frames[Number.isFinite(tick) && tick > 0 ? Math.floor(tick) % frames.length : 0]!,
      });
    });
  }

  function onChange(change: CliWatcherChange): void {
    const target = surface;
    if (target === null || !target.isLive()) return;
    draw(target, cardsOf(change.snapshot));
  }

  function hide(): void {
    unsubscribe?.();
    unsubscribe = null;
    const target = surface;
    surface = null;
    drawn = [];
    current = [];
    flashes = [];
    target?.stop();
  }

  return {
    show(next) {
      if (surface !== null) hide();
      surface = next;
      // Every filled slot plays from tick 0 and every empty slot gets the empty tile.
      drawn = SLOT_KEY_IDS.map(() => undefined);
      current = SLOT_KEY_IDS.map(() => null);
      flashes = SLOT_KEY_IDS.map(() => undefined);
      draw(next, cardsOf(watcher.snapshot()));
      unsubscribe = watcher.subscribe(onChange);
    },
    hide,
    flash(keyId) {
      const i = slotIndex.get(keyId);
      const target = surface;
      if (i === undefined || target === null || !target.isLive() || current[i] == null) return;
      const token = {};
      flashes[i] = token;
      target.play(keyId, {
        intervalMs,
        frame: (tick) => {
          const t = Number.isFinite(tick) && tick > 0 ? Math.floor(tick) : 0;
          if (t < STOPPED_FLASH_TICKS) return flashUri(Math.floor(t / STOPPED_PHASE_TICKS) % 2);
          if (flashes[i] === token) flashes[i] = undefined;
          const frames = current[i];
          if (frames == null || frames.length === 0) return EMPTY_SLOT_IMAGE;
          return frames[(t - STOPPED_FLASH_TICKS) % frames.length]!;
        },
      });
    },
    imageFor(keyId) {
      const i = slotIndex.get(keyId);
      if (i === undefined) return undefined;
      const card = cardsOf(watcher.snapshot())[i];
      return card == null ? EMPTY_SLOT_IMAGE : card.frames[0];
    },
  };
}
