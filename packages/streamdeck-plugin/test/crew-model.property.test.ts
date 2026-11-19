/**
 * Properties 1 to 5 of the crew-sessions-drawer design over the pure Crew
 * logic, the GatewayClient (mocked fetch and ExecPort) and CrewCommands.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createSilentLogger } from "@phantomdeck/core";
import type { ExecPort } from "@phantomdeck/cli-drawer";
import { STOP_COOLDOWN_MS } from "@phantomdeck/cli-drawer";
import {
  CREW_CARD_COUNT,
  CREW_RECENT_LIMIT,
  createStopGate,
  crewAlert,
  crewState,
  isSlotKey,
  orderCards,
  versionPasses,
  visibleRows,
  type CrewCardState,
  type SlotRow,
} from "../src/crew/model";
import { createCrewCommands } from "../src/crew/commands";
import { createGatewayClient, type FetchFn } from "../src/crew/gateway-client";

const RUNS = { numRuns: 200 };
const DAY = 24 * 60 * 60 * 1000;
const NOW = 20 * DAY;

const rowArb = (keyArb: fc.Arbitrary<string> = fc.string({ minLength: 1, maxLength: 8 })): fc.Arbitrary<SlotRow> =>
  fc.record(
    {
      key: keyArb,
      title: fc.string({ maxLength: 10 }),
      mode: fc.constantFrom("member", "session", "crew", "chat"),
      running: fc.boolean(),
      needs_input: fc.boolean(),
      pending_approval: fc.boolean(),
      activityMs: fc.integer({ min: 0, max: 20 * DAY }),
      pinned: fc.boolean(),
      subagents: fc.boolean(),
    },
    { requiredKeys: ["key", "running", "needs_input", "pending_approval"] },
  );

/** Rows with distinct keys, so the order is total. */
const uniqueRowsArb = fc.uniqueArray(rowArb(), { selector: (r) => r.key, maxLength: 30 });

describe("Feature: crew-sessions-drawer, Property 1: Row filter", () => {
  /** **Validates: Requirements 3.1, 1.3** */
  it("keeps exactly the non-member rows in input order", () => {
    fc.assert(
      fc.property(fc.array(rowArb()), (rows) => {
        expect(visibleRows(rows)).toEqual(rows.filter((r) => r.mode !== "member"));
      }),
      RUNS,
    );
  });
});

describe("Feature: crew-sessions-drawer, Property 2: State mapping", () => {
  /** **Validates: Requirements 3.2, 1.3** */
  it("follows the first matching rule and alerts only on a visible approval", () => {
    fc.assert(
      fc.property(fc.array(rowArb()), (rows) => {
        for (const r of rows) {
          const expected: CrewCardState = r.pending_approval
            ? "waiting"
            : r.running
              ? "working"
              : r.needs_input
                ? "waiting"
                : "idle";
          expect(crewState(r)).toBe(expected);
        }
        const visibleApproval = rows.some((r) => r.mode !== "member" && r.pending_approval && crewState(r) === "waiting");
        expect(crewAlert(rows)).toBe(visibleApproval);
      }),
      RUNS,
    );
  });
});

const grp = (r: SlotRow): number => (r.pending_approval ? 0 : r.running ? 1 : 2);
/** Newest first; a missing time is oldest; ties by key. */
const newer = (a: SlotRow, b: SlotRow): number =>
  (b.activityMs ?? -1) - (a.activityMs ?? -1) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
