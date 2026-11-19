/**
 * Pure Crew_Drawer logic (crew-sessions-drawer design "Pure functions"). No I/O.
 *
 * The deck reads only a few fields of a `GET /api/chat/slots` row. Everything
 * else (`messages`, `last_message`, ...) is dropped by `parseSlotRow`, so no
 * session text beyond the title reaches the deck.
 */
import { inCooldown } from "@phantomdeck/cli-drawer";

/** The fields of one `/api/chat/slots` row the deck reads. */
export interface SlotRow {
  readonly key: string;
  readonly title?: string;
  readonly mode?: string;
  readonly running: boolean;
  readonly needs_input: boolean;
  readonly pending_approval: boolean;
  /**
   * Activity time in ms, the Crew app's sort key: `last_turn_ts`, else `last_ts`,
   * else `created` (ISO strings). Absent when none parses.
   */
  readonly activityMs?: number;
  /** The row is pinned in the Crew app (pinned rows sort first and never sleep). */
  readonly pinned?: boolean;
  /** Sub-agents of the row run or wait (such a row never sleeps). */
  readonly subagents?: boolean;
}

export type CrewCardState = "waiting" | "working" | "idle";

export interface CrewCard {
  readonly slotKey: string;
  readonly name: string;
  readonly state: CrewCardState;
}

export interface CrewSnapshot {
  readonly online: boolean;
  readonly cards: readonly CrewCard[];
  readonly waiting: boolean;
}

/** Card slots of the Crew_Drawer (BACK at index 0, cards at 1 to 14). */
export const CREW_CARD_COUNT = 14;

/** Card name when a row has no usable title. */
export const CREW_NAME_FALLBACK = "Crew";

/** Lowest Crew version with Bots out of preview (Requirement 1.4). */
export const MIN_CREW_VERSION: readonly [number, number, number] = [0, 12, 0];

/** The `build_deep_link` slot key rule of Kiro Crew. */
const SLOT_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

/** True when `key` may reach `kirocrew open` or a Gateway URL. */
export function isSlotKey(key: unknown): key is string {
  return typeof key === "string" && SLOT_KEY_PATTERN.test(key);
}

/** Version gate: `x.y.z` with each part a decimal integer, at least 0.12.0. */
export function versionPasses(version: unknown): boolean {
  if (typeof version !== "string") return false;
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) return false;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3])];
  for (let i = 0; i < 3; i += 1) {
    if (parts[i]! > MIN_CREW_VERSION[i]!) return true;
    if (parts[i]! < MIN_CREW_VERSION[i]!) return false;
  }
  return true;
}

const numPositive = (v: unknown): boolean => typeof v === "number" && v > 0;
/**
 * Keep only the read fields of one raw row. A row without a string `key` or
 * without the three booleans is skipped (null).
 */
export function parseSlotRow(raw: unknown): SlotRow | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== "string") return null;
  if (typeof r.running !== "boolean" || typeof r.needs_input !== "boolean" || typeof r.pending_approval !== "boolean") {
    return null;
  }
  const row: {
    key: string;
    title?: string;
    mode?: string;
    running: boolean;
    needs_input: boolean;
    pending_approval: boolean;
    activityMs?: number;
    pinned?: boolean;
    subagents?: boolean;
  } = { key: r.key, running: r.running, needs_input: r.needs_input, pending_approval: r.pending_approval };
  if (typeof r.title === "string") row.title = r.title;
  if (typeof r.mode === "string") row.mode = r.mode;
  for (const f of [r.last_turn_ts, r.last_ts, r.created]) {
    if (typeof f !== "string" || f === "") continue;
    const ms = Date.parse(f);
    if (!Number.isNaN(ms)) row.activityMs = ms;
    break;
  }
  if (r.pinned === true) row.pinned = true;
  if (numPositive(r.subagents_running) || numPositive(r.subagents_queued)) row.subagents = true;
  return row;
}

/** Parse the list body: a bare array or `{ slots: [...] }`. Null when neither. */
export function parseSlotList(body: unknown): SlotRow[] | null {
  let list: unknown = body;
  if (list !== null && typeof list === "object" && !Array.isArray(list)) list = (list as Record<string, unknown>).slots;
  if (!Array.isArray(list)) return null;
  const rows: SlotRow[] = [];
  for (const item of list) {
    const row = parseSlotRow(item);
    if (row) rows.push(row);
  }
  return rows;
}

