/**
 * `messages.jsonl` records (R6, R7; design "LogTracker"). Pure, no I/O.
 *
 * Checks C1 and C2 (kiro-cli 3.3.0): the record type is `payload.type` (the
 * top-level `type` is a fallback). A turn is `turn_start` ... `turn_end`;
 * Ctrl+C closes it with `turn_end` `stopReason` `cancelled`. A tool approval
 * is a `pending_interaction` with `interactionType` `tool_approval`, resolved
 * by an `interaction_resolved` with the same `toolCallId`. `user_input`
 * interactions are questions, not approvals, and are ignored (R6.2).
 * `/compact` and `/tangent` write no turn record (R7.10).
 *
 * A `turn_start` keeps its record `timestamp` (ISO string, top level) as
 * `at` in ms, and the state keeps the newest one as `lastTurnStartAt`. The
 * Tangent key corrects its flag from it (R22.5, design "Tangent toggle").
 *
 * Only the record kind and the `toolCallId` leave the parser, so prompt and
 * message text never reach the state, a log line or an image (R10.9, R28.2).
 */
/** The type of the last Turn_Record, or null when the file holds none. */
export type LastTurn = "turn_start" | "turn_end" | null;
/** The derived state of one `messages.jsonl`. */
export interface LogState {
  /** `toolCallId`s of `tool_approval` records with no later `interaction_resolved`. */
  readonly openApprovals: ReadonlySet<string>;
  readonly lastTurn: LastTurn;
  /** Count of `turn_start` records read so far; absent means 0. The Voice key uses it to see a keyboard Enter. */
  readonly turnStarts?: number;
  /** `timestamp` (ms) of the last `turn_start` that carried a valid one; absent means none. */
  readonly lastTurnStartAt?: number;
}
/** One relevant record. Everything else in the line is dropped. */
export type LogRecord =
  | { readonly kind: "pending"; readonly toolCallId: string }
  | { readonly kind: "resolved"; readonly toolCallId: string }
  | { readonly kind: "turn"; readonly type: "turn_start" | "turn_end"; readonly at?: number };
/** The state of a missing file or a file with no relevant record (R7.5). */
export const EMPTY_LOG_STATE: LogState = Object.freeze({ openApprovals: new Set<string>(), lastTurn: null });
function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
/** A record `timestamp` in ms: an ISO string or a finite number, else null. */
function timestampMs(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

/** Null for blank, malformed or irrelevant lines (R6.2, R6.5). */
export function parseLine(line: string): LogRecord | null {
  if (line.trim() === "") return null;
  let doc: unknown;
  try {
    doc = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(doc)) return null;
  const payload = doc.payload;
  const src = isObject(payload) && typeof payload.type === "string" ? payload : doc;
  const type = src.type;
  if (type === "turn_start" || type === "turn_end") {
    const at = timestampMs(doc.timestamp);
    return at === null ? { kind: "turn", type } : { kind: "turn", type, at };
  }
  const id = src.toolCallId;
  if (typeof id !== "string") return null;
  if (type === "pending_interaction") {
    return src.interactionType === "tool_approval" ? { kind: "pending", toolCallId: id } : null;
  }
  if (type === "interaction_resolved") return { kind: "resolved", toolCallId: id };
  return null;
}
/**
 * `pending` adds its id, `resolved` deletes it (R6.3), a Turn_Record sets
 * `lastTurn`. No rule looks at the type of the last record (R6.4). Returns
 * `s` itself when nothing changes; never mutates `s`.
 */
export function applyRecord(s: LogState, r: LogRecord): LogState {
  switch (r.kind) {
    case "turn":
      if (r.type === "turn_start") {
        const next: LogState = { ...s, lastTurn: r.type, turnStarts: (s.turnStarts ?? 0) + 1 };
        // A turn_start with no valid timestamp keeps the previous time.
        return r.at === undefined ? next : { ...next, lastTurnStartAt: r.at };
      }
      return s.lastTurn === r.type ? s : { ...s, lastTurn: r.type };
    case "pending": {
      if (s.openApprovals.has(r.toolCallId)) return s;
      const next = new Set(s.openApprovals);
      next.add(r.toolCallId);
      return { ...s, openApprovals: next };
    }
    case "resolved": {
      if (!s.openApprovals.has(r.toolCallId)) return s;
      const next = new Set(s.openApprovals);
      next.delete(r.toolCallId);
      return { ...s, openApprovals: next };
    }
  }
}

/** Apply complete lines in order, starting from `s`. */
export function applyLines(lines: Iterable<string>, s: LogState = EMPTY_LOG_STATE): LogState {
  let state = s;
  for (const line of lines) {
    const r = parseLine(line);
    if (r !== null) state = applyRecord(state, r);
  }
  return state;
}
