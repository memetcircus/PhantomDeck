/** `findEmptySession` against the row shape the live Gateway returned (redacted, 2026-11-19). */
import { describe, expect, it } from "vitest";
import { findEmptySession, parseSlotList } from "../src/crew/model";

const live = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  title: "New Session\u2026", // the Gateway uses U+2026, not three dots
  mode: "",
  messages: [],
  running: false,
  needs_input: false,
  pending_approval: false,
  created: "2026-11-19T18:14:57.250013+03:00",
  last_ts: "",
  last_turn_ts: "",
  ...over,
});

describe("findEmptySession on live rows", () => {
  it("reuses a deck-created slot with the real default title", () => {
    const rows = parseSlotList([live("phantomdeck-261119-181457")])!;
    expect(findEmptySession(rows)).toBe("phantomdeck-261119-181457");
  });
  it("still accepts the three-dot title", () => {
    const rows = parseSlotList([live("a", { title: "New Session..." })])!;
    expect(findEmptySession(rows)).toBe("a");
  });
  it("never reuses a slot with messages, running, pending approval or another title", () => {
    const rows = parseSlotList([
      live("m", { messages: [{}] }),
      live("r", { running: true }),
      live("p", { pending_approval: true }),
      live("o", { orchestrating: true }),
      live("t", { title: "Fixing Wording" }),
    ])!;
    expect(findEmptySession(rows)).toBeUndefined();
  });
});
