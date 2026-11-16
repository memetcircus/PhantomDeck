import { describe, expect, it } from "vitest";
import { SESSION_SLOT_COUNT, SLOT_KEY_IDS } from "../src/drawer/layout";
import { type CardInput, type CardState, fillSlots, orderCards } from "../src/model/order";

const id = (n: number): string => `sess_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const card = (n: number, state: CardState, timeMs: number): CardInput => ({ sessionId: id(n), state, timeMs });
const ids = (cards: readonly (CardInput | null)[]): (string | null)[] => cards.map((c) => c?.sessionId ?? null);

describe("orderCards (R9.1 to R9.4, R9.6)", () => {
  it("orders waiting, working, idle, then past, newest first in each group", () => {
    const input = [
      card(1, "past", 500),
      card(2, "idle", 100),
      card(3, "working", 50),
      card(4, "waiting", 10),
      card(5, "idle", 300),
      card(6, "past", 900),
      card(7, "waiting", 20),
    ];
    expect(ids(orderCards(input))).toEqual([id(7), id(4), id(3), id(5), id(2), id(6), id(1)]);
  });

  it("breaks equal times by Session_Id ascending, independent of input order", () => {
    const a = [card(3, "idle", 100), card(1, "idle", 100), card(2, "idle", 100)];
    expect(ids(orderCards(a))).toEqual([id(1), id(2), id(3)]);
    expect(ids(orderCards([...a].reverse()))).toEqual([id(1), id(2), id(3)]);
  });

  it("keeps a Session_Id once, the first card after sorting", () => {
    const input = [card(1, "past", 900), card(1, "idle", 10), card(2, "idle", 50), card(2, "idle", 80)];
    const out = orderCards(input);
    expect(out).toEqual([card(2, "idle", 80), card(1, "idle", 10)]);
  });

  it("does not change the input and keeps extra fields", () => {
    const input = [{ ...card(2, "idle", 1), title: "b" }, { ...card(1, "waiting", 1), title: "a" }];
    const copy = structuredClone(input);
    expect(orderCards(input).map((c) => c.title)).toEqual(["a", "b"]);
    expect(input).toEqual(copy);
  });

  it("sorts a non-finite time as the oldest", () => {
    expect(ids(orderCards([card(1, "idle", Number.NaN), card(2, "idle", 0)]))).toEqual([id(2), id(1)]);
  });
});

describe("fillSlots (R8.2, R8.3, R9.5)", () => {
  it("has one entry per slot key, (0,2) to (2,4)", () => {
    expect(SLOT_KEY_IDS).toHaveLength(SESSION_SLOT_COUNT);
    expect(fillSlots([])).toEqual(Array(9).fill(null));
  });

  it("pads fewer than nine cards with null", () => {
    expect(ids(fillSlots(orderCards([card(2, "idle", 1), card(1, "waiting", 1)])))).toEqual([
      id(1),
      id(2),
      ...Array(7).fill(null),
    ]);
  });

  it("shows only the first nine of more than nine cards", () => {
    const input = Array.from({ length: 12 }, (_, i) => card(i + 1, "past", i));
    const slots = fillSlots(orderCards(input));
    expect(slots).toHaveLength(9);
    expect(ids(slots)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4].map(id));
  });
});
