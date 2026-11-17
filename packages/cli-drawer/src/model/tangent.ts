/**
 * Tangent toggle (R22, design "Tangent toggle"). Pure, no I/O.
 *
 * The deck keeps one tangent flag per Live_CLI_Session. Deck presses flip it,
 * and a `turn_start` dated later than the last flag change corrects it: on
 * for a record in a Tangent_Child, off for a record in the session's own
 * `messages.jsonl` (R22.5, owner decision 2026-11-17, Open Question 22,
 * option 2). Entering or leaving a tangent writes nothing to disk (check C2),
 * so a tangent entered or left by hand stays invisible until the next turn.
 *
 * The key's activity comes from the Tangent_Child files only (R22.7 to
 * R22.10); the parent's own turns never light the Tangent key.
 */
import type { FixedCommand } from "./commands";
import type { LogState } from "./log-records";

/** The flag of one Live_CLI_Session and the time (ms) of its last change. */
export interface TangentFlag {
  readonly on: boolean;
  readonly changedAt: number;
}

/** Tangent flags keyed by Session_Id. */
export type TangentFlags = ReadonlyMap<string, TangentFlag>;

export type TangentEvent =
  /** The first poll that lists the session: the baseline of "after the last flag change". */
  | { readonly type: "seen"; readonly sessionId: string; readonly now: number }
  | { readonly type: "press"; readonly target: string; readonly guard: "pass" | "fail"; readonly now: number }
  | { readonly type: "turnStart"; readonly sessionId: string; readonly source: "parent" | "child"; readonly at: number }
  | { readonly type: "ended"; readonly sessionId: string };

export const EMPTY_TANGENT_FLAGS: TangentFlags = new Map();

const TANGENT_CMD: FixedCommand = Object.freeze({ name: "tangent" });

function withFlag(flags: TangentFlags, sessionId: string, flag: TangentFlag): TangentFlags {
  const next = new Map(flags);
  next.set(sessionId, flag);
  return next;
}

/**
 * One step of the flag state machine. Returns `flags` itself when nothing
 * changes; never mutates it.
 *
 * - `seen` adds `{ on: false, changedAt: now }` when the session has no entry.
 * - A passing press flips `on`, sets `changedAt = now` and sends `/tangent`
 *   (R22.1); a session with no entry counts as off. A failing press changes
 *   nothing and sends nothing (R22.3).
 * - `turnStart` with `at > changedAt` sets `on = (source === "child")` and
 *   `changedAt = at` and sends nothing (R22.5); an older or equal time, or a
 *   session with no entry, changes nothing.
 * - `ended` removes the entry (R22.4).
 */
export function tangentStep(flags: TangentFlags, e: TangentEvent): [TangentFlags, FixedCommand[]] {
  switch (e.type) {
    case "seen":
      return [flags.has(e.sessionId) ? flags : withFlag(flags, e.sessionId, { on: false, changedAt: e.now }), []];
    case "press": {
      if (e.guard !== "pass") return [flags, []];
      const on = flags.get(e.target)?.on ?? false;
      return [withFlag(flags, e.target, { on: !on, changedAt: e.now }), [TANGENT_CMD]];
    }
    case "turnStart": {
      const f = flags.get(e.sessionId);
      if (f === undefined || !(e.at > f.changedAt)) return [flags, []];
      return [withFlag(flags, e.sessionId, { on: e.source === "child", changedAt: e.at }), []];
    }
    case "ended": {
      if (!flags.has(e.sessionId)) return [flags, []];
      const next = new Map(flags);
      next.delete(e.sessionId);
      return [next, []];
    }
  }
}

type TurnStartEvent = Extract<TangentEvent, { type: "turnStart" }>;

/**
 * Applies one poll's `turnStart` events. They are sorted by `at` ascending;
 * on equal times a parent record comes before a child record (so the child
 * wins the tie), then by Session_Id. The result therefore does not depend on
 * the delivery order, and delivering the same batch again changes nothing,
 * because a step applies only when `at > changedAt`.
 */
export function applyTurnStarts(flags: TangentFlags, events: readonly TurnStartEvent[]): TangentFlags {
  const sorted = [...events].sort(
    (a, b) =>
      a.at - b.at ||
      (a.source === b.source ? 0 : a.source === "parent" ? -1 : 1) ||
      (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0),
  );
  let next = flags;
  for (const e of sorted) [next] = tangentStep(next, e);
  return next;
}

/** The part of a Live_CLI_Session the `turnStart` events come from. */
export interface TangentSource {
  readonly sessionId: string;
  readonly lastTurnStartAt?: number;
  readonly children: readonly { readonly log: LogState }[];
}

/**
 * The `turnStart` events of one poll for one session: one from the parent's
 * own `lastTurnStartAt` and one from each Tangent_Child's, skipping absent
 * values, in ascending `at` order.
 */
export function turnStartEvents(s: TangentSource): TurnStartEvent[] {
  const out: TurnStartEvent[] = [];
  if (s.lastTurnStartAt !== undefined) out.push({ type: "turnStart", sessionId: s.sessionId, source: "parent", at: s.lastTurnStartAt });
  for (const c of s.children) {
    const at = c.log.lastTurnStartAt;
    if (at !== undefined) out.push({ type: "turnStart", sessionId: s.sessionId, source: "child", at });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** What the Tangent key shows. */
export interface TangentKeyView {
  readonly on: boolean;
  readonly activity: "blink" | "strip" | "none";
}

const openTurn = (s: LogState): boolean => s.lastTurn === "turn_start";

/**
 * `on` is the flag of the display target (R22.2). `activity` is `blink` when
 * any Tangent_Child has an Open_Turn and an Open_Approval (R22.7), else
 * `strip` when any has an Open_Turn (R22.8), else `none` (R22.9). Both are
 * independent (R22.10).
 */
export function tangentKeyView(i: { readonly flag: boolean; readonly children: readonly LogState[] }): TangentKeyView {
  const turns = i.children.filter(openTurn);
  const activity = turns.some((c) => c.openApprovals.size > 0) ? "blink" : turns.length > 0 ? "strip" : "none";
  return { on: i.flag, activity };
}

/** A Live_CLI_Session as the display target choice sees it. */
export interface DisplayCandidate {
  readonly sessionId: string;
  readonly tty: string | null;
  readonly activityMs: number;
}

/**
 * The display target of the Tangent key (R22.2, R7.20): the last Send_Target
 * when it is still live, else the live session with a tty and the newest
 * Activity_Time (ties by the smaller Session_Id, as `chooseSendTarget`), else
 * null. `live` holds Live_CLI_Sessions only, never a Tangent_Child.
 */
export function displayTarget<T extends DisplayCandidate>(live: readonly T[], lastSent: string | null): T | null {
  if (lastSent !== null) {
    const hit = live.find((s) => s.sessionId === lastSent);
    if (hit !== undefined) return hit;
  }
  let best: T | null = null;
  for (const s of live) {
    if (s.tty === null) continue;
    if (best === null || s.activityMs > best.activityMs || (s.activityMs === best.activityMs && s.sessionId < best.sessionId)) best = s;
  }
  return best;
}
