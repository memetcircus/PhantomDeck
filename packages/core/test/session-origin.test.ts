import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createOriginGate } from "../src/hooks/origin-gate";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS } from "../src/layout/types";
import type { Logger } from "../src/logger";
import { createSessionLocator } from "../src/health/locator";
import { DeckStore } from "../src/store";
import { LEASE_MAX_BYTES, UNKNOWN_ORIGIN_TTL_MS, createSessionOriginClassifier } from "../src/work/session-origin";
import type { LeaseFs } from "../src/work/session-origin";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const lease = (clientName: string) => JSON.stringify({ v: 1, pid: 1, clientName, token: "SECRET-TOKEN" });

class FakeLeases implements LeaseFs {
  files = new Map<string, string>();
  reads: string[] = [];
  async read(name: string, maxBytes: number): Promise<string | null> {
    this.reads.push(name);
    const text = this.files.get(name);
    return text === undefined || text.length > maxBytes ? null : text;
  }
}

function recordingLogger() {
  const lines: string[] = [];
  const push = (...a: unknown[]) => void lines.push(a.map(String).join(" "));
  const logger: Logger = { debug: push, info: push, warn: push, error: push };
  return { logger, lines };
}

function setup() {
  const leases = new FakeLeases();
  const clock = { t: 0 };
  const classifier = createSessionOriginClassifier({ fs: leases, now: () => clock.t });
  const { logger, lines } = recordingLogger();
  const store = new DeckStore({
    registry: new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS }),
    phase: 2,
    now: () => clock.t,
    onEffect: () => {},
    onChange: () => {},
  });
  const gate = createOriginGate({
    classifier,
    logger,
    onSubmit: (id, cwd) => store.hookEvent(cwd === undefined ? { type: "SUBMIT", id } : { type: "SUBMIT", id, cwd }),
    onStop: (id) => store.hookEvent({ type: "STOP_HOOK", id }),
  });
  const settle = () => new Promise<void>((r) => setTimeout(r, 20));
  return { leases, clock, classifier, store, gate, lines, settle };
}

describe("session origin classifier", () => {
  it("reads clientName for cli, ide and unknown (no lease)", async () => {
    const { leases, classifier } = setup();
    leases.files.set("sess_a.lease", lease("kiro-cli"));
    leases.files.set("sess_b.lease", lease("kiro-ide"));
    expect(await classifier.classify("sess_a")).toBe("cli");
    expect(await classifier.classify("sess_b")).toBe("ide");
    expect(await classifier.classify("sess_c")).toBe("unknown");
  });

  it("finds a lease named with the sess_ prefix for an id without it, and the reverse", async () => {
    const { leases, classifier } = setup();
    leases.files.set("sess_x.lease", lease("kiro-cli"));
    leases.files.set("y.lease", lease("kiro-ide"));
    expect(await classifier.classify("x")).toBe("cli");
    expect(await classifier.classify("y")).toBe("ide");
  });

  it("treats malformed, oversized and foreign leases as unknown", async () => {
    const { leases, classifier } = setup();
    leases.files.set("sess_m.lease", "{not json");
    leases.files.set("sess_o.lease", JSON.stringify({ clientName: "kiro-cli", pad: "x".repeat(LEASE_MAX_BYTES) }));
    leases.files.set("sess_f.lease", lease("other"));
    leases.files.set("sess_n.lease", "[]");
    for (const id of ["sess_m", "sess_o", "sess_f", "sess_n"]) expect(await classifier.classify(id)).toBe("unknown");
  });

  it("rejects invalid ids without reading", async () => {
    const { leases, classifier } = setup();
    expect(await classifier.classify("../etc")).toBe("unknown");
    expect(leases.reads).toEqual([]);
  });

  it("caches ide and cli, and unknown only for a few seconds", async () => {
    const { leases, clock, classifier } = setup();
    leases.files.set("sess_a.lease", lease("kiro-cli"));
    await classifier.classify("sess_a");
    leases.reads.length = 0;
    leases.files.delete("sess_a.lease"); // CLI exited and removed its lease
    expect(await classifier.classify("sess_a")).toBe("cli");
    expect(classifier.peek("sess_a")).toBe("cli");
    expect(leases.reads).toEqual([]);

    expect(await classifier.classify("sess_u")).toBe("unknown");
    leases.reads.length = 0;
    await classifier.classify("sess_u");
    expect(leases.reads).toEqual([]);
    clock.t += UNKNOWN_ORIGIN_TTL_MS;
    leases.files.set("sess_u.lease", lease("kiro-ide"));
    expect(await classifier.classify("sess_u")).toBe("ide");
  });
});

