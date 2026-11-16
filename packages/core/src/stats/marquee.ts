/**
 * Scrolling model name for the Stats Model key (frames and the timer that plays them).
 * The deck has no GIF support, so the scroll is frame-by-frame `setImage` calls on one timer.
 * Frames are built once per label and cached; a tick only picks the next prebuilt SVG.
 * The timer is owned by the Stats drawer: every tick asks `target()` first and stops itself
 * when the drawer is closed, the key is gone or work started, so it never draws over another screen.
 */
import { fitsSingleLine, gaugeSvg, valueLine, VALUE_CENTER_Y } from "../images/gauge";
import { estimateWidth } from "../images/text-wrap";
import type { Pos } from "../layout/types";
import type { PollTimer } from "../health/poller";

/** Scroll font size (px). */
export const MARQUEE_FONT_SIZE = 28;
/** Horizontal window for the scrolling text (px at 144 scale), inside the bone frame. */
export const WINDOW_LEFT = 24;
export const WINDOW_RIGHT = 120;
/** Pixels moved per frame. */
export const MARQUEE_STEP_PX = 5;
/** Gap between the end of the text and the start of its next copy, in px. */
export const MARQUEE_GAP_PX = 36;
/** Frames the text rests at the start of each loop (about one second at the default interval). */
export const MARQUEE_HOLD_FRAMES = 9;
/** About 9 frames per second. */
export const MARQUEE_INTERVAL_MS = 110;
/**
 * Width estimate for the scroll period. A fixed per-character factor (bold system font, no font metrics
 * available in the plugin). It is 10% above the factor used for the fit test, so two copies of a text
 * that renders a little wider than estimated still do not touch.
 */
const WIDTH_SAFETY = 1.1;

export interface MarqueeFrames {
  /** Frame 0 is the resting frame the renderer draws. A static label has one frame. */
  frames: string[];
  /** True when the label does not fit and the frames scroll. */
  animated: boolean;
}

const clean = (label: string | null | undefined): string => (label ?? "").replace(/\s+/g, " ").trim();

/**
 * Scrolling text layers, one per frame: `MARQUEE_HOLD_FRAMES` copies of the resting layer, then one
 * layer per `MARQUEE_STEP_PX` until the text has moved one period (text width plus `MARQUEE_GAP_PX`).
 * Each layer holds only the characters whose estimated extent lies inside the window, as plain
 * `<text>` lines with `text-anchor="start"` at baseline `y`. The caller draws the bone frame on top.
 */
export function marqueeLayers(text: string, fontSize: number, y: number): string[] {
  const textWidth = Math.ceil(estimateWidth(text.length, fontSize) * WIDTH_SAFETY);
  const period = textWidth + MARQUEE_GAP_PX;
  const charW = estimateWidth(1, fontSize);
  /** The part of one copy of the text, starting at x, whose estimated extent lies inside the window. */
  const piece = (x: number): string => {
    let from = -1;
    let to = -1;
    for (let i = 0; i < text.length; i++) {
      if (x + i * charW >= WINDOW_LEFT && x + (i + 1) * charW <= WINDOW_RIGHT) {
        if (from < 0) from = i;
        to = i;
      }
    }
    return from < 0 ? "" : valueLine(text.slice(from, to + 1), fontSize, +(x + from * charW).toFixed(1), y, "start");
  };
  // No clip-path (the deck app ignores it): characters outside the window are not drawn, and the
  // bone frame is drawn over the layer.
  const layerAt = (offset: number): string => piece(WINDOW_LEFT - offset) + piece(WINDOW_LEFT + period - offset);
  const first = layerAt(0);
  const layers: string[] = Array.from({ length: MARQUEE_HOLD_FRAMES }, () => first);
  for (let offset = MARQUEE_STEP_PX; offset < period; offset += MARQUEE_STEP_PX) layers.push(layerAt(offset));
  return layers;
}

/** Frames for the Model key. A label that fits is one static, centered frame; unknown draws `--`. */
export function buildModelFrames(title: string, label: string | null | undefined, frameUri?: string): MarqueeFrames {
  const text = clean(label);
  const opts = frameUri === undefined ? {} : { frameUri };
  if (text === "" || fitsSingleLine(text)) return { frames: [gaugeSvg(title, text === "" ? null : text, undefined, undefined, opts)], animated: false };
  const y = VALUE_CENTER_Y + MARQUEE_FONT_SIZE * 0.35;
  const cache = new Map<string, string>();
  const frames = marqueeLayers(text, MARQUEE_FONT_SIZE, y).map((layer) => {
    let svg = cache.get(layer);
    if (svg === undefined) {
      svg = gaugeSvg(title, text, undefined, undefined, { ...opts, valueLayer: layer });
      cache.set(layer, svg);
    }
    return svg;
  });
  return { frames, animated: true };
}

/** Frames cached per label, so a redraw or a tick never rebuilds the SVG text. */
export function createModelFrameCache(title: string, frameUri: () => string | undefined) {
  let label: string | null | undefined;
  let cached: MarqueeFrames | undefined;
  return {
    get(next: string | null | undefined): MarqueeFrames {
      if (cached === undefined || next !== label) {
        label = next;
        cached = buildModelFrames(title, next, frameUri());
      }
      return cached;
    },
  };
}

export interface ModelMarqueeOptions {
  timer: PollTimer;
  /** Where to draw, or undefined when nothing may be drawn: drawer closed, key not visible or work active. Read on every tick. */
  target(): Pos | undefined;
  /** The current frames. A new object means a new label, and the scroll restarts. */
  frames(): MarqueeFrames;
  draw(pos: Pos, svg: string): void;
  intervalMs?: number;
}

export interface ModelMarquee {
  /** Starts or stops the timer from the current target and frames. Call after any state change. */
  sync(): void;
  stop(): void;
  isRunning(): boolean;
}

export function createModelMarquee(opts: ModelMarqueeOptions): ModelMarquee {
  const intervalMs = opts.intervalMs ?? MARQUEE_INTERVAL_MS;
  let handle: unknown = null;
  let index = 0;
  let playing: MarqueeFrames | undefined;

  function stop(): void {
    if (handle !== null) opts.timer.clearInterval(handle);
    handle = null;
  }
  function tick(): void {
    const pos = opts.target();
    const frames = opts.frames();
    if (pos === undefined || !frames.animated) {
      stop();
      return;
    }
    if (frames !== playing) {
      playing = frames;
      index = 0;
    }
    index = (index + 1) % frames.frames.length;
    opts.draw(pos, frames.frames[index]!);
  }
  return {
    sync() {
      const frames = opts.frames();
      if (opts.target() === undefined || !frames.animated) {
        stop();
        return;
      }
      if (handle === null) {
        playing = frames;
        index = 0;
        handle = opts.timer.setInterval(tick, intervalMs);
      }
    },
    stop,
    isRunning: () => handle !== null,
  };
}
