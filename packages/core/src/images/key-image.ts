/** Key image resolver (R3.2 to R3.6). File access is injected, so tests never need real files. */
import type { KeyDef } from "../layout/types.js";
import { keyTileFileName, tileSvg } from "./placeholder.js";
import type { TileKind } from "./placeholder.js";

export interface KeyImage {
  /** Data URI (art or SVG) for `DeckPort.setImage`. */
  image: string;
  /** Always empty: the label is part of the image (R3.5). */
  title: "";
}

export interface KeyImageResolverOptions {
  /** Directory with generated key PNGs (art and pre-rendered tiles), `imgs/generated/keys`. */
  keysDir: string;
  /** Reads a file synchronously. Throws if it is missing. */
  readFile: (path: string) => Uint8Array;
  /**
   * Runtime SVG for an available `stat` key (the Stats gauge, R26.2). Called on every draw, so it
   * reflects the latest values. Without it, or when it returns undefined, the key shows its placeholder.
   */
  statImage?: (key: KeyDef) => string | undefined;
}

const svgUri = (svg: string): string => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

export function createKeyImageResolver(opts: KeyImageResolverOptions): (key: KeyDef, available: boolean) => KeyImage {
  // file name -> data URI, or null when the file could not be read (not retried).
  const pngCache = new Map<string, string | null>();
  const png = (fileName: string): string | null => {
    if (pngCache.has(fileName)) return pngCache.get(fileName) ?? null;
    let uri: string | null = null;
    try {
      const bytes = opts.readFile(`${opts.keysDir}/${fileName}`);
      uri = `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
    } catch {
      uri = null;
    }
    pngCache.set(fileName, uri);
    return uri;
  };
  // The pre-rendered PNG shows the label in the app. The SVG is the fallback when the file is missing.
  const tile = (kind: TileKind, label: string, art?: string): string =>
    png(keyTileFileName(kind, label, art)) ?? svgUri(tileSvg(kind, label));
  return (key, available) => {
    const done = (image: string): KeyImage => ({ image, title: "" });
    if (key.kind === "empty" && key.label === "") return done(tile("empty", ""));
    if (!available) return done(tile("unavailable", key.label, key.art));
    if (key.kind === "stat") {
      const svg = opts.statImage?.(key);
      return done(svg === undefined ? tile("placeholder", key.label) : svgUri(svg));
    }
    if (key.art !== undefined) {
      const uri = png(`${key.art}.png`);
      if (uri !== null) return done(uri);
    }
    return done(tile("placeholder", key.label));
  };
}
