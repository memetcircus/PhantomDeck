/** One window as reported by the OS window list. */
export interface WindowInfo {
  id: number;
  owner: string;
  name: string;
  layer: number;
  onScreen: boolean;
  alpha: number;
  width: number;
  height: number;
}

/** Windows smaller than this are helper or status windows, not the main window. */
export const MIN_MAIN_WIDTH = 400;
export const MIN_MAIN_HEIGHT = 300;

/**
 * Pick the main window of an app: normal layer, on screen, visible, big enough,
 * and the largest by area. Returns undefined when no window qualifies.
 */
export function selectMainWindow(
  windows: readonly WindowInfo[],
  owner: string,
): WindowInfo | undefined {
  let best: WindowInfo | undefined;
  for (const w of windows) {
    if (w.owner !== owner) continue;
    if (w.layer !== 0 || !w.onScreen || w.alpha <= 0) continue;
    if (w.width < MIN_MAIN_WIDTH || w.height < MIN_MAIN_HEIGHT) continue;
    if (best === undefined || w.width * w.height > best.width * best.height) {
      best = w;
    }
  }
  return best;
}

/** Validate the untyped JSON printed by the swift script. Drops malformed rows. */
export function parseWindowList(json: string): WindowInfo[] {
  const raw: unknown = JSON.parse(json);
  if (!Array.isArray(raw)) return [];
  const out: WindowInfo[] = [];
  for (const r of raw) {
    if (typeof r !== "object" || r === null) continue;
    const o = r as Record<string, unknown>;
    if (
      typeof o.id !== "number" ||
      typeof o.owner !== "string" ||
      typeof o.layer !== "number" ||
      typeof o.onScreen !== "boolean" ||
      typeof o.alpha !== "number" ||
      typeof o.width !== "number" ||
      typeof o.height !== "number"
    ) {
      continue;
    }
    out.push({
      id: o.id,
      owner: o.owner,
      name: typeof o.name === "string" ? o.name : "",
      layer: o.layer,
      onScreen: o.onScreen,
      alpha: o.alpha,
      width: o.width,
      height: o.height,
    });
  }
  return out;
}
