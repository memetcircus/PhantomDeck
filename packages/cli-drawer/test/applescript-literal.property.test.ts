import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { appleScriptLiteral } from "../src/model/quoting";
import { decodeAppleScriptLiteral } from "./helpers/applescript-decoder";

/** True when every `"` strictly between the delimiters is preceded by an odd run of `\`. */
function hasNoUnescapedQuote(literal: string): boolean {
  const body = Array.from(literal).slice(1, -1);
  let backslashes = 0;
  for (const ch of body) {
    if (ch === '"' && backslashes % 2 === 0) return false;
    backslashes = ch === "\\" ? backslashes + 1 : 0;
  }
  return true;
}

// Full-unicode characters mixed with the characters the escaping must handle.
const unit = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom('"', "\\", "\n", "\r", "\t", "\0", "\u0007", "\u001b", "\u007f", "\u2028") },
  { weight: 5, arbitrary: fc.fullUnicode() },
);

describe("appleScriptLiteral", () => {
  // Feature: phantomdeck-cli, Property 17: AppleScript literal round trip
  // **Validates: Requirements 27.3, 27.4**
  it("decodes back to the input and has no unescaped double quote", () => {
    fc.assert(
      fc.property(fc.string({ unit, maxLength: 64 }), (s) => {
        const literal = appleScriptLiteral(s);
        expect(literal.startsWith('"') && literal.endsWith('"')).toBe(true);
        expect(hasNoUnescapedQuote(literal)).toBe(true);
        expect(decodeAppleScriptLiteral(literal)).toBe(s);
      }),
      { numRuns: 200 },
    );
  });
});
