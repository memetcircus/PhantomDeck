/**
 * Stats drawer values and polling (R26.1, R26.2, R26.5 to R26.9).
 * The controller reads the Stats session through the shared health locator and reader
 * (so the cache stays keyed per file path) and polls only while the Stats drawer is open.
 * It never logs file contents or prompt text.
 */
import { DEFAULT_THRESHOLDS, type Thresholds } from "../config/defaults";
import { contextGaugeSteps, gaugeSvg, mediaGaugeSteps } from "../images/gauge";
import type { ActionFlow, FlowResult } from "../flows/action-runner";
import type { ActionId, KeyDef } from "../layout/types";
import type { Logger } from "../logger";
import type { SessionLocator } from "../health/locator";
import { DEFAULT_POLL_INTERVAL_MS, type PollTimer } from "../health/poller";
import { sessionJsonPathFor, type HealthReader } from "../health/reader";
import type { StoreSnapshot } from "../store";
import type { FocusSignal } from "./focus-signal";
import { buildModelFrames, type MarqueeFrames } from "./marquee";
import { isValidSessionId } from "../work/session-id";
import type { SessionId } from "../work/work-tracker";
import type { SessionOriginClassifier } from "../work/session-origin";

export interface StatsValues {
  /** Context usage percentage. */
  context: number | null;
  /** Media count. */
  media: number | null;
  /** Credits spent in the session (unit `credit`). */
  credits: number | null;
  /** Model label. */
  model: string | null;
}

export const UNKNOWN_STATS: Readonly<StatsValues> = Object.freeze({ context: null, media: null, credits: null, model: null });

export const STATS_ACTION_IDS = ["stats.context", "stats.media", "stats.credits", "stats.model"] as const;
export type StatsActionId = (typeof STATS_ACTION_IDS)[number];

/** Short titles that fit one line at the gauge title size. */
const TITLES: Readonly<Record<StatsActionId, string>> = {
  "stats.context": "Context",
  "stats.media": "Media",
  "stats.credits": "Credits",
  "stats.model": "Model",
};

/** Source icon name (`assets/icons/frame.png`) and generated file name of the bone frame behind the Stats keys. */
export const STATS_FRAME_ICON = "frame";
export const STATS_FRAME_FILE = "stats-frame.png";
/**
 * Loader for the downscaled bone frame as a PNG data URI. Reads the file once and caches the
 * result, a failure included, so a missing file costs one read and the keys fall back to the neon outline.
 */
export function createStatsFrameLoader(readFile: (path: string) => Uint8Array, path: string): () => string | undefined {
  let loaded = false;
  let uri: string | undefined;
  return () => {
    if (!loaded) {
      loaded = true;
      try {
        uri = `data:image/png;base64,${Buffer.from(readFile(path)).toString("base64")}`;
      } catch {
        uri = undefined;
      }
    }
    return uri;
  };
}
export interface StatsImageOptions {
  /** Bone frame data URI, or undefined for the neon outline. */
  frameUri?: () => string | undefined;
  /** Cached model frames. Without it the frames are built on each call. */
  modelFrames?: (label: string | null) => MarqueeFrames;
}
export const STATS_MODEL_TITLE = TITLES["stats.model"];
const finite = (v: number | null): v is number => v !== null && Number.isFinite(v);

/** Context percentage as a whole number with `%`, or null when unknown. */
export function formatContext(pct: number | null): string | null {
  return finite(pct) ? `${Math.round(pct)}%` : null;
}

/** Credits: two decimals below 10 (`0.42`), a whole number from 10 up (`51`). Null when unknown (owner decision, spike 27.3). */
export function formatCredits(credits: number | null): string | null {
  if (!finite(credits) || credits < 0) return null;
  const cents = Math.round(credits * 100) / 100;
  return cents < 10 ? cents.toFixed(2) : String(Math.round(credits));
}

export function isStatsActionId(id: string | undefined): id is StatsActionId {
  return id !== undefined && (STATS_ACTION_IDS as readonly string[]).includes(id);
}

/**
 * Gauge SVG for one Stats key. Context uses the context thresholds and Media the media
 * thresholds for the bar color; Credits and Model have no bar. Unknown values draw `--`.
 */
