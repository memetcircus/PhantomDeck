/**
 * Session ordering and slots (R8.2, R8.3, R9.1 to R9.6). Pure, no I/O.
 *
 * Group rank: `waiting` 0, `working` 1, `idle` 2, `past` 3. Inside a group,
 * newer `timeMs` first, then Session_Id ascending. A repeated Session_Id
 * keeps its first card after sorting. `fillSlots` maps the order onto the
 * nine Session_Slots (`SLOT_KEY_IDS`, slot 1 at `(0,2)` to slot 9 at `(2,4)`).
 */
import { SESSION_SLOT_COUNT } from "../drawer/layout";

/** Card_State of a session card (design "Card state"). */
export type CardState = "waiting" | "working" | "idle" | "past";

/** One card to order. `timeMs` is Activity_Time, or `lastModifiedAt` for past cards. */
export interface CardInput {
  readonly sessionId: string;
  readonly state: CardState;
  readonly timeMs: number;
}

const RANK: Readonly<Record<CardState, number>> = { waiting: 0, working: 1, idle: 2, past: 3 };

/** A time that is not a finite number sorts as the oldest. */
const timeOf = (c: CardInput): number => (Number.isFinite(c.timeMs) ? c.timeMs : Number.NEGATIVE_INFINITY);

function compareCards(a: CardInput, b: CardInput): number {
  const rank = RANK[a.state] - RANK[b.state];
  if (rank !== 0) return rank;
  const ta = timeOf(a);
  const tb = timeOf(b);
  if (ta !== tb) return ta > tb ? -1 : 1;
  return a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0;
}

/**
 * Order cards by group rank, newest first, then Session_Id. Each Session_Id
 * appears once: the first card after sorting wins (R9.6). Extra fields of
 * the input objects are kept.
 */
export function orderCards<T extends CardInput>(cards: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const card of [...cards].sort(compareCards)) {
    if (seen.has(card.sessionId)) continue;
    seen.add(card.sessionId);
    out.push(card);
  }
  return out;
}

/** The first nine entries in slot order, padded with null. Always length 9 (R9.5). */
export function fillSlots<T>(ordered: readonly T[]): (T | null)[] {
  return Array.from({ length: SESSION_SLOT_COUNT }, (_, i) => (i < ordered.length ? (ordered[i] as T) : null));
}
