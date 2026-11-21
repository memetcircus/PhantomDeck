/**
 * Pure Crew_Drawer logic (crew-sessions-drawer design "Pure functions"). No I/O.
 *
 * The deck reads only a few fields of a `GET /api/chat/slots` row. Everything
 * else (`last_message`, ...) is dropped by `parseSlotRow`, and `messages` is
 * reduced to its count, so no session text beyond the title reaches the deck.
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
  /** The row's orchestrator is running (such a row is not an empty new session). */
  readonly orchestrating?: boolean;
  /** Number of messages of the row (`messages` array length, else `messages` or `total` as a number). Never the text. */
  readonly messageCount?: number;
}

export type CrewCardState = "waiting" | "working" | "idle";

export interface CrewCard {
  readonly slotKey: string;
  readonly name: string;
  readonly state: CrewCardState;
  /** Activity time in ms (the sort key); absent when the row has none. */
  readonly activityMs?: number;
}

export interface CrewSnapshot {
  readonly online: boolean;
  readonly cards: readonly CrewCard[];
  readonly waiting: boolean;
}

/** Card slots of the Crew_Drawer (BACK at index 0, New Session at 1, cards at 2 to 14). */
export const CREW_CARD_COUNT = 13;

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
    orchestrating?: boolean;
    messageCount?: number;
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
  if (r.orchestrating === true) row.orchestrating = true;
  const count = Array.isArray(r.messages) ? r.messages.length : typeof r.messages === "number" ? r.messages : r.total;
  if (typeof count === "number" && Number.isFinite(count)) row.messageCount = count;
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

/** Drop Bot threads (`mode` `member`), in input order.  */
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
/** Newest activity first; a row without a time is oldest; ties by `key` ascending. */
function byRecency(a: SlotRow, b: SlotRow): number {
  const at = a.activityMs;
  const bt = b.activityMs;
  if (at !== bt) {
    if (at === undefined) return 1;
    if (bt === undefined) return -1;
    return bt - at;
  }
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}
/** Other rows (neither approval nor running) shown after the busy ones. */
export const CREW_RECENT_LIMIT = 6;
/**
 * Requirement 3.3 (changed, see spec-deviations): all pending approval rows, then all
 * running rows (a row that is both counts as approval), then only the 6 newest other
 * rows by activity time, pinned rows first among those. Each group sorts by recency.
 * `needs_input` alone gets no group. At most 14 rows. No awake/sleeping split: the
 * app's awake state depends on client-only storage.
 */
export function orderCards(rows: readonly SlotRow[]): SlotRow[] {
  const sorted = [...rows].sort(byRecency);
  const busy = [0, 1].flatMap((g) => sorted.filter((r) => group(r) === g));
  const rest = sorted.filter((r) => group(r) === 2).slice(0, CREW_RECENT_LIMIT);
  const pinned = rest.filter((r) => r.pinned);
  return [...busy, ...pinned, ...rest.filter((r) => !r.pinned)].slice(0, CREW_CARD_COUNT);
}
/** The trimmed title, else `Crew`. */
export function crewCardName(title: string | undefined): string {
  const t = typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "";
  return t === "" ? CREW_NAME_FALLBACK : t;
}

/** Visible, ordered and capped cards of one slot list. Rows with an invalid key are dropped. */
export function crewCards(rows: readonly SlotRow[]): CrewCard[] {
  return orderCards(visibleRows(rows).filter((r) => isSlotKey(r.key))).map((r) => ({
    slotKey: r.key,
    name: crewCardName(r.title),
    state: crewState(r),
    ...(r.activityMs === undefined ? {} : { activityMs: r.activityMs }),
  }));
}
/** Title the Gateway gives a slot until its first message (live: U+2026). */
export const NEW_SESSION_TITLE = "New Session\u2026";
const isDefaultTitle = (t: string | undefined): boolean => t?.replace("...", "\u2026") === NEW_SESSION_TITLE;
/**
 * The key of the first unused slot (the empty-slot rule of the author's sibling Kiro Crew client): the untouched default
 * title, not running, not orchestrating, no pending approval and no messages.
 * Bot threads and rows with an invalid key are never picked.
 */
export function findEmptySession(rows: readonly SlotRow[]): string | undefined {
  return visibleRows(rows).find(
    (r) =>
      isSlotKey(r.key) &&
      isDefaultTitle(r.title) &&
      !r.running &&
      r.orchestrating !== true &&
      !r.pending_approval &&
      (r.messageCount ?? 0) === 0,
  )?.key;
}
/** `phantomdeck-yyMMdd-HHmmss` in local time, the name of a created slot. */
export function newSessionName(ms: number): string {
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `phantomdeck-${p(d.getFullYear() % 100)}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
/** Local calendar day of a time as `YYYY-MM-DD`, or null for a missing or invalid time. */
export function dayKey(ms: number | undefined): string | null {
  if (ms === undefined || !Number.isFinite(ms)) return null;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${String(d.getFullYear()).padStart(4, "0")}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
/** Short English month and local day, like the Crew app sidebar (`Nov 7`). Empty for a missing time. */
export function dateBadge(ms: number | undefined): string {
  if (dayKey(ms) === null) return "";
  const d = new Date(ms!);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}
/**
 * Dark Halloween card backgrounds `[top, bottom]`, cycled by day rank. No orange or red, so the
 * approval blink and the STOPPED flash stay clear; all dark enough for bold white text.
 */
export const DAY_PALETTE: readonly (readonly [string, string])[] = [
  ["#3b1a5e", "#14061f"], // violet
  ["#0f5a4f", "#04201b"], // teal
  ["#27399e", "#0a1033"], // indigo
  ["#7a1d6a", "#260620"], // plum
  ["#4a5a14", "#171d05"], // slime green
  ["#1b5e7a", "#06222e"], // steel cyan
];
/**
 * Palette index per card: distinct local days among the cards, newest day first, take
 * the palette in order (cycling). Same day, same index. A card without a time gets null.
 */
export function dayColorIndexes(times: readonly (number | undefined)[]): (number | null)[] {
  const keys = times.map(dayKey);
  const days = [...new Set(keys.filter((k): k is string => k !== null))].sort().reverse();
  return keys.map((k) => (k === null ? null : days.indexOf(k) % DAY_PALETTE.length));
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
