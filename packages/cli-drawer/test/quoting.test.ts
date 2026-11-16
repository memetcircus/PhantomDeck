import { describe, expect, it } from "vitest";
import { appleScriptLiteral, shellQuote } from "../src/model/quoting";
import { decodeAppleScriptLiteral } from "./helpers/applescript-decoder";
import { splitPosixWords } from "./helpers/posix-splitter";

const SAMPLES: readonly string[] = [
  "",
  "plain",
  "it's",
  "''",
  'say "hi"',
  "back\\slash",
  "trailing\\",
  "line1\nline2",
  "cr\rtab\t",
  "$HOME and ${PATH}",
  "`whoami` and $(id)",
  "; rm -rf / #",
  "a && b | c > d",
  "/Users/me/My Projects/ghost's \"lair\"",
  "çğıöşü — 幽霊 🎃",
];

describe("shellQuote (R27.5)", () => {
  it("wraps in single quotes and escapes each quote as '\\''", () => {
    expect(shellQuote("")).toBe("''");
    expect(shellQuote("abc")).toBe("'abc'");
    expect(shellQuote("it's")).toBe("'it'\\''s'");
  });

  it.each(SAMPLES)("reads back as exactly one word: %j", (s) => {
    expect(splitPosixWords(shellQuote(s))).toEqual([s]);
  });

  it("keeps quoted words separate in a command", () => {
    const cmd = `cd -- ${shellQuote("/tmp/a b")} && ${shellQuote("/opt/kiro-cli")}`;
    expect(splitPosixWords(cmd)).toEqual(["cd", "--", "/tmp/a b", "&&", "/opt/kiro-cli"]);
  });
});

describe("appleScriptLiteral (R27.3)", () => {
  it("escapes backslash, double quote, newline, return and tab", () => {
    expect(appleScriptLiteral("")).toBe('""');
    expect(appleScriptLiteral('a"b')).toBe('"a\\"b"');
    expect(appleScriptLiteral("a\\b")).toBe('"a\\\\b"');
    expect(appleScriptLiteral("a\nb\rc\td")).toBe('"a\\nb\\rc\\td"');
    expect(appleScriptLiteral("çğ 🎃")).toBe('"çğ 🎃"');
  });

  it.each(SAMPLES)("decodes back to the input: %j", (s) => {
    const lit = appleScriptLiteral(s);
    expect(lit).not.toMatch(/[\n\r]/);
    expect(decodeAppleScriptLiteral(lit)).toBe(s);
  });
});

describe("reference helpers refuse malformed input", () => {
  it("AppleScript decoder", () => {
    for (const bad of ["", "abc", '"open', '"a"b"', '"a\\q"', '"a\\', '"a" ']) {
      expect(() => decodeAppleScriptLiteral(bad)).toThrow();
    }
  });

  it("POSIX splitter", () => {
    for (const bad of ["'open", "a\\", "a\\\nb", "$x", "`id`", '"x"', "a;b", "a|b", "a&b", "~", "*"]) {
      expect(() => splitPosixWords(bad)).toThrow();
    }
    expect(splitPosixWords("a 'b c' d\\ e ''")).toEqual(["a", "b c", "d e", ""]);
  });
});
