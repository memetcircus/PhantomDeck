import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createLogTracker } from "../src/io/log-tracker";
import { fakeLogFs } from "./helpers/log-fs";
// --- Reference model ---------------------------------------------------------
// Written from R6.1 to R6.5 and the design's whole-file reference. Shares no
// code with `log-records.ts` or `log-tracker.ts`.
interface RefState {
  open: string[];
  lastTurn: string | null;
}
function refRecord(text: string): { type: string; body: Record<string, unknown> } | null {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) return null;
  const top = doc as Record<string, unknown>;
  const p = top.payload;
  const body =
    p !== null && typeof p === "object" && !Array.isArray(p) && typeof (p as Record<string, unknown>).type === "string"
      ? (p as Record<string, unknown>)
      : top;
  return typeof body.type === "string" ? { type: body.type, body } : null;
}
/** The state of the complete lines (terminated by `\n`) of a whole file. */
function reference(bytes: Uint8Array | undefined): RefState {
  if (bytes === undefined) return { open: [], lastTurn: null };
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0x0a) {
      lines.push(new TextDecoder().decode(bytes.subarray(start, i)));
      start = i + 1;
    }
  }
  const recs = lines.map(refRecord);
  const open = new Set<string>();
  let lastTurn: string | null = null;
  recs.forEach((r, i) => {
    if (r === null) return;
    if (r.type === "turn_start" || r.type === "turn_end") lastTurn = r.type;
    if (r.type !== "pending_interaction" || r.body.interactionType !== "tool_approval") return;
    const id = r.body.toolCallId;
    if (typeof id !== "string") return;
    const resolvedLater = recs
      .slice(i + 1)
      .some((x) => x !== null && x.type === "interaction_resolved" && x.body.toolCallId === id);
    if (!resolvedLater) open.add(id);
  });
  return { open: [...open].sort(), lastTurn };
}
// --- Generators --------------------------------------------------------------
const toolId = fc.constantFrom("t1", "t2", "t3", "tü", "🎃x");
const text = fc.string({ unit: "grapheme", maxLength: 12 });
const wrap = (payload: Record<string, unknown>, topLevel: boolean): string =>
  JSON.stringify(topLevel ? payload : { id: "r", timestamp: "2026-11-15T17:16:41Z", payload });
const recordLine: fc.Arbitrary<string> = fc.oneof(
  fc.tuple(toolId, fc.boolean()).map(([id, top]) =>
    wrap({ type: "pending_interaction", interactionType: "tool_approval", toolCallId: id, question: "Run?" }, top),
  ),
  fc.tuple(toolId, fc.boolean()).map(([id, top]) =>
    wrap({ type: "pending_interaction", interactionType: "user_input", toolCallId: id }, top),
  ),
  fc.tuple(toolId, fc.boolean()).map(([id, top]) => wrap({ type: "interaction_resolved", toolCallId: id }, top)),
  fc.boolean().map((top) => wrap({ type: "turn_start", turnId: "t" }, top)),
  fc
    .tuple(fc.constantFrom("end_turn", "cancelled"), fc.boolean())
    .map(([stopReason, top]) => wrap({ type: "turn_end", stopReason }, top)),
  fc
    .tuple(fc.constantFrom("tombstone", "assistant", "user", "session_metadata"), text)
    .map(([type, content]) => wrap({ type, content }, false)),
  fc.constant(""),
  text.filter((s) => !s.includes("\n")),
);
const enc = new TextEncoder();
const linesToBytes = (lines: string[], trailing: boolean): Uint8Array =>
  enc.encode(lines.join("\n") + (trailing && lines.length > 0 ? "\n" : ""));
const FILES = 3;
const stream = fc.tuple(fc.array(recordLine, { maxLength: 25 }), fc.boolean()).map(([l, t]) => linesToBytes(l, t));
const step = fc.oneof(
  { weight: 5, arbitrary: fc.record({ kind: fc.constant("append" as const), file: fc.nat(FILES - 1), take: fc.integer({ min: 1, max: 60 }) }) },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("rewrite" as const),
      file: fc.nat(FILES - 1),
      lines: fc.array(recordLine, { maxLength: 5 }),
    }),
  },
);
const pathOf = (i: number): string => `/Users/someone/.kiro/sessions/ws/sess_${i}/messages.jsonl`;
describe("LogTracker property", () => {
  // Feature: phantomdeck-cli, Property 5: Incremental log tracking equals the whole-file reference
  it("Property 5: Incremental log tracking equals the whole-file reference", async () => {
    // **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 7.8, 7.10, 7.16, 29.3**
    await fc.assert(
      fc.asyncProperty(
        fc.array(stream, { minLength: FILES, maxLength: FILES }),
        fc.array(step, { maxLength: 40 }),
        fc.constantFrom(1, 3, 7, 64, 256 * 1024),
        async (streams, steps, chunkBytes) => {
          const f = fakeLogFs();
          const tracker = createLogTracker({ fs: f.fs, chunkBytes, yieldNow: async () => {} });
          const cursor = new Array<number>(FILES).fill(0);
          const check = async (): Promise<void> => {
            for (let i = 0; i < FILES; i++) {
              const s = await tracker.read(pathOf(i));
              expect({ open: [...s.openApprovals].sort(), lastTurn: s.lastTurn }).toEqual(reference(f.bytes(pathOf(i))));
            }
          };
          await check();
          for (const st of steps) {
            const path = pathOf(st.file);
            if (st.kind === "append") {
              const src = streams[st.file] as Uint8Array;
              const from = cursor[st.file] as number;
              const chunk = src.subarray(from, from + st.take);
              cursor[st.file] = from + chunk.length;
              if (chunk.length === 0 && f.bytes(path) !== undefined) continue;
              f.append(path, chunk);
            } else {
              // Truncate and rewrite: never longer than the current file, so
              // the shrink or the same-size mtime change is visible (R6.7).
              const now = f.bytes(path)?.length ?? 0;
              const next = linesToBytes(st.lines, true);
              f.write(path, next.subarray(0, Math.min(next.length, now)));
            }
            await check();
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
