/** Stats gauge key image (R26.2, R26.5). Pure, no I/O. */
import { DEFAULT_THRESHOLDS, type Thresholds } from "../config/defaults.js";
import { severity } from "../health/mood.js";
import { escapeXml, normalTileSvg } from "./placeholder.js";
import { estimateWidth, wrapLabel } from "./text-wrap.js";

/** Bar color steps, as fractions in [0, 1]. */
export interface GaugeSteps {
  worried: number;
  onfire: number;
}

/** Context % gauge: the fraction is the percentage / 100, so the steps are the context thresholds / 100. */
export function contextGaugeSteps(t: Readonly<Thresholds> = DEFAULT_THRESHOLDS): GaugeSteps {
  return { worried: t.ctxWorried / 100, onfire: t.ctxOnfire / 100 };
}

/** Media count gauge: the fraction is count / 100, so the steps are the media thresholds / 100. */
export function mediaGaugeSteps(t: Readonly<Thresholds> = DEFAULT_THRESHOLDS): GaugeSteps {
  return { worried: t.mediaWorried / 100, onfire: t.mediaOnfire / 100 };
}

export const GAUGE_COLORS = Object.freeze({
  lavender: "#c9a7ff",
  orange: "#ff8c1a",
  red: "#ff2e3d",
});

export const UNKNOWN_VALUE = "--";

/** Bar track geometry. */
// Inner area of the bone frame (assets/icons/frame.png at 144 px), measured from its alpha:
// x 19..124, y 21..125. Text and bar stay inside it so the bones do not cover them.
export const INNER_LEFT = 20;
export const INNER_RIGHT = 124;
export const BAR_X = 24;
export const BAR_Y = 104;
export const BAR_WIDTH = 96;
export const BAR_HEIGHT = 12;
/** Widest value text that fits between the bones. */
export const VALUE_MAX_WIDTH = 98;
export const VALUE_CENTER_Y = 70;

const TITLE_FONT_SIZE = 15;
const VALUE_FONT_SIZES = [40, 34, 28] as const;
const TEXT_COLOR = "#f3e6ff";
const OUTLINE = "#14061f";
const TRACK = "#14061f";
const ELLIPSIS = "\u2026";
// Runtime SVG text with the system UI font. The idea (not code) comes from the read-only
// reference musedeck (Apache-2.0), whose runtime SVG digits render on the deck.
const FONT = 'font-family="system-ui, -apple-system, sans-serif" font-weight="bold" text-anchor="middle"';

/** Fraction clamped to [0, 1]. NaN and undefined mean no bar and give undefined. */
export function clampFraction(fraction: number | undefined): number | undefined {
  if (fraction === undefined || Number.isNaN(fraction)) return undefined;
  return Math.min(1, Math.max(0, fraction));
}

/** Bar color for a fraction: lavender below worried, orange from worried, red from onfire. */
export function gaugeColor(fraction: number, steps: GaugeSteps = contextGaugeSteps()): string {
  const f = clampFraction(fraction) ?? 0;
  const s = severity(f, steps.worried, steps.onfire);
  return s === 2 ? GAUGE_COLORS.red : s === 1 ? GAUGE_COLORS.orange : GAUGE_COLORS.lavender;
}

/** Filled bar width in px for a clamped fraction. */
export function barFillWidth(fraction: number): number {
  return Math.round(BAR_WIDTH * fraction * 100) / 100;
}

function titleText(title: string): string {
  const text = title.replace(/\s+/g, " ").trim().toUpperCase();
  const limit = Math.floor(VALUE_MAX_WIDTH / estimateWidth(1, TITLE_FONT_SIZE) + 1e-9);
  const line = text.length <= limit ? text : text.slice(0, limit - 1).trimEnd() + ELLIPSIS;
  return `<text x="72" y="40" ${FONT} font-size="${TITLE_FONT_SIZE}" letter-spacing="1" fill="${TEXT_COLOR}" fill-opacity="0.85">${escapeXml(line)}</text>`;
}

/** True when `text` fits on one line at the smallest single-line value size. */
export function fitsSingleLine(text: string): boolean {
  return estimateWidth(text.length, VALUE_FONT_SIZES[VALUE_FONT_SIZES.length - 1]!) <= VALUE_MAX_WIDTH;
}
const PAINT = `fill="${TEXT_COLOR}" stroke="${OUTLINE}" stroke-width="3" paint-order="stroke"`;
/** One `<text>` line. Every line is its own element: the deck's SVG renderer is not known to draw `<tspan>` with its own x and y. */
export function valueLine(text: string, size: number, x: number, y: number, anchor: "middle" | "start" = "middle"): string {
  const font = FONT.replace('text-anchor="middle"', `text-anchor="${anchor}"`);
  return `<text x="${x}" y="${y.toFixed(1)}" ${font} font-size="${size}" ${PAINT}>${escapeXml(text)}</text>`;
}
function valueText(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  const single = VALUE_FONT_SIZES.find((size) => estimateWidth(text.length, size) <= VALUE_MAX_WIDTH);
  if (single !== undefined) return valueLine(text, single, 72, VALUE_CENTER_Y + single * 0.35);
  // Long values wrap to at most two lines, like placeholder labels (the model key scrolls instead).
  const w = wrapLabel(text);
  const lineHeight = Math.round(w.fontSize * 1.15);
  const firstBaseline = VALUE_CENTER_Y - (lineHeight * (w.lines.length - 1)) / 2 + w.fontSize * 0.35;
  return w.lines.map((line, i) => valueLine(line, w.fontSize, 72, firstBaseline + i * lineHeight)).join("");
}
function barRects(fraction: number, steps: GaugeSteps): string {
  const width = barFillWidth(fraction);
  const r = BAR_HEIGHT / 2;
  return (
    `<rect x="${BAR_X}" y="${BAR_Y}" width="${BAR_WIDTH}" height="${BAR_HEIGHT}" rx="${r}" ry="${r}" fill="${TRACK}" stroke="#b84dff" stroke-width="1" stroke-opacity="0.6"/>` +
    `<rect class="gauge-fill" x="${BAR_X}" y="${BAR_Y}" width="${width}" height="${BAR_HEIGHT}" rx="${r}" ry="${r}" fill="${gaugeColor(fraction, steps)}"/>`
  );
}

/**
 * Stats key image: title at the top, the value large in the middle and, when `fraction` is a number,
 * a bottom bar filled to the fraction (clamped to [0, 1]). A null, undefined or blank value draws `--`.
 * `steps` selects the threshold axis; the default is the context axis.
 */
export interface GaugeOptions {
  /** PNG data URI of the bone frame. Without it the tile has the neon outline. */
  frameUri?: string;
  /** SVG that replaces the value text (the scrolling model name). */
  valueLayer?: string;
}
export function gaugeSvg(
  title: string,
  value: string | null | undefined,
  fraction?: number,
  steps: GaugeSteps = contextGaugeSteps(),
  options: GaugeOptions = {},
): string {
  const shown = value === null || value === undefined || value.trim() === "" ? UNKNOWN_VALUE : value;
  const f = clampFraction(fraction);
  const layer = options.valueLayer ?? valueText(shown);
  return normalTileSvg(titleText(title) + layer + (f === undefined ? "" : barRects(f, steps)), options.frameUri);
}
