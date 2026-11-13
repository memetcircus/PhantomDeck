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
import type { SessionId } from "../work/work-tracker";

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
): string {
  const title = TITLES[id];
  switch (id) {
    case "stats.context": {
      const v = values.context;
      return gaugeSvg(title, formatContext(v), finite(v) ? v / 100 : undefined, contextGaugeSteps(thresholds));
    }
    case "stats.media": {
      const v = values.media;
      return gaugeSvg(title, finite(v) ? String(v) : null, finite(v) ? v / 100 : undefined, mediaGaugeSteps(thresholds));
    }
    case "stats.credits":
      return gaugeSvg(title, formatCredits(values.credits));
    case "stats.model":
      return gaugeSvg(title, values.model);
  }
}

/** Where the Stats session ids come from. `DeckStore` satisfies it. */
export interface StatsSessionSource {
  getSnapshot(): Pick<StoreSnapshot, "healthSession">;
  lastHookSession(): SessionId | null;
}

/**
 * Stats session (R26.9): the health session if one is working, else the last session that
 * sent a hook event, else `undefined`, which the locator reads as "newest by mtime".
 */
export function statsSessionId(source: StatsSessionSource): SessionId | undefined {
  return source.getSnapshot().healthSession ?? source.lastHookSession() ?? undefined;
}

export interface StatsControllerOptions {
  source: StatsSessionSource;
  locator: SessionLocator;
  reader: HealthReader;
  timer: PollTimer;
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

const same = (a: Readonly<StatsValues>, b: Readonly<StatsValues>): boolean =>
  a.context === b.context && a.media === b.media && a.credits === b.credits && a.model === b.model;

export function createStatsController(opts: StatsControllerOptions): StatsController {
  const { source, locator, reader, timer, onValues, logger } = opts;
  const intervalMs = opts.intervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  let current: Readonly<StatsValues> = UNKNOWN_STATS;
  let interval: unknown = null;

  function read(): Readonly<StatsValues> {
    const id = statsSessionId(source);
    const located = id === undefined ? locator.locate() : locator.locate(id);
    if (located.kind !== "found") return UNKNOWN_STATS;
    const health = reader.read(located.path);
    const jsonPath = sessionJsonPathFor(located.path);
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

  function stop(): void {
    if (interval !== null) timer.clearInterval(interval);
    interval = null;
  }

  return {
    onSnapshot(snapshot) {
      const open = snapshot.router.drawer === "stats";
      if (open && interval === null) {
        refresh();
        interval = timer.setInterval(refresh, intervalMs);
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
): (key: KeyDef) => string | undefined {
  return (key) => (isStatsActionId(key.action) ? statsKeySvg(key.action, values(), thresholds) : undefined);
}