describe("Feature: crew-sessions-drawer, Property 3: Ordering and cap", () => {
  /** **Validates: Requirements 3.3** */
  it("puts approval rows, then running rows, then only the 6 newest other rows; at most 13; input order does not matter", () => {
    fc.assert(
      fc.property(
        uniqueRowsArb.chain((rows) => fc.tuple(fc.constant(rows), fc.shuffledSubarray(rows, { minLength: rows.length }))),
        ([rows, shuffled]) => {
          const out = orderCards(rows);
          expect(out.length).toBeLessThanOrEqual(CREW_CARD_COUNT);
          expect(new Set(out).size).toBe(out.length);
          for (const r of out) expect(rows).toContain(r);
          for (let i = 1; i < out.length; i += 1) expect(grp(out[i]!)).toBeGreaterThanOrEqual(grp(out[i - 1]!));
          const rest = out.filter((r) => grp(r) === 2);
          expect(rest.length).toBeLessThanOrEqual(CREW_RECENT_LIMIT);
          const allRest = rows.filter((r) => grp(r) === 2).sort(newer);
          const expectedRest = allRest.slice(0, Math.min(CREW_RECENT_LIMIT, CREW_CARD_COUNT - rows.filter((r) => grp(r) < 2).length));
          expect(new Set(rest)).toEqual(new Set(expectedRest.length > 0 ? expectedRest : []));
          const busy = rows.filter((r) => grp(r) < 2).length;
          expect(out.filter((r) => grp(r) < 2).length).toBe(Math.min(busy, CREW_CARD_COUNT));
          expect(new Set(orderCards(shuffled))).toEqual(new Set(out));
        },
      ),
      RUNS,
    );
  });
});
describe("Feature: crew-sessions-drawer, Property 4: Stop cooldown", () => {
  /** **Validates: Requirements 3.5** */
  it("sends only for working or waiting cards, at least 3000 ms apart per slot", () => {
    const holdArb = fc.record({
      slot: fc.constantFrom("a", "b", "c"),
      state: fc.constantFrom<CrewCardState | null>("working", "waiting", "idle", null),
      dt: fc.integer({ min: 0, max: 4000 }),
    });
    fc.assert(
      fc.property(fc.array(holdArb, { maxLength: 40 }), (holds) => {
        const gate = createStopGate();
        const sent = new Map<string, number[]>();
        let now = 1_000_000;
        for (const h of holds) {
          now += h.dt;
          if (gate.decide(h.slot, h.state, now) === "send") {
            expect(h.state === "working" || h.state === "waiting").toBe(true);
            const list = sent.get(h.slot) ?? [];
            if (list.length > 0) expect(now - list[list.length - 1]!).toBeGreaterThanOrEqual(STOP_COOLDOWN_MS);
            list.push(now);
            sent.set(h.slot, list);
          }
        }
      }),
      RUNS,
    );
  });
});

const parseVersion = (v: string): [number, number, number] | null => {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

describe("Feature: crew-sessions-drawer, Property 5: Version gate and slot key validation", () => {
  /** **Validates: Requirements 1.4, 3.4** */
  it("passes a version exactly when it parses as x.y.z >= 0.12.0", () => {
    const versionArb = fc.oneof(
      fc.tuple(fc.nat(20), fc.nat(20), fc.nat(20)).map(([a, b, c]) => `${a}.${b}.${c}`),
      fc.string({ maxLength: 10 }),
      fc.constantFrom("0.12.0", "0.11.99", "0.12", "0.12.2-beta", "v0.12.2", " 0.12.2", "1.0.0"),
    );
    fc.assert(
      fc.property(versionArb, (v) => {
        const p = parseVersion(v);
        const expected = p !== null && (p[0] > 0 || (p[0] === 0 && p[1] >= 12));
        expect(versionPasses(v)).toBe(expected);
      }),
      RUNS,
    );
  });

  it("lets a key reach exec or fetch only when it matches the slot key rule", async () => {
    const keyArb = fc.oneof(
      fc.string({ maxLength: 20 }),
      fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,30}$/),
      fc.constantFrom("../x", "a/b", "a b", "-a", "a?x=1", "a".repeat(201), "member-mate.memory-member-mate-1f"),
    );
    await fc.assert(
      fc.asyncProperty(keyArb, async (key) => {
        const execCalls: string[][] = [];
        const exec: ExecPort = async (_file, args) => {
          execCalls.push([...args]);
          return args[0] === "token" ? { stdout: "http://localhost:5476/?token=T\n", stderr: "" } : { stdout: "", stderr: "" };
        };
        const urls: string[] = [];
        const fetchFn: FetchFn = async (url) => {
          urls.push(url);
          return url.includes("?token=")
            ? new Response(null, { status: 200, headers: [["set-cookie", "c=v; Path=/"]] })
            : new Response('{"ok":true}', { status: 200 });
        };
        const logger = createSilentLogger();
        const commands = createCrewCommands({ kirocrewPath: "/usr/local/bin/kirocrew", exec, logger });
        const client = createGatewayClient({ kirocrewPath: "/usr/local/bin/kirocrew", exec, logger, fetch: fetchFn });
        await commands.open(key);
        await client.stop(key);
        const valid = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(key);
        expect(isSlotKey(key)).toBe(valid);
        expect(execCalls.some((a) => a[0] === "open")).toBe(valid);
        expect(urls.some((u) => u.includes("/api/chat/slots/"))).toBe(valid);
        if (valid) {
          expect(execCalls).toContainEqual(["open", key]);
          expect(urls).toContain(`http://localhost:5476/api/chat/slots/${encodeURIComponent(key)}/stop`);
        }
      }),
      { numRuns: 150 },
    );
  });
});