/** The Crew app collapses a row untouched for longer than this (its default `mc-session-stale-collapse-ms`, 7 days). */
export const SLEEP_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * The Crew app's sleeping rule (dashboard `D$` in `App-*.js`): activity older
 * than 7 days, unless the row is pinned, running, waiting for approval or
 * input, or has sub-agents. A row with no activity time never sleeps. The app
 * also exempts the open session and unread rows; the deck cannot see those.
 */
export function isSleeping(row: SlotRow, nowMs: number): boolean {
  if (row.activityMs === undefined) return false;
  if (row.pinned || row.running || row.pending_approval || row.needs_input || row.subagents) return false;
  return nowMs - row.activityMs > SLEEP_AFTER_MS;
}
/** Drop Bot threads (`mode` `member`), in input order. Sleeping rows stay and sort last. */
export function visibleRows(rows: readonly SlotRow[]): SlotRow[] {
  return rows.filter((r) => r.mode !== "member");
}
/** Requirement 3.2: pending_approval → waiting, running → working, needs_input → waiting, else idle. */
export function crewState(row: SlotRow): CrewCardState {
  if (row.pending_approval) return "waiting";
  if (row.running) return "working";
  if (row.needs_input) return "waiting";
  return "idle";
}

/** Requirement 1.3: true when any visible row has a pending approval. */
export function crewAlert(rows: readonly SlotRow[]): boolean {
  return visibleRows(rows).some((r) => r.pending_approval);
}

/** 0 pending approval, 1 running (the `working` state), 2 the rest. */
function group(r: SlotRow): number {
  return r.pending_approval ? 0 : r.running ? 1 : 2;
}

function compareRows(a: SlotRow, b: SlotRow, nowMs: number): number {
  if (group(a) !== group(b)) return group(a) - group(b);
  const sa = isSleeping(a, nowMs);
  if (sa !== isSleeping(b, nowMs)) return sa ? 1 : -1;
  if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
  const at = a.activityMs;
  const bt = b.activityMs;
  if (at !== undefined && bt !== undefined) {
    if (at !== bt) return bt - at;
  } else if (at !== undefined) {
    return -1;
  } else if (bt !== undefined) {
    return 1;
  }
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}
/**
 * Requirement 3.3 (changed, see spec-deviations): pending approval rows first, then
 * running rows, then the Crew app's sidebar order for each group and the rest: awake
 * before sleeping, pinned first, activity time descending (missing last), then `key`
 * ascending. `needs_input` alone gets no group. At most 14 rows.
 */
export function orderCards(rows: readonly SlotRow[], nowMs: number = Date.now()): SlotRow[] {
  return [...rows].sort((a, b) => compareRows(a, b, nowMs)).slice(0, CREW_CARD_COUNT);
}
/** The trimmed title, else `Crew`. */
export function crewCardName(title: string | undefined): string {
  const t = typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "";
  return t === "" ? CREW_NAME_FALLBACK : t;
}

/** Visible, ordered and capped cards of one slot list. Rows with an invalid key are dropped. */
export function crewCards(rows: readonly SlotRow[], nowMs: number = Date.now()): CrewCard[] {
  return orderCards(visibleRows(rows).filter((r) => isSlotKey(r.key)), nowMs).map((r) => ({
    slotKey: r.key,
    name: crewCardName(r.title),
    state: crewState(r),
  }));
}

export type CrewStopRefusal = "not-active" | "cooldown";

/** Requirement 3.5: `send` only for a `working` or `waiting` card out of the 3 s cooldown. */
export function stopDecision(state: CrewCardState | null, lastStopAt: number | undefined, now: number): "send" | CrewStopRefusal {
  if (state !== "working" && state !== "waiting") return "not-active";
  if (inCooldown(lastStopAt, now)) return "cooldown";
  return "send";
}

/** Per-slot cooldown book of the Hold_Stop flow. */
export interface StopGate {
  /** Decide a hold and, on `send`, record `now` for the slot before the POST goes out. */
  decide(slotKey: string, state: CrewCardState | null, now: number): "send" | CrewStopRefusal;
}

export function createStopGate(): StopGate {
  const lastStopAt = new Map<string, number>();
  return {
    decide(slotKey, state, now) {
      const decision = stopDecision(state, lastStopAt.get(slotKey), now);
      if (decision === "send") lastStopAt.set(slotKey, now);
      return decision;
    },
  };
}