describe("origin gate with the real store", () => {
  it("a CLI SUBMIT does not open the working screen or set the stats hook session", async () => {
    const { leases, store, gate, lines, settle } = setup();
    leases.files.set("sess_cli.lease", lease("kiro-cli"));
    gate.onSubmit("sess_cli", "/some/cwd");
    await settle();
    expect(store.getSnapshot().workActive).toBe(false);
    expect(store.getSnapshot().healthSession).toBeFalsy();
    expect(store.lastHookSession()).toBeNull();
    expect(store.lastHookCwd()).toBeNull();
    expect(lines.some((l) => l.includes("ignored hook from CLI session"))).toBe(true);
  });

  it("an IDE SUBMIT and an unknown SUBMIT still start work", async () => {
    for (const name of ["kiro-ide", null]) {
      const { leases, store, gate, settle } = setup();
      if (name) leases.files.set("sess_i.lease", lease(name));
      gate.onSubmit("sess_i");
      await settle();
      expect(store.getSnapshot().workActive).toBe(true);
      expect(store.lastHookSession()).toBe("sess_i");
    }
  });

  it("a CLI STOP does not end the IDE working screen", async () => {
    const { leases, store, gate, settle } = setup();
    leases.files.set("sess_ide.lease", lease("kiro-ide"));
    leases.files.set("sess_cli.lease", lease("kiro-cli"));
    gate.onSubmit("sess_ide");
    await settle();
    gate.onStop("sess_cli");
    await settle();
    expect(store.getSnapshot().workActive).toBe(true);
    gate.onStop("sess_ide");
    await settle();
    expect(store.getSnapshot().workActive).toBe(false);
  });

  it("keeps SUBMIT then STOP order for one session even when the lease read is slow", async () => {
    const calls: string[] = [];
    let release: () => void = () => {};
    const slow = new Promise<void>((r) => (release = r));
    const gate = createOriginGate({
      classifier: { classify: async () => (await slow, "ide" as const) },
      logger: recordingLogger().logger,
      onSubmit: () => void calls.push("submit"),
      onStop: () => void calls.push("stop"),
    });
    gate.onSubmit("sess_a");
    gate.onStop("sess_a");
    expect(calls).toEqual([]); // handlers returned at once; nothing blocked the caller
    release();
    await new Promise<void>((r) => setTimeout(r, 20));
    expect(calls).toEqual(["submit", "stop"]);
  });

  it("falls open to unknown when the lease read hangs", async () => {
    const calls: string[] = [];
    const gate = createOriginGate({
      classifier: { classify: () => new Promise(() => {}) },
      logger: recordingLogger().logger,
      timeoutMs: 10,
      onSubmit: () => void calls.push("submit"),
      onStop: () => {},
    });
    gate.onSubmit("sess_a");
    await new Promise<void>((r) => setTimeout(r, 50));
    expect(calls).toEqual(["submit"]);
  });

  it("never logs the lease token or the session id", async () => {
    const { leases, gate, lines, settle } = setup();
    leases.files.set("sess_cli-secret-id.lease", lease("kiro-cli"));
    gate.onSubmit("sess_cli-secret-id");
    await settle();
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(l).not.toContain("SECRET-TOKEN");
      expect(l).not.toContain("cli-secret-id");
    }
  });
});

