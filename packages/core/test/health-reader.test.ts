import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { parseChunk } from "../src/health/parser";
import {
  createHealthReader,
  MAX_SESSION_JSON_BYTES,
  sessionJsonPathFor,
  type FileStat,
  type HealthFs,
} from "../src/health/reader";

/** In-memory fake file system. No real disk access. */
class FakeFs implements HealthFs {
  files = new Map<string, { bytes: Uint8Array; mtimeMs: number }>();
  reads: Array<{ path: string; offset: number; length: number }> = [];
  private enc = new TextEncoder();

  set(path: string, text: string | Uint8Array, mtimeMs: number): void {
    const bytes = typeof text === "string" ? this.enc.encode(text) : text;
    this.files.set(path, { bytes, mtimeMs });
  }
  stat(path: string): FileStat | null {
    const f = this.files.get(path);
    return f ? { mtimeMs: f.mtimeMs, size: f.bytes.length } : null;
  }
  read(path: string, offset: number, length: number): Uint8Array {
    this.reads.push({ path, offset, length });
    const f = this.files.get(path);
    if (!f) throw new Error("missing");
    return f.bytes.slice(offset, offset + length);
  }
}

const ctx = (pct: number) =>
  JSON.stringify({ payload: { key: "contextUsage", value: { usagePercentage: pct } } });
const user = (n: number, note = "") =>
  JSON.stringify({ payload: { type: "user", note, images: Array.from({ length: n }, (_, i) => `i${i}`) } });

/** Expected result: full parse of the complete lines (a trailing partial line is not counted). */
function fullParse(text: string) {
  const bytes = new TextEncoder().encode(text);
  const nl = bytes.lastIndexOf(0x0a);
  return parseChunk(new TextDecoder().decode(bytes.subarray(0, nl + 1)));
}

/** Synthetic `usage_summary` record. Each item is `{usage, unit}`; a bare value gets unit `credit` (spike 27.3 shape). */
type Turn = { usage: unknown; unit?: unknown };
const summary = (usages: Array<unknown | Turn>) =>
  JSON.stringify({
    payload: {
      type: "usage_summary",
      promptTurnSummaries: usages.map((u) =>
        typeof u === "object" && u !== null && "usage" in u ? u : { usage: u, unit: "credit" },
      ),
    },
  });
/** Unit field for HL-2: only `credit` counts, so other units and a missing unit must agree too. */
const unitArb = fc.constantFrom<unknown>("credit", "credit", "token", undefined, null);

const lineArb = fc.oneof(
  fc.integer({ min: 0, max: 100 }).map(ctx),
  // Floats make the sum order-sensitive, so a per-chunk subtotal would break HL-2.
  fc
    .array(
      fc
        .tuple(fc.oneof(fc.double({ min: 0, max: 10, noNaN: true }), fc.constant("x"), fc.constant(null)), unitArb)
        .map(([usage, unit]): Turn => (unit === undefined ? { usage } : { usage, unit })),
      { maxLength: 4 },
    )
    .map(summary),
  fc.tuple(fc.integer({ min: 0, max: 3 }), fc.string({ unit: "grapheme" })).map(([n, s]) => user(n, s)),
  fc.constant(""),
  fc.constant("{not json"),
);
const contentArb = fc
  .tuple(fc.array(lineArb, { maxLength: 15 }), fc.boolean())
  .map(([lines, trailingNl]) => lines.join("\n") + (trailingNl && lines.length ? "\n" : ""));

describe("health reader examples", () => {
  it("returns null for a missing file", () => {
    expect(createHealthReader(new FakeFs()).read("/a")).toBeNull();
  });

  it("reads only appended bytes and keeps a partial line in the remainder", () => {
    const fs = new FakeFs();
    const r = createHealthReader(fs);
    const first = ctx(10) + "\n" + user(1);
    fs.set("/a", first, 1);
    expect(r.read("/a")).toEqual({ usage: 10, media: 0, credits: null });
    fs.set("/a", first + "\n" + ctx(20) + "\n", 2);
    fs.reads = [];
    expect(r.read("/a")).toEqual({ usage: 20, media: 1, credits: null });
    expect(fs.reads[0]?.offset).toBe(first.length);
  });

  it("does nothing when mtime and size are unchanged", () => {
    const fs = new FakeFs();
    const r = createHealthReader(fs);
    fs.set("/a", ctx(5) + "\n", 1);
    r.read("/a");
    fs.reads = [];
    expect(r.read("/a")).toEqual({ usage: 5, media: 0, credits: null });
    expect(fs.reads).toHaveLength(0);
  });

  it("resets on truncation", () => {
    const fs = new FakeFs();
    const r = createHealthReader(fs);
    fs.set("/a", ctx(50) + "\n" + user(2) + "\n", 1);
    expect(r.read("/a")).toEqual({ usage: 50, media: 2, credits: null });
    fs.set("/a", ctx(7) + "\n", 2);
    expect(r.read("/a")).toEqual({ usage: 7, media: 0, credits: null });
  });

  it("reads large files in capped chunks", () => {
    const fs = new FakeFs();
    const r = createHealthReader(fs, 16);
    const text = Array.from({ length: 20 }, (_, i) => ctx(i)).join("\n") + "\n";
    fs.set("/a", text, 1);
    expect(r.read("/a")).toEqual({ usage: 19, media: 0, credits: null });
    expect(fs.reads.length).toBeGreaterThan(1);
    expect(fs.reads.every((x) => x.length <= 16)).toBe(true);
  });

  it("does not split a multi-byte character across reads", () => {
    const fs = new FakeFs();
    const r = createHealthReader(fs, 5);
    fs.set("/a", user(2, "👻👻👻") + "\n", 1);
    expect(r.read("/a")).toEqual({ usage: null, media: 2, credits: null });
  });

  it("keeps the previous result when a read throws, then recovers", () => {
    const fs = new FakeFs();
    const r = createHealthReader(fs);
    fs.set("/a", ctx(3) + "\n", 1);
    const good = fs.read.bind(fs);
    fs.read = () => {
      throw new Error("io");
    };
    expect(r.read("/a")).toEqual({ usage: null, media: 0, credits: null });
    fs.read = good;
    expect(r.read("/a")).toEqual({ usage: 3, media: 0, credits: null });
  });
});

