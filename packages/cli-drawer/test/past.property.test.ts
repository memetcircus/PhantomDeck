import { join } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createPastScanner } from "../src/io/past-scanner";
import { sessionsRoot } from "../src/io/session-locator";
import { type FakeNode, fakeTree } from "./helpers/fake-tree";

const HOME = "/Users/someone";
const ROOT = sessionsRoot(HOME);
const ID = "sess_12345678-1234-4123-8123-123456789abc";
const DIR = join(ROOT, "ws1", ID);
const MAX = 64 * 1024;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reference: the Property 4 rule written out on the parsed document, independent of the scanner. */
function reference(text: string, filter: string | undefined): { title: string; folder: string | null; lastModifiedMs: number } | null {
  if (Buffer.byteLength(text, "utf8") > MAX) return null;
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(doc)) return null;
  const meta = doc._meta;
  const kiro = isObj(meta) ? meta.kiro : undefined;
  if (!isObj(kiro) || !isObj(kiro.executionTarget)) return null;
  if (typeof doc.lastModifiedAt !== "string") return null;
  const ms = Date.parse(doc.lastModifiedAt);
  if (Number.isNaN(ms)) return null;
  const paths = doc.workspacePaths;
  const folder = Array.isArray(paths) && typeof paths[0] === "string" ? paths[0] : null;
  if (filter !== undefined && folder !== filter) return null;
  return { title: typeof doc.title === "string" ? doc.title : "", folder, lastModifiedMs: ms };
}

const FOLDERS = ["/w/a", "/w/b", "relative", ""];
const maybe = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: undefined });

const docArb = fc.record(
  {
    title: fc.oneof(fc.string({ maxLength: 12 }), fc.integer(), fc.constant(null)),
    lastModifiedAt: fc.oneof(
      fc.date({ min: new Date("2020-01-01"), max: new Date("2030-01-01"), noInvalidDate: true }).map((d) => d.toISOString()),
      fc.constantFrom("not a date", "", "2026-13-45T99:00:00Z"),
      fc.integer(),
    ),
    workspacePaths: fc.oneof(fc.array(fc.constantFrom(...FOLDERS), { maxLength: 2 }), fc.constant("nope")),
    _meta: fc.oneof(
      fc.constant({ kiro: { executionTarget: { kind: "local" } } }),
      fc.constant({ kiro: { executionTarget: "string" } }),
      fc.constant({ kiro: { executionTarget: [1] } }),
      fc.constant({ kiro: {} }),
      fc.constant(null),
    ),
    parentSessionId: fc.constantFrom(ID, "sess_x", 7),
    status: fc.constantFrom("in_progress", "completed", "idle"),
    source: fc.constantFrom("cli", "ide", "acp"),
  },
  { requiredKeys: [] },
);

const textArb = fc.oneof(
  { weight: 6, arbitrary: docArb.map((d) => JSON.stringify(d)) },
  { weight: 1, arbitrary: fc.constantFrom("{", "[]", "null", '"x"', "") },
  {
    weight: 1,
    arbitrary: docArb.map((d) => JSON.stringify({ ...d, pad: "x".repeat(MAX) })),
  },
);

function treeOf(text: string, lock: boolean): Map<string, FakeNode> {
  const m = new Map<string, FakeNode>();
  m.set(ROOT, { kind: "dir", mtimeMs: 1 });
  m.set(join(ROOT, "ws1"), { kind: "dir", mtimeMs: 1 });
  m.set(DIR, { kind: "dir", mtimeMs: 5 });
  m.set(join(DIR, "session.json"), { kind: "file", text, mtimeMs: 5 });
  if (lock) m.set(join(DIR, ".lock"), { kind: "file", text: "123", mtimeMs: 5 });
  return m;
}

async function listed(text: string, lock: boolean, filter: string | undefined) {
  const { fs } = fakeTree(treeOf(text, lock));
  return createPastScanner({ fs, home: HOME }).scan(1, new Set(), filter);
}

/** Replace `status` and `source` in a JSON object text; other texts stay as they are. */
function restyle(text: string, status: string, source: string): string {
  try {
    const doc: unknown = JSON.parse(text);
    if (isObj(doc)) return JSON.stringify({ ...doc, status, source });
  } catch {
    // not JSON
  }
  return text;
}

describe("Past-session classification (property)", () => {
  // Feature: phantomdeck-cli, Property 4: Past-session classification
  // **Validates: Requirements 5.2, 5.3, 5.4, 5.5, 5.7, 7.11**
  it("lists a session iff the marker, size, object and date rules and the filter hold; status, source and .lock change nothing", async () => {
    let hits = 0;
    await fc.assert(
      fc.asyncProperty(
        textArb,
        fc.boolean(),
        maybe(fc.constantFrom("/w/a", "/w/b")),
        fc.constantFrom("in_progress", "completed"),
        fc.constantFrom("cli", "ide"),
        async (text, lock, filter, status, source) => {
          const expected = reference(text, filter);
          const out = await listed(text, lock, filter);
          if (expected === null) expect(out).toEqual([]);
          else {
            hits++;
            expect(out).toEqual([{ sessionId: ID, dir: DIR, ...expected }]);
          }
          // Changing status, source or the .lock file never changes the result (R5.2).
          const other = restyle(text, status, source);
          if (Buffer.byteLength(other, "utf8") <= MAX || Buffer.byteLength(text, "utf8") > MAX) {
            expect(await listed(other, !lock, filter)).toEqual(out);
          }
        },
      ),
      {
        numRuns: 300,
        // A listed session, so the `hits` check never depends on luck.
        examples: [
          [
            JSON.stringify({ title: "t", lastModifiedAt: "2026-11-01T00:00:00Z", workspacePaths: ["/w/a"], _meta: { kiro: { executionTarget: { kind: "local" } } } }),
            false,
            undefined,
            "completed",
            "cli",
          ],
        ],
      },
    );
    expect(hits).toBeGreaterThan(0);
  });
});
