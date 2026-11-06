import { describe, expect, it } from "vitest";
import fc from "fast-check";
import path from "node:path";
import { candidateDirNames, isValidSessionId } from "../src/work/session-id";

const BASE = path.resolve("/tmp/phantomdeck-sessions");

function staysInside(name: string): boolean {
  const joined = path.join(BASE, name);
  return path.dirname(joined) === BASE && path.basename(joined) === name;
}

describe("isValidSessionId", () => {
  it("accepts typical ids", () => {
    expect(isValidSessionId("sess_0a1b2c3d-4e5f")).toBe(true);
    expect(isValidSessionId("a")).toBe(true);
  });

  it("accepts 128 chars and rejects 129", () => {
    expect(isValidSessionId("a".repeat(128))).toBe(true);
    expect(isValidSessionId("a".repeat(129))).toBe(false);
  });

  it.each(["", "..", ".", "../x", "a/b", "a\\b", "a\0b", "a b", "a.b", "é"])(
    "rejects %j",
    (id) => {
      expect(isValidSessionId(id)).toBe(false);
    },
  );

  it("rejects non-strings", () => {
    for (const v of [undefined, null, 1, {}, [], ["a"], true]) {
      expect(isValidSessionId(v)).toBe(false);
    }
  });
});

describe("candidateDirNames", () => {
  it("returns the id and its sess_ form", () => {
    expect(candidateDirNames("abc")).toEqual(["abc", "sess_abc"]);
    expect(candidateDirNames("sess_abc")).toEqual(["sess_abc", "sess_sess_abc"]);
  });

  it("never contains duplicates", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const names = candidateDirNames(s);
        expect(new Set(names).size).toBe(names.length);
      }),
    );
  });
});

describe("HL-4: no accepted id leaves the sessions directory", () => {
  /** Validates: Requirements 6.9, 11.3 */
  it("holds for arbitrary strings and their candidate names", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (s) => {
        if (!isValidSessionId(s)) return;
        for (const name of candidateDirNames(s)) {
          expect(staysInside(name)).toBe(true);
        }
      }),
      { numRuns: 500 },
    );
  });

  it("holds for strings built from path-hostile characters", () => {
    const hostile = fc
      .array(fc.constantFrom(".", "/", "\\", "\0", "a", "_", "-", "%", "~"), { maxLength: 6 })
      .map((a) => a.join(""));
    fc.assert(
      fc.property(hostile, (s) => {
        if (!isValidSessionId(s)) return;
        for (const name of candidateDirNames(s)) {
          expect(staysInside(name)).toBe(true);
        }
      }),
      { numRuns: 500 },
    );
  });
});
