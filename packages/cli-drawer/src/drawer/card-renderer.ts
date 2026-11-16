/**
 * Session card images of the Kiro_CLI_Drawer (R10, design "Card rendering").
 *
 * Pure, no I/O and no logging: the card name may be a session title, which
 * must not reach the logger above debug (R28.3), so nothing here logs at all.
 *
 * Rendering rules proven on the deck by the Stats keys:
 * - SVG strings, sent as data URIs at runtime.
 * - Every text line is its own `<text>` element (no `<tspan>`), bold white.
 * - The bone frame `<image>` is drawn last, on top of the text.
 * - The deck ignores `clip-path`, so text stays inside the inner area of the
 *   frame by layout: the name uses the core marquee window (x 24 to 120).
 *
 * This task draws the `idle` card. The `waiting` blink, the `working` strip
 * (task 7.7) and the past time badge (task 9.7) add their layers later; until
 * then those states draw the name with no status line.
 */
import { posix } from "node:path";
import {
  estimateWidth,
  marqueeLayers,
  MARQUEE_WINDOW_LEFT,
  MARQUEE_WINDOW_RIGHT,
  normalTileSvg,
  valueLine,
} from "@phantomdeck/core";
import type { CardState } from "../model/order";

/** Fallback card name when the session has no title and no folder (R10.2). */
export const CARD_NAME_FALLBACK = "CLI";
/** Name line: baseline y and font size (design "Card rendering"). */
export const NAME_Y = 58;
export const NAME_FONT_SIZE = 24;
/** Status line baseline y and font size. */
export const STATUS_Y = 92;
export const STATUS_FONT_SIZE = 18;
/** Status label of an `idle` card (R10.6). */
export const IDLE_LABEL = "idle";
/** Most cached card frame sets; the oldest is dropped beyond it. */
export const CARD_CACHE_LIMIT = 64;

const WINDOW_WIDTH = MARQUEE_WINDOW_RIGHT - MARQUEE_WINDOW_LEFT;

/** Collapse whitespace runs and trim. */
const clean = (s: string | null | undefined): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");

/**
 * Card name (R10.2, design Open Question 18): the trimmed `title`, else the
 * base name of the session folder (`workspacePaths[0]`), else `CLI`. No other
 * session text is used (R10.9).
 */
export function cardName(title: string | null | undefined, folder: string | null | undefined): string {
  const t = clean(title);
  if (t !== "") return t;
  const f = typeof folder === "string" ? folder.trim() : "";
  const base = f === "" ? "" : clean(posix.basename(f));
  return base !== "" && base !== "/" ? base : CARD_NAME_FALLBACK;
}

/** True when `name` fits the marquee window as one static line. */
export function nameFits(name: string): boolean {
  return estimateWidth(name.length, NAME_FONT_SIZE) <= WINDOW_WIDTH;
}

/** What a card shows. Only these two facts reach the image. */
export interface CardSpec {
  readonly name: string;
  readonly state: CardState;
}

/** Prebuilt frames of one card. Frame 0 is the resting frame. */
export interface CardFrames {
  readonly frames: readonly string[];
  /** True when the frames differ over time (a marquee). */
  readonly animated: boolean;
}

function statusLayer(state: CardState): string {
  return state === "idle" ? valueLine(IDLE_LABEL, STATUS_FONT_SIZE, 72, STATUS_Y) : "";
}

/** Name layers: one centered static line, or the marquee layers for a wide name (R10.3). */
function nameLayers(name: string): string[] {
  if (nameFits(name)) return [valueLine(name, NAME_FONT_SIZE, 72, NAME_Y)];
  return marqueeLayers(name, NAME_FONT_SIZE, NAME_Y);
}

/** Builds the frames of one card. `frameUri` is the bone frame PNG data URI (R10.1). */
export function buildCardFrames(spec: CardSpec, frameUri: string | undefined): CardFrames {
  const status = statusLayer(spec.state);
  const byLayer = new Map<string, string>();
  const frames = nameLayers(spec.name).map((layer) => {
    let svg = byLayer.get(layer);
    if (svg === undefined) {
      // Layers: background, name, status, then the bone frame on top (normalTileSvg draws it last).
      svg = normalTileSvg(layer + status, frameUri);
      byLayer.set(layer, svg);
    }
    return svg;
  });
  return { frames, animated: frames.length > 1 };
}

export interface CardRendererOptions {
  /**
   * Bone frame data URI, read once by the plugin (core `createStatsFrameLoader`
   * on the built `stats-frame.png`). Undefined draws the neon outline.
   */
  frameUri: () => string | undefined;
}

export interface CardRenderer {
  /** Cached frames for a card. */
  frames(spec: CardSpec): CardFrames;
  /** The frame for animation tick `tick` (name offset `tick mod nameFrames`). */
  frame(spec: CardSpec, tick: number): string;
}

/** Card renderer with frames cached per `(name, state)`; a tick picks a prebuilt frame and builds no SVG. */
export function createCardRenderer(opts: CardRendererOptions): CardRenderer {
  const cache = new Map<string, CardFrames>();
  const frames = (spec: CardSpec): CardFrames => {
    const key = `${spec.state}\u0000${spec.name}`;
    let hit = cache.get(key);
    if (hit === undefined) {
      hit = buildCardFrames(spec, opts.frameUri());
      if (cache.size >= CARD_CACHE_LIMIT) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(key, hit);
    }
    return hit;
  };
  return {
    frames,
    frame(spec, tick) {
      const f = frames(spec).frames;
      const i = Number.isFinite(tick) && tick > 0 ? Math.floor(tick) % f.length : 0;
      return f[i]!;
    },
  };
}
