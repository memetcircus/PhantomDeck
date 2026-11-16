import { createSilentLogger } from "@phantomdeck/core";
import { describe, expect, it, vi } from "vitest";
import { createCliLog } from "../src/drawer/logging";
import {
  type LeaseFacts,
  createIgnoredTangentReporter,
  isTangentDir,
  linkGroups,
  toLeaseFacts,
} from "../src/model/groups";

const live = (sessionId: string, pid: number): LeaseFacts => ({ sessionId, pid, parentSessionId: null, hasMarker: true });
const tangent = (sessionId: string, pid: number, parentSessionId: string): LeaseFacts => ({
  sessionId,
  pid,
  parentSessionId,
  hasMarker: false,
});
const asObject = (groups: ReadonlyMap<string, readonly string[]>) => Object.fromEntries(groups);

describe("isTangentDir", () => {
  it.each([
    [{ parentSessionId: "sess_p", hasMarker: false }, true],
    [{ parentSessionId: "sess_p", hasMarker: true }, false],
    [{ parentSessionId: null, hasMarker: false }, false],
    [{ parentSessionId: null, hasMarker: true }, false],
  ])("%j gives %s", (facts, expected) => {
    expect(isTangentDir(facts)).toBe(expected);
  });
});

describe("toLeaseFacts", () => {
  it("makes a lease with null facts (unusable session.json) a Live_CLI_Session", () => {
    const facts = toLeaseFacts({ sessionId: "sess_a", pid: 10 }, null);
    expect(facts).toEqual({ sessionId: "sess_a", pid: 10, parentSessionId: null, hasMarker: false });
    expect(isTangentDir(facts)).toBe(false);
    expect(asObject(linkGroups([facts]).groups)).toEqual({ sess_a: [] });
  });
});

describe("linkGroups (R7.9, R7.11, R7.17, R7.19, R7.20)", () => {
  it("links a check C2 child (same pid, parentSessionId, no marker) to its parent", () => {
    const result = linkGroups([live("sess_parent", 4242), tangent("sess_child", 4242, "sess_parent")]);
    expect(asObject(result.groups)).toEqual({ sess_parent: ["sess_child"] });
    expect(result.ignored).toEqual([]);
  });

  it("sorts several children and keeps other live sessions in their own groups", () => {
    const result = linkGroups([
      tangent("sess_c2", 7, "sess_p"),
      live("sess_q", 8),
      tangent("sess_c1", 7, "sess_p"),
      live("sess_p", 7),
    ]);
    expect(asObject(result.groups)).toEqual({ sess_p: ["sess_c1", "sess_c2"], sess_q: [] });
  });

  it("ignores an orphaned child", () => {
    const result = linkGroups([live("sess_p", 7), tangent("sess_c", 7, "sess_gone")]);
    expect(asObject(result.groups)).toEqual({ sess_p: [] });
    expect(result.ignored).toEqual(["sess_c"]);
  });

  it("ignores a child whose pid differs from the parent's", () => {
    const result = linkGroups([live("sess_p", 7), tangent("sess_c", 8, "sess_p")]);
    expect(asObject(result.groups)).toEqual({ sess_p: [] });
    expect(result.ignored).toEqual(["sess_c"]);
  });

  it("ignores a nested tangent and a self-parented one", () => {
    const result = linkGroups([
      live("sess_p", 7),
      tangent("sess_c", 7, "sess_p"),
      tangent("sess_g", 7, "sess_c"),
      tangent("sess_s", 7, "sess_s"),
    ]);
    expect(asObject(result.groups)).toEqual({ sess_p: ["sess_c"] });
    expect(result.ignored).toEqual(["sess_g", "sess_s"]);
  });

  it("treats a lease with the marker as a Live_CLI_Session even with a parentSessionId", () => {
    const marked: LeaseFacts = { sessionId: "sess_m", pid: 7, parentSessionId: "sess_p", hasMarker: true };
    const result = linkGroups([live("sess_p", 7), marked]);
    expect(asObject(result.groups)).toEqual({ sess_m: [], sess_p: [] });
    expect(result.ignored).toEqual([]);
  });

  it("gives the same result for every input order", () => {
    const leases = [
      live("sess_p", 7),
      tangent("sess_c1", 7, "sess_p"),
      tangent("sess_c2", 7, "sess_p"),
      tangent("sess_o", 7, "sess_x"),
      live("sess_q", 9),
      tangent("sess_m", 8, "sess_q"),
    ];
    const expected = linkGroups(leases);
    const perms = [[...leases].reverse(), [leases[3], leases[1], leases[5], leases[0], leases[4], leases[2]]];
    for (const perm of perms) {
      const got = linkGroups(perm as LeaseFacts[]);
      expect([...got.groups]).toEqual([...expected.groups]);
      expect(got.ignored).toEqual(expected.ignored);
    }
    expect(expected.ignored).toEqual(["sess_m", "sess_o"]);
  });
});

describe("createIgnoredTangentReporter", () => {
  it("logs one debug line per ignored id, not repeated while unchanged", () => {
    const logger = createSilentLogger();
    const debug = vi.spyOn(logger, "debug");
    const report = createIgnoredTangentReporter(createCliLog(logger));
    report(["sess_a"]);
    report(["sess_a"]);
    expect(debug).toHaveBeenCalledTimes(1);
    expect(debug).toHaveBeenCalledWith("cli tangent dir ignored", { sessionId: "sess_a" });
    report(["sess_a", "sess_b"]);
    expect(debug).toHaveBeenCalledTimes(2);
    report([]);
    report(["sess_a"]);
    expect(debug).toHaveBeenCalledTimes(3);
  });
});