describe("injected session exclusion", () => {
  const excludedIds = new Set(["sess_excl"]);
  const make = () => {
    const leases = new FakeLeases();
    const classifier = createSessionOriginClassifier({
      fs: leases,
      now: () => 0,
      isExcluded: async (id) => excludedIds.has(id),
    });
    return { leases, classifier };
  };
  it("classifies an excluded session as excluded, also when its lease says IDE, and peek remembers it", async () => {
    const { leases, classifier } = make();
    leases.files.set("sess_excl.lease", lease("kiro-ide"));
    expect(await classifier.classify("sess_excl")).toBe("excluded");
    expect(classifier.peek("sess_excl")).toBe("excluded");
    expect(await classifier.classify("sess_ide")).toBe("unknown");
    leases.files.set("sess_ok.lease", lease("kiro-ide"));
    expect(await classifier.classify("sess_ok")).toBe("ide");
  });
  it("the hook gate ignores submit and stop of an excluded session and passes an IDE session", async () => {
    const { classifier } = make();
    const calls: string[] = [];
    const gate = createOriginGate({
      classifier,
      logger: recordingLogger().logger,
      onSubmit: (id) => void calls.push(`submit:${id}`),
      onStop: (id) => void calls.push(`stop:${id}`),
    });
    gate.onSubmit("sess_excl");
    gate.onStop("sess_excl");
    gate.onSubmit("sess_sub");
    await new Promise<void>((r) => setTimeout(r, 20));
    expect(calls).toEqual(["submit:sess_sub"]);
  });
});
describe("locator skips excluded sessions for Stats", () => {
  it("returns the newest session that is not excluded", () => {
    const mt: Record<string, number> = { "/r/ws": 0, "/r/ws/sess_old": 1, "/r/ws/sess_old/messages.jsonl": 10, "/r/ws/sess_cli": 1, "/r/ws/sess_cli/messages.jsonl": 99 };
    const locator = createSessionLocator({
      fs: {
        listDir: (p) => (p === "/r" ? ["ws"] : p === "/r/ws" ? ["sess_old", "sess_cli"] : null),
        stat: (p) => (p in mt ? { mtimeMs: mt[p]!, size: 1 } : null),
      },
      root: "/r",
      now: () => 0,
    });
    expect(locator.newestSession()?.dirName).toBe("sess_cli");
    expect(locator.newestSession((d) => d === "sess_cli")?.dirName).toBe("sess_old");
  });
});

describe("Stats skips CLI sessions", () => {
  it("shows the newest IDE session, not a newer CLI one", async () => {
    const { createStatsController } = await import("../src/stats/stats");
    const { leases, classifier, store, settle } = setup();
    leases.files.set("sess_cli.lease", lease("kiro-cli"));
    await classifier.classify("sess_cli");
    const activity: Record<string, number> = { sess_ide: 10, sess_cli: 99 };
    const locator = {
      newestSession: (exclude?: (d: string) => boolean) => {
        const d = Object.keys(activity).filter((k) => !exclude?.(k)).sort((a, b) => activity[b]! - activity[a]!)[0];
        return d === undefined ? null : { dirName: d, path: `/r/${d}/messages.jsonl`, activityMs: activity[d]! };
      },
      locate: () => ({ kind: "unknown" as const }),
    };
    const reader = {
      read: (p: string) => (p.includes("sess_ide") ? { usage: 42, media: 0, credits: 1 } : { usage: 7, media: 0, credits: 1 }),
      model: () => null,
    };
    const stats = createStatsController({
      source: store,
      locator,
      reader: reader as never,
      timer: { setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {} } as never,
      origins: classifier,
      onValues: () => {},
    });
    stats.refresh();
    await settle();
    expect(stats.values().context).toBe(42);
  });
});
