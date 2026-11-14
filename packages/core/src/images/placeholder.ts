/** Generated key images: placeholder, empty and unavailable tiles (R3.3, R3.4, R3.6). Pure, no I/O. */
import { wrapLabel } from "./text-wrap.js";

export const TILE_SIZE = 144;

interface Palette {
  top: string;
  bottom: string;
  frame: string;
  text: string;
  frameOpacity: number;
}

const NORMAL: Palette = {
  top: "#3b1a5e",
  bottom: "#14061f",
  frame: "#b84dff",
  text: "#f3e6ff",
  frameOpacity: 1,
};

// Reduced contrast: darker fill, dim frame and text.
const DIMMED: Palette = {
  top: "#241533",
  bottom: "#0d0714",
  frame: "#6b4a85",
  text: "#7d6b8c",
  frameOpacity: 0.6,
};

/** Escape text for XML and drop characters that are invalid in XML 1.0. */
export function escapeXml(s: string): string {
  return s
    .replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function tile(p: Palette, body: string, frameUri?: string): string {
  // With a bone frame the frame replaces the neon outline and is drawn last, on top of the body,
  // so the bones cover anything that slides under them (the deck app ignores clip-path).
  const outline =
    frameUri === undefined
      ? `<rect x="4" y="4" width="136" height="136" rx="14" ry="14" fill="none" stroke="${p.frame}" stroke-width="3" stroke-opacity="${p.frameOpacity}"/>`
      : "";
  const top =
    frameUri === undefined ? "" : `<image x="0" y="0" width="${TILE_SIZE}" height="${TILE_SIZE}" href="${frameUri}" xlink:href="${frameUri}"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${TILE_SIZE}" height="${TILE_SIZE}" viewBox="0 0 ${TILE_SIZE} ${TILE_SIZE}">` +
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${p.top}"/><stop offset="1" stop-color="${p.bottom}"/>` +
    `</linearGradient></defs>` +
    `<rect width="${TILE_SIZE}" height="${TILE_SIZE}" fill="url(#bg)"/>` +
    outline +
    body +
    top +
    `</svg>`
  );
}

function labelBody(label: string, p: Palette): string {
  const w = wrapLabel(label);
  const lineHeight = Math.round(w.fontSize * 1.15);
  const total = lineHeight * w.lines.length;
  const firstBaseline = (TILE_SIZE - total) / 2 + w.fontSize * 0.85;
  const tspans = w.lines
    .map((line, i) => `<tspan x="72" y="${(firstBaseline + i * lineHeight).toFixed(1)}">${escapeXml(line)}</tspan>`)
    .join("");
  return `<text text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="bold" font-size="${w.fontSize}" fill="${p.text}">${tspans}</text>`;
}

/**
 * Normal dark-purple tile around `body`. Used by the Stats gauge. With `frameUri` (a PNG data URI,
 * 144x144 with transparency) the bone frame is drawn over the gradient instead of the neon outline.
 */
export function normalTileSvg(body: string, frameUri?: string): string {
  return tile(NORMAL, body, frameUri);
}

/** Key without finished art: dark-purple tile with a centered label. */
export function placeholderSvg(label: string): string {
  return tile(NORMAL, labelBody(label, NORMAL));
}

/** Same as the placeholder with reduced contrast, for unavailable keys. */
export function unavailableSvg(label: string): string {
  return tile(DIMMED, labelBody(label, DIMMED));
}

/** Blank tile for `empty` keys: gradient and frame, no text. */
export function emptyTileSvg(): string {
  return tile(DIMMED, "");
}

/** The three generated tile kinds. */
export type TileKind = "placeholder" | "unavailable" | "empty";

/** SVG source of a generated tile. The asset build rasterizes it, because the Stream Deck app does not draw SVG text. */
export function tileSvg(kind: TileKind, label: string): string {
  if (kind === "empty") return emptyTileSvg();
  return kind === "unavailable" ? unavailableSvg(label) : placeholderSvg(label);
}

/**
 * File name of the pre-rendered PNG for a tile, shared by the asset build and the runtime
 * resolver so the two cannot drift. A dimmed key with art is named after its art, because a
 * label-only key can have the same label (the home "Kiro CLI" key and the stub key in its drawer).
 * Label tiles whose labels map to the same name are rejected by the build.
 */
export function keyTileFileName(kind: TileKind, label: string, art?: string): string {
  if (kind === "empty") return "tile-empty.png";
  const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "key";
  if (kind === "unavailable" && art !== undefined) return `tile-unavailable-art-${slug(art)}.png`;
  return `tile-${kind}-${slug(label)}.png`;
}
