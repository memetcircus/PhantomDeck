import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MODIFIERS, NAMED_KEYS, formatShortcut, parseShortcut } from "../src/automation/shortcut";
import type { Shortcut } from "../src/automation/shortcut";
import { FakeAutomation } from "./fakes/fake-automation";

const keyArb = fc.oneof(
  fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz0123456789".split("")),
  fc.constantFrom(...NAMED_KEYS),
);
// Canonical form: modifiers unique, in MODIFIERS order, at least one.
const shortcutArb: fc.Arbitrary<Shortcut> = fc
  .record({
    key: keyArb,
    modifiers: fc.subarray([...MODIFIERS], { minLength: 1 }),
  });

describe("shortcut", () => {
  // **Validates: Requirements 29.1**
  it("SH-1: parse(format(s)) equals s", () => {
    fc.assert(
      fc.property(shortcutArb, (s) => {
        const r = parseShortcut(formatShortcut(s));
        expect(r).toEqual({ ok: true, shortcut: s });
      }),
    );
  });

  // **Validates: Requirements 29.1**
  it("SH-1: format(parse(text)) is stable for any modifier order and case", () => {
    fc.assert(
      fc.property(shortcutArb, fc.boolean(), (s, upper) => {
        const shuffled = [...s.modifiers].reverse();
        const text = [...shuffled, s.key].join("+");
        const r = parseShortcut(upper ? text.toUpperCase() : text);
        expect(r.ok).toBe(true);
        if (r.ok) expect(formatShortcut(r.shortcut)).toBe(formatShortcut(s));
      }),
    );
  });

  it("parses the config example", () => {
    expect(parseShortcut("ctrl+opt+d")).toEqual({
      ok: true,
      shortcut: { key: "d", modifiers: ["ctrl", "opt"] },
    });
  });

  it.each([
    "",
    "   ",
    "d",
    "cmd+",
    "+d",
    "cmd++d",
    "hyper+d",
    "cmd+cmd+d",
    "cmd+dd",
    "cmd+f13",
    "cmd+shift",
  ])("rejects %j with a message", (text) => {
    const r = parseShortcut(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message.length).toBeGreaterThan(0);
  });

  it("rejects arbitrary non-shortcut strings without throwing", () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        const r = parseShortcut(text);
        if (!r.ok) expect(r.message).not.toBe("");
      }),
    );
  });

  it("formatShortcut throws on an invalid shortcut", () => {
    expect(() => formatShortcut({ key: "dd", modifiers: ["cmd"] })).toThrow();
    expect(() => formatShortcut({ key: "d", modifiers: [] })).toThrow();
    expect(() => formatShortcut({ key: "d", modifiers: ["cmd", "cmd"] })).toThrow();
  });
});

describe("FakeAutomation", () => {
  it("records calls in order", async () => {
    const fake = new FakeAutomation();
    await fake.pressShortcut({ key: "c", modifiers: ["cmd"] });
    await fake.delay(150);
    await fake.pasteboard.writeText("hi");
    await fake.isKiroFrontmost();
    await fake.notify("t", "m");
    expect(fake.methodNames).toEqual([
      "pressShortcut",
      "delay",
      "pasteboard.writeText",
      "isKiroFrontmost",
      "notify",
    ]);
    expect(fake.calls[1]!.args).toEqual([150]);
  });

  it("snapshot and restore round-trip the clipboard", async () => {
    const fake = new FakeAutomation({ clipboardText: "mine" });
    const snap = await fake.pasteboard.snapshot();
    await fake.pasteboard.writeFileRefs(["/a.jpg"]);
    await fake.pasteboard.restore(snap);
    expect(await fake.pasteboard.readText()).toBe("mine");
    expect(fake.clipboardFiles).toEqual([]);
  });
});
