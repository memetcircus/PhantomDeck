/**
 * Card state (R7; design "Card state"). Pure, no I/O.
 *
 * Inputs are the Lease liveness and the tracked `messages.jsonl` state only.
 * `session.json` `status` is not an input (R7.7), and no timeout returns a
 * working card to idle (Open Question 21).
 */
import type { LastTurn, LogState } from "./log-records";
export type CardState = "waiting" | "working" | "idle" | "past";
export interface CardStateInput {
  /** False only for PastScanner entries; a dead lease is not live (R7.6). */
  readonly live: boolean;
  readonly lastTurn: LastTurn;
  readonly openApprovals: number;
}
/** R7.1 to R7.5. */
export function cardState(i: CardStateInput): CardState {
  if (!i.live) return "past";
  if (i.lastTurn !== "turn_start") return "idle";
  return i.openApprovals > 0 ? "waiting" : "working";
}
const RANK: Readonly<Record<Exclude<CardState, "past">, number>> = { idle: 0, working: 1, waiting: 2 };
/**
 * Card_State of a Session_Group (R7.13 to R7.15). `members[0]` is the parent,
 * the rest are its Tangent_Childs. Each member's own state goes through
 * `cardState` with `live: true`, so an approval in one file never combines
 * with an open turn in another. The group takes the highest of `waiting`,
 * `working`, `idle`. With no children it equals `cardState` of the parent.
 */
export function groupCardState(members: readonly LogState[]): Exclude<CardState, "past"> {
  let best: Exclude<CardState, "past"> = "idle";
  for (const m of members) {
    const s = cardState({ live: true, lastTurn: m.lastTurn, openApprovals: m.openApprovals.size });
    if (s !== "past" && RANK[s] > RANK[best]) best = s;
  }
  return best;
}
/** A Live_CLI_Session is a Waiting_Session when its group state is `waiting` (R23.10). */
export function isWaitingGroup(members: readonly LogState[]): boolean {
  return groupCardState(members) === "waiting";
}
