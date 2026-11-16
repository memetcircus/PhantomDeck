import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type CardInput, type CardState, fillSlots, orderCards } from "../src/model/order";
// --- Reference model ---------------------------------------------------------
// Written from R9.1 to R9.6 and the design "Ordering" text. Shares no code with
// `order.ts`: it first picks one card per Session_Id (the best one, earliest
// input on a full tie), then sorts by a numeric key tuple.
interface TaggedCard extends CardInput {
  /** Input position, so the test can tell which duplicate survived. */
  readonly tag: number;
}
const GROUPS: readonly CardState[] = ["waiting", "working", "idle", "past"];
/** Non-finite times count as the oldest. */
const refTime = (t: number): number => (Number.isFinite(t) ? t : -Infinity);
/** Negative when `a` comes before `b`. */
function refBefore(a: CardInput, b: CardInput): number {
  const ga = GROUPS.indexOf(a.state);
  const gb = GROUPS.indexOf(b.state);
  if (ga !== gb) return ga - gb;
  const ta = refTime(a.timeMs);
  const tb = refTime(b.timeMs);
  if (ta !== tb) return tb > ta ? 1 : -1;
  if (a.sessionId === b.sessionId) return 0;
  return a.sessionId < b.sessionId ? -1 : 1;
}
function refOrder(cards: readonly TaggedCard[]): TaggedCard[] {
  const best = new Map<string, TaggedCard>();
  for (const c of cards) {
    const prev = best.get(c.sessionId);
    if (prev === undefined || refBefore(c, prev) < 0) best.set(c.sessionId, c);
  }
  return [...best.values()].sort(refBefore);
}
function refSlots(cards: readonly TaggedCard[]): (TaggedCard | null)[] {
  const order = refOrder(cards).slice(0, 9);
  while (order.length < 9) order.push(null as unknown as TaggedCard);
  return order;
}
// --- Generators --------------------------------------------------------------
// A small id pool and a small time pool make duplicate Session_Ids and equal
// times common. NaN and the infinities cover non-finite times.
const ID_POOL = Array.from({ length: 14 }, (_, n) => `sess_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`);
const timeArb = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(0, 1000, 2000, 3000) },
  { weight: 3, arbitrary: fc.integer({ min: -1e6, max: 1e12 }) },
  { weight: 1, arbitrary: fc.constantFrom(Number.NaN, Infinity, -Infinity) },
);
const cardArb = fc.record({
  sessionId: fc.constantFrom(...ID_POOL),
  state: fc.constantFrom(...GROUPS),
  timeMs: timeArb,
});
const listArb = fc
  .array(cardArb, { maxLength: 30 })
  .map((cs) => cs.map((c, tag): TaggedCard => ({ ...c, tag })));
describe("order property", () => {
  // Feature: phantomdeck-cli, Property 7: Session ordering and slots
  // **Validates: Requirements 8.2, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6**
  it("fillSlots(orderCards(list)) is nine unique, grouped, newest-first slots padded at the end", () => {
    fc.assert(
      fc.property(listArb, (list) => {
        const ordered = orderCards(list);
        const slots = fillSlots(ordered);
        expect(slots).toHaveLength(9);
        // Matches the reference, including which duplicate survived.
        expect(slots.map((c) => c?.tag ?? null)).toEqual(refSlots(list).map((c) => c?.tag ?? null));
        const cards = slots.filter((c): c is TaggedCard => c !== null);
        // Each Session_Id at most once.
        expect(new Set(cards.map((c) => c.sessionId)).size).toBe(cards.length);
        // Padding only after the last card.
        const firstEmpty = slots.indexOf(null);
        if (firstEmpty >= 0) expect(slots.slice(firstEmpty).every((c) => c === null)).toBe(true);
        // Group order, then newest first, then Session_Id.
        for (let i = 1; i < cards.length; i++) {
          const a = cards[i - 1] as TaggedCard;
          const b = cards[i] as TaggedCard;
          const ga = GROUPS.indexOf(a.state);
          const gb = GROUPS.indexOf(b.state);
          expect(ga).toBeLessThanOrEqual(gb);
          if (ga === gb) {
            const ta = refTime(a.timeMs);
            const tb = refTime(b.timeMs);
            expect(ta).toBeGreaterThanOrEqual(tb);
            if (ta === tb) expect(a.sessionId < b.sessionId).toBe(true);
          }
        }
        // The first nine cards of the full order.
        expect(cards).toEqual(ordered.slice(0, 9));
        expect(cards.length).toBe(Math.min(9, new Set(list.map((c) => c.sessionId)).size));
      }),
      { numRuns: 200 },
    );
  });
});
