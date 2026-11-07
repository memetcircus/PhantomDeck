/** Key image resolver (R3.2 to R3.6). File access is injected, so tests never need real files. */
import type { KeyDef } from "../layout/types.js";
import { emptyTileSvg, placeholderSvg, unavailableSvg } from "./placeholder.js";

export interface KeyImage {
  /** Data URI (art or SVG) for `DeckPort.setImage`. */
  image: string;
  /** Always empty: the label is part of the image (R3.5). */
  title: "";
}

export interface KeyImageResolverOptions {
  /** Directory with generated key PNGs, `imgs/generated/keys`. */
  keysDir: string;
  /** Reads a file synchronously. Throws if it is missing. */
  readFile: (path: string) => Uint8Array;
}

const svgUri = (svg: string): string => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

/**
 * Placeholder gauge for `stat` keys, replaced by `gaugeSvg` in task 27.1.
 * It shows the label on the normal placeholder tile.
 */
function placeholderGaugeSvg(label: string): string {
  return placeholderSvg(label);
}

export function createKeyImageResolver(opts: KeyImageResolverOptions): (key: KeyDef, available: boolean) => KeyImage {
  // art name -> data URI, or null when the file could not be read (not retried).
  const artCache = new Map<string, string | null>();

  const art = (name: string): string | null => {
    if (artCache.has(name)) return artCache.get(name) ?? null;
    let uri: string | null = null;
    try {
      const bytes = opts.readFile(`${opts.keysDir}/${name}.png`);
      uri = `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
    } catch {
      uri = null;
    }
    artCache.set(name, uri);
    return uri;
  };

  return (key, available) => {
    const done = (image: string): KeyImage => ({ image, title: "" });
    if (key.kind === "empty" && key.label === "") return done(svgUri(emptyTileSvg()));
    if (!available) return done(svgUri(unavailableSvg(key.label)));
    if (key.kind === "stat") return done(svgUri(placeholderGaugeSvg(key.label)));
    if (key.art !== undefined) {
      const uri = art(key.art);
      if (uri !== null) return done(uri);
    }
    return done(svgUri(placeholderSvg(key.label)));
  };
}