describe("health reader credits and model", () => {
  it("accumulates credits across appended reads and resets on truncation", () => {
    const fs = new FakeFs();
    const r = createHealthReader(fs);
    const first = summary([0.5]) + "\n";
    fs.set("/a", first, 1);
    expect(r.read("/a")?.credits).toBe(0.5);
    fs.set("/a", first + ctx(9) + "\n" + summary([0.25, "bad"]) + "\n", 2);
    expect(r.read("/a")).toEqual({ usage: 9, media: 0, credits: 0.75 });
    fs.set("/a", ctx(1) + "\n", 3);
    expect(r.read("/a")?.credits).toBeNull();
  });

  it("keeps credits per file path", () => {
    const fs = new FakeFs();
    const r = createHealthReader(fs);
    fs.set("/s/1/messages.jsonl", summary([3]) + "\n", 1);
    fs.set("/s/2/messages.jsonl", ctx(4) + "\n", 1);
    expect(r.read("/s/1/messages.jsonl")?.credits).toBe(3);
    expect(r.read("/s/2/messages.jsonl")?.credits).toBeNull();
  });

  it("reads modelId once per mtime and re-reads when it changes", () => {
    const fs = new FakeFs();
    const r = createHealthReader(fs, 8);
    fs.set("/s/session.json", JSON.stringify({ id: "s", modelId: "model-a" }), 1);
    expect(r.model("/s/session.json")).toBe("model-a");
    fs.reads = [];
    expect(r.model("/s/session.json")).toBe("model-a");
    expect(fs.reads).toHaveLength(0);
    fs.set("/s/session.json", JSON.stringify({ id: "s", modelId: "model-b" }), 2);
    expect(r.model("/s/session.json")).toBe("model-b");
  });

  it("model() prefers contextSnapshotModelDisplay.display over modelId", () => {
    const fs = new FakeFs();
    const r = createHealthReader(fs);
    fs.set("/s/session.json", JSON.stringify({ modelId: "model-a", contextSnapshotModelDisplay: { display: "Model A" } }), 1);
    expect(r.model("/s/session.json")).toBe("Model A");
    fs.set("/s/session.json", JSON.stringify({ modelId: "model-a", contextSnapshotModelDisplay: null }), 2);
    expect(r.model("/s/session.json")).toBe("model-a");
  });
  it("gives unknown for a missing file or missing modelId", () => {
    const fs = new FakeFs();
    const r = createHealthReader(fs);
    expect(r.model("/s/session.json")).toBeNull();
    fs.set("/s/session.json", JSON.stringify({ id: "s" }), 1);
    expect(r.model("/s/session.json")).toBeNull();
  });

  it("gives unknown for an oversized session.json without reading it", () => {
    const fs = new FakeFs();
    const r = createHealthReader(fs);
    fs.set("/s/session.json", new Uint8Array(MAX_SESSION_JSON_BYTES + 1), 1);
    expect(r.model("/s/session.json")).toBeNull();
    expect(fs.reads).toHaveLength(0);
  });

  it("derives session.json from a messages.jsonl path", () => {
    expect(sessionJsonPathFor("/r/ws/sess_1/messages.jsonl")).toBe("/r/ws/sess_1/session.json");
    expect(sessionJsonPathFor("/r/ws/sess_1/other.jsonl")).toBeNull();
  });
});

describe("HL-2 incremental equals full parse", () => {
  /** **Validates: Requirements 11.4, 11.6, 26.3** */
  it("holds for any content, any split into appended chunks and any read cap", () => {
    fc.assert(
      fc.property(
        contentArb,
        fc.array(fc.nat(), { maxLength: 6 }),
        fc.integer({ min: 1, max: 64 }),
        (text, cuts, cap) => {
          const bytes = new TextEncoder().encode(text);
          const points = [...new Set(cuts.map((c) => c % (bytes.length + 1)))].sort((a, b) => a - b);
          const fs = new FakeFs();
          const r = createHealthReader(fs, cap);
          let last: ReturnType<typeof r.read> = null;
          let t = 1;
          for (const p of [...points, bytes.length]) {
            fs.set("/f", bytes.slice(0, p), t++);
            last = r.read("/f");
          }
          expect(last).toEqual(fullParse(text));
        },
      ),
    );
  });
});

describe("HL-3 isolation across files", () => {
  /** **Validates: Requirements 11.4, 30.6** */
  it("returns each file's own values in any read order", () => {
    fc.assert(
      fc.property(
        fc.array(contentArb, { minLength: 1, maxLength: 4 }),
        fc.array(fc.nat(), { minLength: 1, maxLength: 12 }),
        (contents, order) => {
          const fs = new FakeFs();
          const r = createHealthReader(fs, 32);
          contents.forEach((c, i) => fs.set(`/s/${i}/messages.jsonl`, c, 1 + i));
          for (const o of order) {
            const i = o % contents.length;
            expect(r.read(`/s/${i}/messages.jsonl`)).toEqual(fullParse(contents[i] ?? ""));
          }
        },
      ),
    );
  });
});
