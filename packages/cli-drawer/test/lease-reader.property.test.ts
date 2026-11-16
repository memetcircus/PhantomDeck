import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CliFs, CliStat } from "../src/io/cli-fs";
import { createLeaseReader, leaseDir } from "../src/io/lease-reader";

const HOME = "/Users/someone";
const DIR = leaseDir(HOME);

// Reference constants, written out here so the model does not share code with the reader.
const REF_NAME = /^[A-Za-z0-9_-]{1,128}\.lease$/;
const REF_MAX_BYTES = 4096;

/**
 * How an entry looks on disk.
 * - `file`: regular file.
 * - `symlink`, `dir`: the dirent and `lstat` both say "not a regular file".
 * - `raced`: the dirent says file, `lstat` says symlink (swapped between calls).
 * - `unreadable`: a regular file whose read rejects.
 */
type Kind = "file" | "symlink" | "dir" | "raced" | "unreadable";

interface Entry {
  readonly name: string;
  readonly kind: Kind;
  readonly text: string;
  readonly mtimeMs: number;
}

const bytes = (s: string): number => Buffer.byteLength(s, "utf8");

// --- Generators -------------------------------------------------------------

// A small pid pool, so live and dead leases share pids.
const goodPid = fc.integer({ min: 1, max: 12 });
const pidValue = fc.oneof(
  { weight: 6, arbitrary: goodPid },
  {
    weight: 2,
    arbitrary: fc.constantFrom<unknown>(0, -1, 4.5, "7", null, true, [3], { pid: 3 }, 2 ** 60, Number.MAX_SAFE_INTEGER),
  },
);
const clientName = fc.constantFrom<unknown>("kiro-cli", "kiro-cli", "kiro-cli", "kiro-ide", "Kiro-CLI", "kiro-cli ", "", 1, null);
// `~` is not in the session id alphabet, so a secret can never be mistaken for a Session_Id.
const secret = (tag: string) => fc.hexaString({ minLength: 1, maxLength: 12 }).map((h) => `${tag}~SECRET~${h}`);

const record = fc.record(
  {
    clientName,
    pid: pidValue,
    parentPid: pidValue,
    token: secret("tok"),
    instanceId: secret("inst"),
    hostId: secret("host"),
    acquiredAt: fc.constant("2026-11-15T10:00:00Z"),
  },
  { requiredKeys: ["token", "instanceId", "hostId"] },
);

/** Pads a JSON object so its UTF-8 size lands near or far past the cap. */
const leaseText = fc
  .tuple(
    record,
    fc.constantFrom<"none" | "boundary" | "huge">("none", "none", "boundary", "huge"),
    fc.integer({ min: -3, max: 3 }),
    fc.constantFrom("x", "é"),
  )
  .map(([rec, mode, delta, ch]) => {
    if (mode === "none") return JSON.stringify(rec);
    const base = bytes(JSON.stringify({ ...rec, pad: "" }));
    const target = mode === "boundary" ? REF_MAX_BYTES + delta : REF_MAX_BYTES * 2;
    const unit = mode === "boundary" ? "x" : ch;
    const n = Math.max(0, Math.ceil((target - base) / bytes(unit)));
    return JSON.stringify({ ...rec, pad: unit.repeat(n) });
  });

const garbageText = fc.oneof(
  fc.string({ maxLength: 40 }),
  fc.constantFrom("", "null", "[1]", "42", '"kiro-cli"', '{"clientName":"kiro-cli","pid":3', "{not json"),
  // A valid CLI lease wrapped in an array is not an object.
  goodPid.map((pid) => JSON.stringify([{ clientName: "kiro-cli", pid }])),
);

const text = fc.oneof({ weight: 5, arbitrary: leaseText }, { weight: 1, arbitrary: garbageText });

const validName = fc.oneof(
  fc.uuid().map((u) => `sess_${u}.lease`),
  fc.stringMatching(/^[A-Za-z0-9_-]{1,128}$/).map((s) => `${s}.lease`),
);
const badName = fc.oneof(
  fc.constantFrom(
    "sess_a",
    "sess_a.json",
    "sess_a.lease.bak",
    "../sess_a.lease",
    "sess/a.lease",
    ".lease",
    "..",
    "a b.lease",
    "é.lease",
    "sess_a.LEASE",
    `${"a".repeat(129)}.lease`,
  ),
  fc.string({ maxLength: 20 }).map((s) => `${s}.lease`),
);
const name = fc.oneof({ weight: 4, arbitrary: validName }, { weight: 1, arbitrary: badName });

