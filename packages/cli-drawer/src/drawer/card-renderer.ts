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
 * States (R10.4 to R10.6):
 * - `idle`: the name and the `idle` label.
 * - `waiting`: a static `APPROVE?` label (x 24 to 120 by width estimate) and the whole card blinks orange-red, two frames of `BLINK_TICKS`
 *   ticks each (500 ms at the 100 ms card tick), under the name and the frame.
 * - `working`: a static `WORKING` label and a purple strip sliding
 *   `STRIP_STEP_PX` per tick along the bottom, inside the marquee window
 *   (x 24 to 120), wrapping at the right edge. The deck ignores `clip-path`,
 *   so the wrapped part is a second rect starting at the left edge.
 * - Stopped_Flash (R32.10): `stoppedFrame(phase)`, white with a red
 *   `STOPPED` label and red with a white label, `STOPPED_PHASE_TICKS` ticks
 *   each, for `STOPPED_FLASH_TICKS` ticks after a sent Interrupt_Key.
 * - `past` (R10.7): the name and the time badge (`timeBadge`, R11) on the
 *   status line, over a dark `PAST_DIM` layer that dims the tile background,
 *   so past cards look dimmer than live cards while the text stays pure bold
 *   white.
 *
 * The frame list of a card repeats every `frames.length` ticks. Its length is
 * a multiple of the state's period (10 ticks for the blink, 24 for the strip),
 * so the slot view can index it with `tick mod length`. A scrolling name holds
 * its resting frame a little longer to reach that multiple.
 */
import { posix } from "node:path";
import {
  escapeXml,
  estimateWidth,
  marqueeLayers,
  MARQUEE_WINDOW_LEFT,
  MARQUEE_WINDOW_RIGHT,
  normalTileSvg,
  valueLine,
} from "@phantomdeck/core";
// `escapeXml` runs inside `valueLine`, so the REC label is escaped like every card line.
import type { CardState } from "../model/order";

/** Fallback card name when the session has no title and no folder (R10.2). */
export const CARD_NAME_FALLBACK = "CLI";
/** Name line: baseline y and font size (design "Card rendering"). */
export const NAME_Y = 68;
/** Same size as the scrolling Stats Model value (core `MARQUEE_FONT_SIZE`). */
export const NAME_FONT_SIZE = 28;
/**
 * Status line baseline y and font size, in the empty bottom area above the
 * inner bottom of the bone frame (y 21 to 125). `APPROVE?` is 8 characters
 * and 96 px / (8 x 0.58) is 20.7, so it gets the largest size that fits (20).
 */
export const STATUS_Y = 114;
export const STATUS_FONT_SIZE = 22;
export const WAITING_FONT_SIZE = 20;
/** Working strip of a card sits between the name and the status line. */
export const CARD_STRIP_Y = 80;