export function statsKeySvg(
  id: StatsActionId,
  values: Readonly<StatsValues>,
  thresholds: Readonly<Thresholds> = DEFAULT_THRESHOLDS,
  options: StatsImageOptions = {},
): string {
  const title = TITLES[id];
  const frame = options.frameUri?.();
  const gopts = frame === undefined ? {} : { frameUri: frame };
  switch (id) {
    case "stats.context": {
      const v = values.context;
      return gaugeSvg(title, formatContext(v), finite(v) ? v / 100 : undefined, contextGaugeSteps(thresholds), gopts);
    }
    case "stats.media": {
      const v = values.media;
      return gaugeSvg(title, finite(v) ? String(v) : null, finite(v) ? v / 100 : undefined, mediaGaugeSteps(thresholds), gopts);
    }
    case "stats.credits":
      return gaugeSvg(title, formatCredits(values.credits), undefined, undefined, gopts);
    case "stats.model":
      return (options.modelFrames?.(values.model) ?? buildModelFrames(title, values.model, frame)).frames[0]!;
  }
}

/** Where the Stats session ids come from. `DeckStore` satisfies it. */
export interface StatsSessionSource {
  getSnapshot(): Pick<StoreSnapshot, "healthSession">;
  lastHookSession(): SessionId | null;
  /** Time of the last hook event, same clock as the file mtimes (wall clock). */
  lastHookAt(): number | null;
  /** Time of the deck's New Session press, null when none is pending (cleared by the next hook event). */
  pendingNewSessionAt?(): number | null;
  /** `cwd` of the last hook event that carried one, to pick the Kiro workspace for the focus signal. */
  lastHookCwd?(): string | null;
}
/**
 * Stats session (R26.9, changed): the health session while one is working. When idle, whichever is
 * more recent: the last hook session (time of its last hook event) or the newest `sess_*` session by
 * activity time, so a session opened after the last hook is shown. `newest` is read lazily.
 * Between those, a valid focused session tab id (`focused`, from Kiro's own state) wins over every
 * idle rule, including the New Session marker. A focused session that has no folder yet shows `--`.
 * After the deck's New Session key a new session is not on disk yet: unless a session newer than the
 * press exists, the result is `null` (show `--`). A working session still wins.
 * Returns the session id to look up, `undefined` for "use the newest session", or `null` for "none".
 */
export function statsSessionId(
  source: StatsSessionSource,
  newest: () => { activityMs: number } | null,
  focused: string | null = null,
): SessionId | undefined | null {
  const working = source.getSnapshot().healthSession;
  if (working) return working;
  if (focused !== null && isValidSessionId(focused)) return focused;
  const pending = source.pendingNewSessionAt?.() ?? null;
  if (pending !== null) {
    const fresh = newest();
    return fresh !== null && fresh.activityMs > pending ? undefined : null;
  }
  const hook = source.lastHookSession();
  if (hook === null) return undefined;
  const at = source.lastHookAt();
  const fresh = newest();
  return fresh !== null && at !== null && fresh.activityMs > at ? undefined : hook;
}
export interface StatsControllerOptions {
  source: StatsSessionSource;
  locator: SessionLocator;
  reader: HealthReader;
  timer: PollTimer;
  /** Stats is IDE-only. Sessions this returns "cli" for are skipped when picking the focused or newest session. */
  origins?: Pick<SessionOriginClassifier, "peek" | "classify">;
  /** Focused session tab signal. Without it the older idle rule applies. */
  focus?: FocusSignal;
  /** Focus signal check interval. Default 1000 ms. */
  focusIntervalMs?: number;
  /** Health poll interval. */
  intervalMs?: number;
  /** Called after the values changed, so the renderer can redraw the Stats keys. */
  onValues: (values: Readonly<StatsValues>) => void;
  logger?: Logger;
}

export interface StatsController {
  /** Call from the store's `onChange`. Starts polling when the Stats drawer opens and stops it when it closes. */
  onSnapshot(snapshot: Pick<StoreSnapshot, "router">): void;
  /** Reads the values now (a Stats key press, R26.8). */
  refresh(): void;
  values(): Readonly<StatsValues>;
  isPolling(): boolean;
  dispose(): void;
}

export const DEFAULT_FOCUS_INTERVAL_MS = 1000;
const same = (a: Readonly<StatsValues>, b: Readonly<StatsValues>): boolean =>
  a.context === b.context && a.media === b.media && a.credits === b.credits && a.model === b.model;

