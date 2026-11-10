import { describe, expect, it } from "vitest";
import { applyFlowFeedback } from "../src/slot-action";
import type { Pos } from "@phantomdeck/core";

const pos: Pos = { row: 1, col: 2 };

describe("applyFlowFeedback", () => {
  it("maps ok to showOk", async () => {
    const calls: string[] = [];
    const deck = {
      showOk: async (p: Pos) => void calls.push(`ok:${p.row},${p.col}`),
      showAlert: async (p: Pos) => void calls.push(`alert:${p.row},${p.col}`),
    };

    await applyFlowFeedback(deck, pos, { feedback: "ok" });
    expect(calls).toEqual(["ok:1,2"]);
  });

  it("maps alert to showAlert", async () => {
    const calls: string[] = [];
    const deck = {
      showOk: async () => void calls.push("ok"),
      showAlert: async () => void calls.push("alert"),
    };

    await applyFlowFeedback(deck, pos, { feedback: "alert" });
    expect(calls).toEqual(["alert"]);
  });

  it("does nothing for ignored", async () => {
    const calls: string[] = [];
    const deck = {
      showOk: async () => void calls.push("ok"),
      showAlert: async () => void calls.push("alert"),
    };

    await applyFlowFeedback(deck, pos, { feedback: "ignored" });
    expect(calls).toEqual([]);
  });
});
