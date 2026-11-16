import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { shellQuote } from "../src/model/quoting";
import { splitPosixWords } from "./helpers/posix-splitter";

const run = promisify(execFile);

/**
 * Real shells for the round trip. `/bin/sh` is required; `/bin/zsh -f`
 * (no startup files) is added when present.
 */
const SHELLS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["/bin/sh", []],
  ...(existsSync("/bin/zsh") ? ([["/bin/zsh", ["-f"]]] as const) : []),
];

/**
 * Print `s` through `shell -c 'printf %s ' + shellQuote(s)`. The command is
 * one argv entry passed by `execFile` (no outer shell), so only the quoted
 * word reaches the shell parser. Returns the raw stdout bytes.
 */
async function printThrough(shell: string, flags: readonly string[], s: string): Promise<Buffer> {
  const { stdout } = await run(shell, [...flags, "-c", "printf %s " + shellQuote(s)], {
    encoding: "buffer",
    timeout: 5_000,
    env: { PATH: "/usr/bin:/bin", LC_ALL: "C" },
  });
  return stdout;
}

// Characters the quoting must handle (quote, backslash, blanks, expansions,
// globs, operators) mixed with full-unicode code points. NUL is excluded:
// argv entries are C strings, so a NUL can never reach a shell (R27.6 refuses
// such values before quoting).
const unit = fc
  .oneof(
    {
      weight: 3,
      arbitrary: fc.constantFrom(
        "'", "\\", '"', " ", "\t", "\n", "\r", "$", "`", "!", "*", "?", "[", "]", "{", "}",
        "~", "#", ";", "|", "&", "<", ">", "(", ")", "%", "-", "\u001b", "\u007f", "é", "👻",
      ),
    },
    { weight: 5, arbitrary: fc.fullUnicode() },
  )
  .filter((ch) => ch !== "\0");

describe("shellQuote", () => {
  // Feature: phantomdeck-cli, Property 18: POSIX shell quoting round trip
  // **Validates: Requirements 27.5, 27.6**
  it("is one word equal to the input for the reference splitter and the real shells", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ unit, maxLength: 24 }), async (s) => {
        const quoted = shellQuote(s);
        expect(splitPosixWords(quoted)).toEqual([s]);
        const expected = Buffer.from(s, "utf8");
        for (const [shell, flags] of SHELLS) {
          const out = await printThrough(shell, flags, s);
          expect(out.equals(expected), `${shell} printed ${JSON.stringify(out.toString("utf8"))}`).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
  }, 60_000);
});