const kind = fc.constantFrom<Kind>("file", "file", "file", "file", "file", "symlink", "dir", "raced", "unreadable");

const entry: fc.Arbitrary<Entry> = fc.record({
  name,
  kind,
  text,
  mtimeMs: fc.integer({ min: 1, max: 1_000 }),
});

const directory = fc.uniqueArray(entry, { maxLength: 12, selector: (e) => e.name });
const aliveSet = fc.uniqueArray(goodPid, { maxLength: 12 }).map((pids) => new Set(pids));

// --- Fake CliFs -------------------------------------------------------------

function fakeFs(entries: readonly Entry[]): CliFs {
  const byName = new Map(entries.map((e) => [e.name, e]));
  const lookup = (path: string): Entry => {
    const e = path.startsWith(`${DIR}/`) ? byName.get(path.slice(DIR.length + 1)) : undefined;
    if (e === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return e;
  };
  return {
    async readDir(path) {
      if (path !== DIR) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return entries.map((e) => ({ name: e.name, isFile: e.kind === "file" || e.kind === "raced" || e.kind === "unreadable" }));
    },
    async lstat(path): Promise<CliStat> {
      const e = lookup(path);
      return { isFile: e.kind === "file" || e.kind === "unreadable", size: bytes(e.text), mtimeMs: e.mtimeMs };
    },
    async readCapped(path, maxBytes) {
      const e = lookup(path);
      if (e.kind !== "file") throw new Error("EACCES or ELOOP");
      return bytes(e.text) > maxBytes ? null : e.text;
    },
  };
}

// --- Independent reference model -------------------------------------------

interface Expected {
  sessionId: string;
  pid: number;
  parentPid: number | null;
}

const refPid = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

function reference(entries: readonly Entry[], alive: ReadonlySet<number>): Expected[] {
  const out: Expected[] = [];
  for (const e of entries) {
    if (!REF_NAME.test(e.name)) continue;
    if (e.kind !== "file") continue;
    if (bytes(e.text) > REF_MAX_BYTES) continue;
    let v: unknown;
    try {
      v = JSON.parse(e.text);
    } catch {
      continue;
    }
    if (typeof v !== "object" || v === null || Array.isArray(v)) continue;
    const r = v as { clientName?: unknown; pid?: unknown; parentPid?: unknown };
    if (r.clientName !== "kiro-cli" || !refPid(r.pid) || !alive.has(r.pid)) continue;
    out.push({
      sessionId: e.name.slice(0, -".lease".length),
      pid: r.pid,
      parentPid: refPid(r.parentPid) ? r.parentPid : null,
    });
  }
  return out.sort((a, b) => (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0));
}

function secretsOf(entries: readonly Entry[]): string[] {
  const found: string[] = [];
  for (const e of entries) for (const m of e.text.matchAll(/(?:tok|inst|host)~SECRET~[0-9a-f]+/g)) found.push(m[0]);
  return found;
}

describe("LeaseReader (property)", () => {
  // Feature: phantomdeck-cli, Property 1: Lease reading keeps exactly the live CLI leases
  // **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 7.6**
  it("returns exactly the live CLI leases, with only sessionId, pid and parentPid", async () => {
    await fc.assert(
      fc.asyncProperty(directory, aliveSet, aliveSet, async (entries, alive1, alive2) => {
        const fs = fakeFs(entries);
        let alive = alive1;
        const reader = createLeaseReader({ fs, isAlive: (pid) => alive.has(pid), home: HOME });

        // Two scans on one reader: the second goes through the read cache with a new oracle (R7.6).
        for (const oracle of [alive1, alive2]) {
          alive = oracle;
          const got = await reader.scan();
          expect(got).toEqual(reference(entries, oracle));
          for (const lease of got) expect(Object.keys(lease).sort()).toEqual(["parentPid", "pid", "sessionId"]);
          const serialized = JSON.stringify(got);
          for (const s of secretsOf(entries)) expect(serialized).not.toContain(s);
        }
      }),
      { numRuns: 200 },
    );
  });
});
