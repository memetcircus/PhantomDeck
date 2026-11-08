/**
 * Scene library (R14.1, R14.7). Reads `scenes.json` written by the asset build and lazily
 * loads `<mood>/frame-FF-tile-TT.png` as data URIs. Each file is read at most once.
 * The file system is injected through `SceneReader`; this module never touches the disk.
 */
import type { Logger } from "../logger";
import type { Col, Row } from "../layout/types";
import type { Mood } from "../store";

export const MOODS: readonly Mood[] = ["normal", "worried", "onfire"];
export const SCENE_COLS = 5;
export const SCENE_ROWS = 3;
export const SCENE_TILES = SCENE_COLS * SCENE_ROWS;

/** Reads a file relative to the scenes folder. Returns undefined if it is missing or unreadable. */
export interface SceneReader {
  read(relativePath: string): Uint8Array | undefined;
}

export interface SceneLibrary {
  /** At least 1. Read from scenes.json. */
  frameCount(mood: Mood): number;
  /** The tile for `frame` (wrapped into range). Undefined if the file is missing. */
  tile(mood: Mood, row: Row, col: Col, frame: number): string | undefined;
  /**
   * Loads every tile into memory without blocking: `first` (default normal) frame by frame, then the
   * other moods. Yields between frames through the injected scheduler. Safe to call repeatedly;
   * a newer call replaces an older run that is still in progress.
   */
  preload(first?: Mood): void;
}

/** Wraps any integer frame into [0, n). Requires n >= 1. Correct for negative frames. */
export const sceneFrame = (frame: number, n: number): number => ((frame % n) + n) % n;

const pad2 = (n: number): string => String(n).padStart(2, "0");

export const tilePath = (mood: Mood, frame: number, tileIndex: number): string =>
  `${mood}/frame-${pad2(frame)}-tile-${pad2(tileIndex)}.png`;

const toDataUri = (bytes: Uint8Array): string =>
  `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;

const decoder = new TextDecoder("utf-8");

/** Parses scenes.json. Moods with a missing or invalid count fall back to 1. */
function parseCounts(bytes: Uint8Array | undefined, logger: Logger): Record<Mood, number> {
  const counts: Record<Mood, number> = { normal: 1, worried: 1, onfire: 1 };
  if (bytes === undefined) {
    logger.warn("scenes.json is missing; scenes use one frame per mood");
    return counts;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(bytes));
  } catch {
    logger.warn("scenes.json is not valid JSON; scenes use one frame per mood");
    return counts;
  }
  const obj = (typeof parsed === "object" && parsed !== null ? parsed : {}) as Record<string, unknown>;
  for (const m of MOODS) {
    const v = obj[m];
    if (typeof v === "number" && Number.isInteger(v) && v >= 1) counts[m] = v;
    else logger.warn(`scenes.json has no valid frame count for ${m}; using 1`);
  }
  return counts;
}

/** Runs `fn` later, on a fresh turn of the event loop. Injected so tests stay synchronous. */
export type Defer = (fn: () => void) => void;

const defaultDefer: Defer = (fn) => {
  setImmediate(fn);
};

export function createSceneLibrary(
  reader: SceneReader,
  logger: Logger,
  defer: Defer = defaultDefer,
): SceneLibrary {
  let run = 0;
  let counts: Record<Mood, number> | undefined;
  // A key maps to a data URI, or to null when the file was missing (read once either way).
  const cache = new Map<string, string | null>();

  const getCounts = (): Record<Mood, number> => {
    counts ??= parseCounts(reader.read("scenes.json"), logger);
    return counts;
  };

  const load = (mood: Mood, frame: number, tileIndex: number): string | undefined => {
    const path = tilePath(mood, frame, tileIndex);
    const hit = cache.get(path);
    if (hit !== undefined) return hit ?? undefined;
    const bytes = reader.read(path);
    const uri = bytes === undefined ? null : toDataUri(bytes);
    cache.set(path, uri);
    return uri ?? undefined;
  };

  return {
    frameCount: (mood) => getCounts()[mood],
    tile(mood, row, col, frame) {
      const f = sceneFrame(frame, getCounts()[mood]);
      return load(mood, f, row * SCENE_COLS + col);
    },
    preload(first = "normal") {
      const c = getCounts();
      const order = [first, ...MOODS.filter((m) => m !== first)];
      run += 1;
      const mine = run;
      let mi = 0;
      let f = 0;
      const step = (): void => {
        if (mine !== run) return; // replaced by a newer preload call
        while (mi < order.length && f >= c[order[mi] as Mood]) {
          mi += 1;
          f = 0;
        }
        if (mi >= order.length) return;
        const m = order[mi] as Mood;
        for (let t = 0; t < SCENE_TILES; t += 1) load(m, f, t);
        f += 1;
        defer(step);
      };
      defer(step);
    },
  };
}