/** Card backgrounds: vertical gradients `[top, bottom]`, dark enough for bold white text. */
export type Gradient = readonly [string, string];
export const LIVE_BG: Gradient = ["#3b1a5e", "#14061f"];
export const PAST_BG: Gradient = ["#3d4f66", "#161d29"];
export const MODEL_FAMILY_BG = {
  claude: ["#8f3b1c", "#2e1208"],
  gpt: ["#12706a", "#06241f"],
  grok: ["#2f46b0", "#0c1233"],
  auto: LIVE_BG,
  other: ["#4d4d55", "#1c1c21"],
} as const satisfies Record<string, Gradient>;
export type ModelFamily = keyof typeof MODEL_FAMILY_BG;
/** Up and Down keys share one colour (dark gold) that no model family uses. */
export const PAGER_BG: Gradient = ["#7d5d14", "#2a1d05"];
/** Family of a model, from its `model_id`. */
export function modelFamily(modelId: string | undefined): ModelFamily {
  const id = (modelId ?? "").trim().toLowerCase();
  if (id.startsWith("claude")) return "claude";
  if (id.startsWith("gpt")) return "gpt";
  if (id.startsWith("grok")) return "grok";
  if (id === "auto") return "auto";
  return "other";
}
/** Full-key vertical gradient drawn first in the body, over the tile's own gradient. */
function bgLayer(g: Gradient): string {
  return (
    `<defs><linearGradient id="cbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${g[0]}"/><stop offset="1" stop-color="${g[1]}"/></linearGradient></defs>` +
    `<rect x="0" y="0" width="144" height="144" fill="url(#cbg)"/>`
  );
}
/** Status label of an `idle` card (R10.6). */
export const IDLE_LABEL = "idle";
/** Status label of a `working` card (R10.5). */
export const WORKING_LABEL = "WORKING";
/** Status label of a `waiting` card: invites the user to answer in the terminal; the deck never approves (Model A). */
export const WAITING_LABEL = "APPROVE?";
/** Dark layer of a `past` card, under the text and the frame (dimmer than live cards). */
export const PAST_DIM = { fill: "#000000", opacity: 0.45 } as const;
/** Ticks per blink frame of a `waiting` card (R10.4; design "Contributed-key animation tick"). */
export const BLINK_TICKS = 5;
/** Blink fills: frame A, then frame B (design "Card blink colors"). */
export const BLINK_FILLS = ["#ff5a1f", "#6e1406"] as const;
/** Working strip (design "Working strip"): a 36 x 6 px bar at y 112. */
export const STRIP_WIDTH = 36;
export const STRIP_HEIGHT = 6;
export const STRIP_Y = 112;
export const STRIP_STEP_PX = 4;
export const STRIP_FILL = "#8a4dff";
export const STRIP_OPACITY = 0.8;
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

/** What a card shows. Only these facts reach the image. */
export interface CardSpec {
  readonly name: string;
  readonly state: CardState;
  /** Time badge of a `past` card (`timeBadge`); ignored for live states. */
  readonly badge?: string;
  /** Optional small title line at the top (Crew cards: the activity date). Absent: nothing is drawn. */
  readonly dateBadge?: string;
  /** Optional background gradient. Absent: `LIVE_BG` (`PAST_BG` for a past card). */
  readonly bg?: Gradient;
}

/** Date badge line: bold white, centered, in the empty band between the frame top (y 21) and the name (cap top about y 48). */
export const DATE_BADGE_Y = 40;
export const DATE_BADGE_FONT_SIZE = 16;
/** Crew cards (`dateBadge` set): name baseline centred between the badge (bottom y 40) and the status text (cap top about y 98), and the working strip below it. */
export const CREW_NAME_Y = 80;
export const CREW_STRIP_Y = 88;

/** Prebuilt frames of one card. Frame 0 is the resting frame. */
export interface CardFrames {
  readonly frames: readonly string[];
  /** True when the frames differ over time (a marquee, the blink or the strip). */
  readonly animated: boolean;
}

/** Strip positions per pass: the window width over the step. */
export const STRIP_FRAMES = WINDOW_WIDTH / STRIP_STEP_PX;

function statusLayer(state: CardState, badge: string | undefined): string {
  if (state === "past") return badge === undefined || badge === "" ? "" : valueLine(badge, STATUS_FONT_SIZE, 72, STATUS_Y);
  if (state === "idle") return valueLine(IDLE_LABEL, STATUS_FONT_SIZE, 72, STATUS_Y);
  if (state === "working") return valueLine(WORKING_LABEL, STATUS_FONT_SIZE, 72, STATUS_Y);
  if (state === "waiting") return valueLine(WAITING_LABEL, WAITING_FONT_SIZE, 72, STATUS_Y);
  return "";
}

/** Full-card blink fill of phase `phase` (0 or 1), drawn under the text and the frame. */
function blinkLayer(phase: number): string {
  return `<rect x="0" y="0" width="144" height="144" fill="${BLINK_FILLS[phase % 2]}"/>`;
}

const stripRect = (x: number, width: number, y: number): string =>
  `<rect x="${x}" y="${y}" width="${width}" height="${STRIP_HEIGHT}" fill="${STRIP_FILL}" fill-opacity="${STRIP_OPACITY}"/>`;

