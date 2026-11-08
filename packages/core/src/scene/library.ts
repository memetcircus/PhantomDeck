/**
 * Scene library (R14.1, R14.7). Reads `scenes.json` written by the asset build and lazily
 * loads `<mood>/frame-FF-tile-TT.png` as data URIs. Each file is read at most once.
 * The file system is injected through `SceneReader`; this module never touches the disk.
 */
import type { Logger } from "../logger";
import type { Col, Row } from "../layout/types";
import type { Mood } from "../store";
import { isValidEntry, storedFrame } from "./loop-layout";
import type { SceneEntry } from "./loop-layout";

export const MOODS: readonly Mood[] = ["normal", "worried", "onfire"];
export const SCENE_COLS = 5;
export const SCENE_ROWS = 3;
export const SCENE_TILES = SCENE_COLS * SCENE_ROWS;

/** Reads a file relative to the scenes folder. Returns undefined if it is missing or unreadable. */
export interface SceneReader {
  read(relativePath: string): Uint8Array | undefined;
}

export interface SceneLibrary {
  /** Loop positions N, at least 1. Read from scenes.json. */
  frameCount(mood: Mood): number;
  /** The tile for a loop position (wrapped into [0, N), mapped to a stored frame). Undefined if the file is missing. */
  tile(mood: Mood, row: Row, col: Col, position: number): string | undefined;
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

const FALLBACK: SceneEntry = { F: 1, H: 0, N: 1, holdAfter: [0, 0] };

/** Parses scenes.json. A mood with a missing or invalid entry is refused and treated as one frame. */
function parseEntries(bytes: Uint8Array | undefined, logger: Logger): Record<Mood, SceneEntry> {
  const entries: Record<Mood, SceneEntry> = { normal: FALLBACK, worried: FALLBACK, onfire: FALLBACK };
  if (bytes === undefined) {
    logger.warn("scenes.json is missing; scenes use one frame per mood");
    return entries;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(bytes));
  } catch {
    logger.warn("scenes.json is not valid JSON; scenes use one frame per mood");
    return entries;
  }
  const obj = (typeof parsed === "object" && parsed !== null ? parsed : {}) as Record<string, unknown>;
  for (const m of MOODS) {
    const v = obj[m] as Partial<SceneEntry> | null | undefined;
    const ha = v?.holdAfter;
    const candidate: SceneEntry = {
      F: v?.F as number,
      H: v?.H as number,
      N: v?.N as number,
      holdAfter: Array.isArray(ha) ? ([ha[0], ha[1]] as [number, number]) : [NaN, NaN],
    };
    if (typeof v === "object" && v !== null && isValidEntry(candidate)) entries[m] = candidate;
    else logger.warn(`scenes.json has no valid entry for ${m} (needs F + 2H = N); using 1 frame`);
  }
  return entries;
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
  let entries: Record<Mood, SceneEntry> | undefined;
  // A key maps to a data URI, or to null when the file was missing (read once either way).
  const cache = new Map<string, string | null>();

  const getEntries = (): Record<Mood, SceneEntry> => {
    entries ??= parseEntries(reader.read("scenes.json"), logger);
    return entries;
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
    frameCount: (mood) => getEntries()[mood].N,
    tile(mood, row, col, position) {
      const e = getEntries()[mood];
      const f = storedFrame(sceneFrame(position, e.N), e);
      return load(mood, f, row * SCENE_COLS + col);
    },
    preload(first = "normal") {
      const c = getEntries();
      const order = [first, ...MOODS.filter((m) => m !== first)];
      run += 1;
      const mine = run;
      let mi = 0;
      let f = 0;
      const step = (): void => {
        if (mine !== run) return; // replaced by a newer preload call
        while (mi < order.length && f >= c[order[mi] as Mood].F) {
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
