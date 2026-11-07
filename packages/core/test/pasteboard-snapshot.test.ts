import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { deserializeSnapshot, serializeSnapshot, type PasteboardItems } from "../src/automation/pasteboard-snapshot";

describe("pasteboard snapshot serialization", () => {
  // **Validates: Requirements 16.1, 16.2**
  it("round-trips arbitrary binary data across multiple items and types", () => {
    const type = fc.string({ minLength: 1, maxLength: 20 });
    const entry = fc.record({ type, data: fc.uint8Array({ maxLength: 300 }) });
    fc.assert(
      fc.property(fc.array(fc.array(entry, { maxLength: 5 }), { maxLength: 5 }), (items: PasteboardItems) => {
        expect(deserializeSnapshot(serializeSnapshot(items))).toEqual(items);
      }),
    );
  });
  it("rejects malformed input", () => {
    expect(() => deserializeSnapshot('{"version":2,"items":[]}')).toThrow();
    expect(() => deserializeSnapshot('{"version":1,"items":[{"types":[{"type":"a","base64":"!!"}]}]}')).toThrow();
  });
});
