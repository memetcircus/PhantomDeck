/**
 * Scrolling model name for the Stats Model key (frames and the timer that plays them).
 * The deck has no GIF support, so the scroll is frame-by-frame `setImage` calls on one timer.
 * Frames are built once per label and cached; a tick only picks the next prebuilt SVG.
 * The timer is owned by the Stats drawer: every tick asks `target()` first and stops itself
 * when the drawer is closed, the key is gone or work started, so it never draws over another screen.
 */
import { fitsSingleLine, gaugeSvg, INNER_LEFT, INNER_RIGHT, valueLine, VALUE_CENTER_Y } from "../images/gauge";
import { estimateWidth } from "../images/text-wrap";
import type { Pos } from "../layout/types";
import type { PollTimer } from "../health/poller";

/** Scroll font size (px). */
export const MARQUEE_FONT_SIZE = 26;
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

/** Frames for the Model key. A label that fits is one static, centered frame; unknown draws `--`. */
export function buildModelFrames(title: string, label: string | null | undefined, frameUri?: string): MarqueeFrames {
  const text = clean(label);
  const opts = frameUri === undefined ? {} : { frameUri };
  if (text === "" || fitsSingleLine(text)) return { frames: [gaugeSvg(title, text === "" ? null : text, undefined, undefined, opts)], animated: false };
  const textWidth = Math.ceil(estimateWidth(text.length, MARQUEE_FONT_SIZE) * WIDTH_SAFETY);
  const period = textWidth + MARQUEE_GAP_PX;
  const y = VALUE_CENTER_Y + MARQUEE_FONT_SIZE * 0.35;
  const clipId = "mq";
  const frameAt = (offset: number): string => {
    const layer =
      `<defs><clipPath id="${clipId}"><rect x="${INNER_LEFT}" y="44" width="${INNER_RIGHT - INNER_LEFT}" height="52"/></clipPath></defs>` +
      `<g clip-path="url(#${clipId})">` +
      valueLine(text, MARQUEE_FONT_SIZE, INNER_LEFT + 2 - offset, y, "start") +
      valueLine(text, MARQUEE_FONT_SIZE, INNER_LEFT + 2 + period - offset, y, "start") +
      `</g>`;
    return gaugeSvg(title, text, undefined, undefined, { ...opts, valueLayer: layer });
  };
  const first = frameAt(0);
  const frames: string[] = Array.from({ length: MARQUEE_HOLD_FRAMES }, () => first);
  for (let offset = MARQUEE_STEP_PX; offset < period; offset += MARQUEE_STEP_PX) frames.push(frameAt(offset));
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