/**
 * The strip at position `step` (0 to `STRIP_FRAMES - 1`). Its left edge is
 * `24 + 4 * step`; the part past x 120 wraps to x 24, so no pixel leaves the
 * window (R10.5).
 */
export function stripLayer(step: number, y: number = STRIP_Y): string {
  const left = MARQUEE_WINDOW_LEFT + ((((step * STRIP_STEP_PX) % WINDOW_WIDTH) + WINDOW_WIDTH) % WINDOW_WIDTH);
  const right = left + STRIP_WIDTH;
  if (right <= MARQUEE_WINDOW_RIGHT) return stripRect(left, STRIP_WIDTH, y);
  const over = right - MARQUEE_WINDOW_RIGHT;
  return stripRect(left, STRIP_WIDTH - over, y) + stripRect(MARQUEE_WINDOW_LEFT, over, y);
}

/** Ticks after which the state layer repeats: 10 for the blink, 24 for the strip, else 1. */
function statePeriod(state: CardState): number {
  if (state === "waiting") return 2 * BLINK_TICKS;
  if (state === "working") return STRIP_FRAMES;
  return 1;
}

/** Layers of the state at tick `t`: below the name (`under`) and above the status line (`over`). */
function stateLayers(state: CardState, t: number, stripY: number = CARD_STRIP_Y): { under: string; over: string } {
  if (state === "waiting") return { under: blinkLayer(Math.floor(t / BLINK_TICKS) % 2), over: "" };
  if (state === "working") return { under: "", over: stripLayer(t % STRIP_FRAMES, stripY) };
  if (state === "past") {
    return { under: `<rect x="0" y="0" width="144" height="144" fill="${PAST_DIM.fill}" fill-opacity="${PAST_DIM.opacity}"/>`, over: "" };
  }
  return { under: "", over: "" };
}

/** Name layers: one centered static line, or the marquee layers for a wide name (R10.3). */
function nameLayers(name: string, y: number = NAME_Y): string[] {
  if (nameFits(name)) return [valueLine(name, NAME_FONT_SIZE, 72, y)];
  return marqueeLayers(name, NAME_FONT_SIZE, y);
}

/** Builds the frames of one card. `frameUri` is the bone frame PNG data URI (R10.1). */
export function buildCardFrames(spec: CardSpec, frameUri: string | undefined): CardFrames {
  const status = statusLayer(spec.state, spec.badge);
  const period = statePeriod(spec.state);
  const crew = spec.dateBadge !== undefined;
  const names = nameLayers(spec.name, crew ? CREW_NAME_Y : NAME_Y);
  const date = spec.dateBadge === undefined || spec.dateBadge === "" ? "" : valueLine(spec.dateBadge, DATE_BADGE_FONT_SIZE, 72, DATE_BADGE_Y);
  const bg = bgLayer(spec.bg ?? (spec.state === "past" ? PAST_BG : LIVE_BG));
  // Pad with resting frames up to a multiple of the period, so every tick
  // `t mod length` lands on the state phase `t mod period`.
  const length = Math.ceil(names.length / period) * period;
  const layers = [...Array.from({ length: length - names.length }, () => names[0]!), ...names];
  const bySvg = new Map<string, string>();
  const frames = layers.map((name, t) => {
    const { under, over } = stateLayers(spec.state, t, crew ? CREW_STRIP_Y : CARD_STRIP_Y);
    // Layers: background, state fill, name, status, strip, then the bone frame on top (normalTileSvg draws it last).
    const body = bg + under + date + name + status + over;
    let svg = bySvg.get(body);
    if (svg === undefined) {
      svg = normalTileSvg(body, frameUri);
      bySvg.set(body, svg);
    }
    return svg;
  });
  return { frames, animated: new Set(frames).size > 1 };
}

/** Current-model outline (R19.6, design "Card rendering"): lavender, inside the frame's inner area. */
export const CURRENT_OUTLINE = { x: 20, y: 20, size: 104, r: 14, stroke: "#c9a7ff", width: 4 } as const;
/** Rate line of a model card: the status line position. */
export const RATE_Y = STATUS_Y;
export const RATE_FONT_SIZE = STATUS_FONT_SIZE;

