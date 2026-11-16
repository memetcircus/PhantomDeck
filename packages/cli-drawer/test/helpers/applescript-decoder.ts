/**
 * Pure reference decoder for one AppleScript string literal (test only).
 * The test suite runs no real AppleScript (R29.1), so the round trip of
 * `appleScriptLiteral` (Property 17) is checked against this model.
 *
 * Accepts exactly one literal: `"`, a body, `"`, nothing after it. In the
 * body an unescaped `"` ends the literal; `\\`, `\"`, `\n`, `\r` and `\t`
 * are the AppleScript escapes. Any other escape, a missing closing quote or
 * trailing text throws.
 */
export function decodeAppleScriptLiteral(literal: string): string {
  const chars = Array.from(literal);
  if (chars.length < 2 || chars[0] !== '"') throw new Error("literal must start with a double quote");
  let out = "";
  let i = 1;
  while (i < chars.length) {
    const ch = chars[i]!;
    if (ch === '"') {
      if (i !== chars.length - 1) throw new Error("unescaped double quote before the end of the literal");
      return out;
    }
    if (ch === "\\") {
      const next = chars[i + 1];
      if (next === undefined) throw new Error("dangling backslash");
      switch (next) {
        case "\\":
          out += "\\";
          break;
        case '"':
          out += '"';
          break;
        case "n":
          out += "\n";
          break;
        case "r":
          out += "\r";
          break;
        case "t":
          out += "\t";
          break;
        default:
          throw new Error(`unknown escape \\${next}`);
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  throw new Error("missing closing double quote");
}