export function createStatsController(opts: StatsControllerOptions): StatsController {
  const { source, locator, reader, timer, onValues, logger } = opts;
  const intervalMs = opts.intervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  let current: Readonly<StatsValues> = UNKNOWN_STATS;
  let interval: unknown = null;
  let focusInterval: unknown = null;
  let focusBusy = false;
  const focus = opts.focus;
  const origins = opts.origins;
  const focusIntervalMs = opts.focusIntervalMs ?? DEFAULT_FOCUS_INTERVAL_MS;

  function read(): Readonly<StatsValues> {
    let scanned: ReturnType<SessionLocator["newestSession"]> | undefined;
    const dropped = (o: string | undefined): boolean => o === "cli" || o === "excluded";
    const isCli = (dir: string): boolean => dropped(origins?.peek(dir));
    const newestOnce = () => {
      if (scanned === undefined) {
        scanned = locator.newestSession(isCli);
        // Classify the newest session in the background. A CLI result triggers one refresh that skips it.
        const dir = scanned?.dirName;
        if (origins !== undefined && dir !== undefined && origins.peek(dir) === "unknown") {
          void origins.classify(dir).then((o) => {
            if (dropped(o) && interval !== null) refresh();
          }, () => undefined);
        }
      }
      return scanned;
    };
    const focused = focus?.current() ?? null;
    const id = statsSessionId(source, newestOnce, focused !== null && isCli(focused) ? null : focused);
    if (id === null) return UNKNOWN_STATS;
    let path: string;
    if (id === undefined) {
      const newest = newestOnce();
      if (newest === null) return UNKNOWN_STATS;
      path = newest.path;
    } else {
      const located = locator.locate(id);
      if (located.kind !== "found") return UNKNOWN_STATS;
      path = located.path;
    }
    // A never-prompted session has no messages.jsonl: the reader returns null, so context, media and credits stay unknown.
    const health = reader.read(path);
    const jsonPath = sessionJsonPathFor(path);
    const model = jsonPath === null ? null : reader.model(jsonPath);
    return {
      context: health?.usage ?? null,
      media: health === null ? null : health.media,
      credits: health?.credits ?? null,
      model,
    };
  }

  function refresh(): void {
    let next: Readonly<StatsValues>;
    try {
      next = read();
    } catch {
      next = UNKNOWN_STATS;
    }
    if (same(next, current)) return;
    current = next;
    logger?.debug(
      `stats: context=${next.context ?? "unknown"} media=${next.media ?? "unknown"} credits=${next.credits ?? "unknown"} model=${next.model === null ? "unknown" : "known"}`,
    );
    onValues(current);
  }

  /** One focus check. Runs only while the drawer is open; a result that arrives after the close is dropped. */
  function pollFocus(): void {
    if (focus === undefined || focusBusy) return;
    focusBusy = true;
    focus
      .poll(source.lastHookCwd?.() ?? null)
      .then((changed) => {
        if (changed && focusInterval !== null) refresh();
      })
      .catch(() => {})
      .finally(() => {
        focusBusy = false;
      });
  }
  function stop(): void {
    if (interval !== null) timer.clearInterval(interval);
    interval = null;
    if (focusInterval !== null) timer.clearInterval(focusInterval);
    focusInterval = null;
  }

  return {
    onSnapshot(snapshot) {
      const open = snapshot.router.drawer === "stats";
      if (open && interval === null) {
        refresh();
        interval = timer.setInterval(refresh, intervalMs);
        if (focus !== undefined) {
          focusInterval = timer.setInterval(pollFocus, focusIntervalMs);
          pollFocus();
        }
      } else if (!open && interval !== null) {
        stop();
      }
    },
    refresh,
    values: () => current,
    isPolling: () => interval !== null,
    dispose: stop,
  };
}

/** Flows for the Stats keys: a press refreshes at once and shows no key feedback (R26.8). */
export function createStatsFlows(controller: Pick<StatsController, "refresh">): Map<ActionId, ActionFlow> {
  const flow: ActionFlow = {
    run(): FlowResult {
      controller.refresh();
      return { feedback: "ignored" };
    },
  };
  return new Map(STATS_ACTION_IDS.map((id) => [id, flow]));
}

/** `statImage` for the key image resolver: the gauge of a Stats key with the current values. */
export function statsImageFor(
  values: () => Readonly<StatsValues>,
  thresholds: Readonly<Thresholds> = DEFAULT_THRESHOLDS,
  options: StatsImageOptions = {},
): (key: KeyDef) => string | undefined {
  return (key) => (isStatsActionId(key.action) ? statsKeySvg(key.action, values(), thresholds, options) : undefined);
}