/** What a model card shows: its short name, the rate text and whether it is the current model. */
export interface ModelCardSpec {
  readonly name: string;
  /** `formatRate(rate_multiplier)`; empty draws no rate line. */
  readonly rate: string;
  readonly current: boolean;
  /** `model_id`, which picks the background colour (`modelFamily`). */
  readonly modelId?: string;
}

const currentOutline = (): string => {
  const o = CURRENT_OUTLINE;
  return `<rect x="${o.x}" y="${o.y}" width="${o.size}" height="${o.size}" rx="${o.r}" ry="${o.r}" fill="none" stroke="${o.stroke}" stroke-width="${o.width}"/>`;
};

/**
 * Frames of one model card (R19.5, R19.6): the name line (static when it
 * fits the window x 24 to 120, else the core marquee layers), the rate line,
 * the lavender outline when current, then the bone frame on top. One
 * `<text>` per line, bold white, no `<tspan>`, no `clip-path`.
 */
export function buildModelCardFrames(spec: ModelCardSpec, frameUri: string | undefined): CardFrames {
  const rate = spec.rate === "" ? "" : valueLine(spec.rate, RATE_FONT_SIZE, 72, RATE_Y);
  const outline = spec.current ? currentOutline() : "";
  const bg = bgLayer(MODEL_FAMILY_BG[modelFamily(spec.modelId)]);
  const bySvg = new Map<string, string>();
  const frames = nameLayers(spec.name).map((name) => {
    const body = bg + name + rate + outline;
    let svg = bySvg.get(body);
    if (svg === undefined) {
      svg = normalTileSvg(body, frameUri);
      bySvg.set(body, svg);
    }
    return svg;
  });
  return { frames, animated: new Set(frames).size > 1 };
}

/** Dark overlay of a dimmed Up or Down key (R19.4), drawn under the bone frame. */
export const DIM_OVERLAY = { fill: "#000000", opacity: 0.6 } as const;
/** Label line of the Up and Down keys. */
export const PAGER_FONT_SIZE = 22;
export const PAGER_LABEL_Y = 104;

/** Arrow of the Up (`up`) or Down (`down`) key, as a filled path inside x 48 to 96, y 32 to 76. */
function pagerArrow(dir: "up" | "down"): string {
  const d = dir === "up" ? "M72 32 L96 76 L48 76 Z" : "M48 32 L96 32 L72 76 Z";
  return `<path d="${d}" fill="#ffffff"/>`;
}

/**
 * The Up or Down key of the Model_Drawer: an arrow, a bold white `Up` or
 * `Down` line, and when `dimmed` (first or last page, R19.4) a dark overlay
 * over both. The bone frame is drawn last.
 */
export function pagerSvg(dir: "up" | "down", dimmed: boolean, frameUri: string | undefined): string {
  const label = valueLine(dir === "up" ? "Up" : "Down", PAGER_FONT_SIZE, 72, PAGER_LABEL_Y);
  const overlay = dimmed
    ? `<rect x="0" y="0" width="144" height="144" fill="${DIM_OVERLAY.fill}" fill-opacity="${DIM_OVERLAY.opacity}"/>`
    : "";
  return normalTileSvg(bgLayer(PAGER_BG) + pagerArrow(dir) + label + overlay, frameUri);
}

/** Label of the Voice key while it records (R8.5, design "Card rendering"). */
export const REC_LABEL = "REC";
export const REC_FONT_SIZE = 24;
/** REC label baseline and left edge; the red dot sits left of it. */
export const REC_Y = 121;
export const REC_X = 56;
export const REC_DOT = { cx: 42, cy: 113, r: 8, fill: "#ff2a2a" } as const;
/** Red tint over the inner area of the art; the band hides the art's `Voice` lettering. */
export const REC_TINT = { fill: "#ff1a1a", opacity: 0.4 } as const;
export const REC_BAND = { y: 96, height: 30, fill: "#2a0000", opacity: 0.85 } as const;
/** Inner area of a key frame: the art's vines and the bone frame lie outside it. */
const INNER = { x: 20, y: 20, size: 104, r: 14 } as const;

