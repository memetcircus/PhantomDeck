import { describe, expect, it } from "vitest";
import { parseWindowList, selectMainWindow, type WindowInfo } from "../src/window.ts";

const win = (over: Partial<WindowInfo>): WindowInfo => ({
  id: 1,
  owner: "Stream Deck",
  name: "",
  layer: 0,
  onScreen: true,
  alpha: 1,
  width: 850,
  height: 1010,
  ...over,
});

describe("selectMainWindow", () => {
  it("picks the largest qualifying window of the owner", () => {
    const picked = selectMainWindow(
      [win({ id: 1, width: 500, height: 500 }), win({ id: 2 }), win({ id: 3, width: 700, height: 450 })],
      "Stream Deck",
    );
    expect(picked?.id).toBe(2);
  });

  it("ignores other apps, off-screen, non-zero layer, transparent and small windows", () => {
    const picked = selectMainWindow(
      [
        win({ id: 1, owner: "Finder" }),
        win({ id: 2, onScreen: false }),
        win({ id: 3, layer: 25 }),
        win({ id: 4, alpha: 0 }),
        win({ id: 5, width: 2560, height: 30 }),
      ],
      "Stream Deck",
    );
    expect(picked).toBeUndefined();
  });

  it("returns undefined for an empty list", () => {
    expect(selectMainWindow([], "Stream Deck")).toBeUndefined();
  });
});

describe("parseWindowList", () => {
  it("keeps valid rows and drops malformed ones", () => {
    const json = JSON.stringify([
      { id: 5, owner: "Stream Deck", name: "x", layer: 0, onScreen: true, alpha: 1, width: 10, height: 20 },
      { id: "bad" },
      null,
    ]);
    expect(parseWindowList(json)).toEqual([
      { id: 5, owner: "Stream Deck", name: "x", layer: 0, onScreen: true, alpha: 1, width: 10, height: 20 },
    ]);
  });

  it("returns an empty list for non-array JSON", () => {
    expect(parseWindowList("{}")).toEqual([]);
  });
});