/**
 * The Voice key in its REC state (R18.1): the owner's `voice` art with a red
 * tint, a dark band, a red dot and a bold white `REC` line. Every overlay
 * stays inside the frame's inner area and the label inside x 24 to 120, so
 * nothing is drawn over the art's own frame. Without the art the key is a
 * red tile with the bone frame drawn last (`normalTileSvg`). One `<text>`
 * element, no `<tspan>`, no `clip-path`.
 */
export function voiceRecSvg(artUri: string | undefined, frameUri: string | undefined): string {
  return voiceOverlaySvg(artUri, frameUri, "rec");
}
/** Label and colors of the Voice key while the dictated text waits in the input (pending). */
export const SEND_LABEL = "SEND";
export const SEND_FONT_SIZE = 24;
export const SEND_TINT = { fill: "#22c55e", opacity: 0.3 } as const;
export const SEND_BAND = { y: 96, height: 30, fill: "#052a10", opacity: 0.85 } as const;
/** The Voice key in its pending state: the voice art with a green tint, a dark band and a bold white `SEND` line (same layout rules as REC, no dot). */
export function voicePendingSvg(artUri: string | undefined, frameUri: string | undefined): string {
  return voiceOverlaySvg(artUri, frameUri, "pending");
}
function voiceOverlaySvg(artUri: string | undefined, frameUri: string | undefined, mode: "rec" | "pending"): string {
  const rec = mode === "rec";
  const tintStyle = rec ? REC_TINT : SEND_TINT;
  const bandStyle = rec ? REC_BAND : SEND_BAND;
  const tint = `<rect x="${INNER.x}" y="${INNER.y}" width="${INNER.size}" height="${INNER.size}" rx="${INNER.r}" ry="${INNER.r}" fill="${tintStyle.fill}" fill-opacity="${tintStyle.opacity}"/>`;
  const left = MARQUEE_WINDOW_LEFT;
  const band = `<rect x="${left}" y="${bandStyle.y}" width="${WINDOW_WIDTH}" height="${bandStyle.height}" rx="6" ry="6" fill="${bandStyle.fill}" fill-opacity="${bandStyle.opacity}"/>`;
  const dot = !rec ? "" : `<circle cx="${REC_DOT.cx}" cy="${REC_DOT.cy}" r="${REC_DOT.r}" fill="${REC_DOT.fill}"/>`;
  const label = rec
    ? valueLine(REC_LABEL, REC_FONT_SIZE, REC_X, REC_Y, "start")
    : valueLine(SEND_LABEL, SEND_FONT_SIZE, 72, REC_Y, "middle");
  const overlay = tint + band + dot + label;
  if (artUri === undefined) return normalTileSvg(overlay, frameUri);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="144" height="144" viewBox="0 0 144 144">` +
    `<image x="0" y="0" width="144" height="144" href="${artUri}" xlink:href="${artUri}"/>` +
    overlay +
    `</svg>`
  );
}

/** Stopped_Flash label (R32.10, design "Resolved values"). */
export const STOPPED_LABEL = "STOPPED";
export const STOPPED_FONT_SIZE = 20;
/** Baseline of the label: centered on the key. */
export const STOPPED_Y = 79;
/** Flash colors: phase 0 is white with a red label, phase 1 red with a white label. */
export const STOPPED_COLORS = [
  { fill: "#ffffff", text: "#c00000" },
  { fill: "#c00000", text: "#ffffff" },
] as const;
/** Ticks per flash phase, and the whole flash in 100 ms key ticks (1000 ms). */
export const STOPPED_PHASE_TICKS = 2;
export const STOPPED_FLASH_TICKS = 10;

/**
 * One Stopped_Flash frame (R32.10): a full-key fill, one bold `STOPPED` line
 * centered inside x 24 to 120, and the bone frame on top. `phase` 0 is white
 * with a red label, 1 is red with a white label; other values wrap. No session
 * text is drawn.
 */
export function stoppedSvg(phase: number, frameUri: string | undefined): string {
  const c = STOPPED_COLORS[((Math.floor(phase) % 2) + 2) % 2]!;
  const fill = `<rect x="0" y="0" width="144" height="144" fill="${c.fill}"/>`;
  const label =
    `<text x="72" y="${STOPPED_Y}" font-family="system-ui, -apple-system, sans-serif" font-weight="bold" ` +
    `text-anchor="middle" font-size="${STOPPED_FONT_SIZE}" fill="${c.text}">${escapeXml(STOPPED_LABEL)}</text>`;
  return normalTileSvg(fill + label, frameUri);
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
  /** The frame for animation tick `tick` (`tick mod frames.length`; name, blink and strip phases together). */
  frame(spec: CardSpec, tick: number): string;
  /** Cached Stopped_Flash frame of `phase` (0 white, 1 red). */
  stoppedFrame(phase: number): string;
}

/** The cache key of a card: state, name and, for a past card, its badge. */
export function cardKey(spec: CardSpec): string {
  const base = spec.state === "past" ? `${spec.state}\u0000${spec.name}\u0000${spec.badge ?? ""}` : `${spec.state}\u0000${spec.name}`;
  return spec.dateBadge === undefined && spec.bg === undefined ? base : `${base}\u0000${spec.dateBadge ?? ""}\u0000${spec.bg?.join(",") ?? ""}`;
}

/** Card renderer with frames cached per `(name, state, badge)`; a tick picks a prebuilt frame and builds no SVG. */
export function createCardRenderer(opts: CardRendererOptions): CardRenderer {
  const cache = new Map<string, CardFrames>();
  const frames = (spec: CardSpec): CardFrames => {
    const key = cardKey(spec);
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
  const stopped: (string | undefined)[] = [];
  return {
    frames,
    stoppedFrame(phase) {
      const i = ((Math.floor(Number.isFinite(phase) ? phase : 0) % 2) + 2) % 2;
      return (stopped[i] ??= stoppedSvg(i, opts.frameUri()));
    },
    frame(spec, tick) {
      const f = frames(spec).frames;
      const i = Number.isFinite(tick) && tick > 0 ? Math.floor(tick) % f.length : 0;
      return f[i]!;
    },
  };
}

/** Tangent key labels (R8.5, R22.2): the off tile and the on state (marked ↯ by a path). */
export const TANGENT_OFF_LABEL = "Tangent";
export const TANGENT_ON_LABEL = "TANGENT";
export const TANGENT_OFF_FONT_SIZE = 22;
export const TANGENT_OFF_Y = 80;
export const TANGENT_ON_FONT_SIZE = 20;
export const TANGENT_ON_Y = 98;
/**
 * The ↯ mark (downwards zigzag arrow) as SVG paths, inside x 62 to 83 and
 * y 26 to 72. A path, not the U+21AF glyph, because the key font may lack it.
 */
export const TANGENT_MARK_SVG =
  `<path d="M62 28 L82 44 L62 52 L71.6 64.8" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>` +
  `<path d="M76.4 71.2 L66 69 L77.2 60.6 Z" fill="#ffffff"/>`;

/** What the Tangent key shows; mirrors `TangentKeyView` (model/tangent.ts). */
export interface TangentFrameSpec {
  readonly on: boolean;
  readonly activity: "blink" | "strip" | "none";
}

/**
 * The frames of the Tangent key, one per `CARD_TICK_MS` tick (R22.2, R22.7
 * to R22.10):
 * - off with no activity: the owner's `tanjent` art (wrapped in an SVG), or a
 *   tile with a bold white `Tangent` line when the art is missing; one frame.
 * - on: a tile with the ↯ path and a bold white `TANGENT` line.
 * - `blink`: the card blink fills (`BLINK_FILLS`), `BLINK_TICKS` ticks each,
 *   under the label; 10 frames.
 * - `strip`: the card working strip over the label; `STRIP_FRAMES` frames.
 * Any activity draws the generated tile (off: `Tangent`, on: ↯ `TANGENT`)
 * with the bone frame drawn last. One `<text>` per line, no `<tspan>`, no
 * `clip-path`, text inside x 24 to 120. No session text is drawn.
 */
export function tangentFrames(spec: TangentFrameSpec, artUri: string | undefined, frameUri: string | undefined): string[] {
  const label = spec.on
    ? TANGENT_MARK_SVG + valueLine(TANGENT_ON_LABEL, TANGENT_ON_FONT_SIZE, 72, TANGENT_ON_Y)
    : valueLine(TANGENT_OFF_LABEL, TANGENT_OFF_FONT_SIZE, 72, TANGENT_OFF_Y);
  if (spec.activity === "none") {
    if (!spec.on && artUri !== undefined) {
      return [
        `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="144" height="144" viewBox="0 0 144 144">` +
          `<image x="0" y="0" width="144" height="144" href="${artUri}" xlink:href="${artUri}"/>` +
          `</svg>`,
      ];
    }
    return [normalTileSvg(label, frameUri)];
  }
  if (spec.activity === "blink") {
    const phases = [0, 1].map((p) => normalTileSvg(blinkLayer(p) + label, frameUri));
    return Array.from({ length: 2 * BLINK_TICKS }, (_, t) => phases[Math.floor(t / BLINK_TICKS) % 2]!);
  }
  return Array.from({ length: STRIP_FRAMES }, (_, t) => normalTileSvg(label + stripLayer(t), frameUri));
}
/** Approval_Pulse (R23, design "Resolved values"): eight frames, 165 ms each, a 1320 ms cycle. The key breathes from dim (frame 0) to its normal brightness with a faint white glow (frame 4) and back. See docs/spec-deviations.md. */
export const PULSE_DIM_FILL = "#000000";
export const PULSE_GLOW_FILL = "#ffffff";
/** Dark overlay opacity per frame: 0.55 at the low point, 0 at the peak. */
export const PULSE_DIM_OPACITIES = [0.55, 0.42, 0.2, 0.06, 0, 0.06, 0.2, 0.42] as const;
/** White glow opacity per frame: only the peak frame has one. */
export const PULSE_GLOW_OPACITIES = [0, 0, 0, 0, 0.16, 0, 0, 0] as const;
export const PULSE_FRAME_MS = 165;
/** Label of the generated opener tile when the `kiro_cli` art is missing. */
export const PULSE_FALLBACK_LABEL = "Kiro CLI";
/**
 * The Approval_Pulse frames of the opener keys (R23.1, R23.5): the owner's
 * art with a black overlay over the inner area at each opacity of
 * `PULSE_DIM_OPACITIES` and a white glow at the peak (`PULSE_GLOW_OPACITIES`).
 * Zero-opacity overlays are left out. Without the art the frames are a
 * `Kiro CLI` tile with the bone frame drawn last.
 * Image overlays and rects only: no `<tspan>`, no `clip-path`.
 */
export function pulseFrames(artUri: string | undefined, frameUri: string | undefined): string[] {
  const rect = (fill: string, opacity: number): string =>
    opacity === 0
      ? ""
      : `<rect x="${INNER.x}" y="${INNER.y}" width="${INNER.size}" height="${INNER.size}" rx="${INNER.r}" ry="${INNER.r}" fill="${fill}" fill-opacity="${opacity}"/>`;
  return PULSE_DIM_OPACITIES.map((dim, i) => {
    const overlay = rect(PULSE_DIM_FILL, dim) + rect(PULSE_GLOW_FILL, PULSE_GLOW_OPACITIES[i]!);
    if (artUri === undefined) return normalTileSvg(valueLine(PULSE_FALLBACK_LABEL, 22, 72, 80) + overlay, frameUri);
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="144" height="144" viewBox="0 0 144 144">` +
      `<image x="0" y="0" width="144" height="144" href="${artUri}" xlink:href="${artUri}"/>` +
      overlay +
      `</svg>`
    );
  });
}
