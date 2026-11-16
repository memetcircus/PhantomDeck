import { describe, expect, it } from "vitest";
import {
  type LiveCliSessionRef,
  MAX_ANCESTOR_DEPTH,
  type ProcRow,
  normalizeTty,
  owningProcess,
  parsePs,
  resolveTtys,
} from "../src/model/process-tree";

const KIRO = "/Users/u/.local/bin/kiro-cli";

/** The spike shape: shell > kiro-cli > bun > node (lease pid). */
const SPIKE_PS = [
  "    1     0 ??       /sbin/launchd",
  "  500     1 ??       /Applications/iTerm.app/Contents/MacOS/iTerm2",
  "  600   500 ttys002  -zsh",
  "  700   600 ttys002  " + KIRO,
  "  710   700 ttys002  /Users/u/.local/share/kiro/bun",
  "  720   710 ttys002  node",
  "  800   500 ttys003  -zsh",
  "  900   800 ttys003  " + KIRO,
  "  910   900 ttys003  /Users/u/.local/share/kiro/bun",
  "  920   910 ttys003  node",
  "  950     1 ??       /Applications/Some App.app/Contents/MacOS/Some Helper",
  "",
].join("\n");

function rowsOf(list: [number, number, string | null, string][]): Map<number, ProcRow> {
  return new Map(list.map(([pid, ppid, tty, comm]) => [pid, { pid, ppid, tty, comm }]));
}

describe("normalizeTty (R4.5)", () => {
  it("strips /dev/ and keeps the bare name", () => {
    expect(normalizeTty("/dev/ttys007")).toBe("ttys007");
    expect(normalizeTty("ttys007")).toBe("ttys007");
  });
  it.each(["??", "", "-", "/dev/", "/dev/console", "pts/1", "ttys 007", "tty" + "a".repeat(13), "/x/ttys001"])(
    "gives null for %j",
    (raw) => {
      expect(normalizeTty(raw)).toBeNull();
    },
  );
});

describe("parsePs", () => {
  it("parses the spike table, comm with spaces and ?? as no tty", () => {
    const rows = parsePs(SPIKE_PS);
    expect(rows.get(700)).toEqual({ pid: 700, ppid: 600, tty: "ttys002", comm: KIRO });
    expect(rows.get(1)?.tty).toBeNull();
    expect(rows.get(950)?.comm).toBe("/Applications/Some App.app/Contents/MacOS/Some Helper");
    expect(rows.size).toBe(11);
  });
  it("skips malformed lines and keeps the first row of a repeated pid", () => {
    const rows = parsePs(["garbage", "x 1 ?? a", "12 3", "0 1 ?? zero", "5 1 ?? first", "5 2 ?? second"].join("\n"));
    expect([...rows.keys()]).toEqual([5]);
    expect(rows.get(5)?.comm).toBe("first");
  });
});

describe("owningProcess (R4.1, R4.2)", () => {
  it("finds kiro-cli above bun for the spike lease pid", () => {
    expect(owningProcess(720, parsePs(SPIKE_PS))?.pid).toBe(700);
  });
  it("picks the topmost kiro-cli ancestor", () => {
    const rows = rowsOf([
      [10, 1, "ttys001", "-zsh"],
      [11, 10, "ttys001", "kiro-cli"],
      [12, 11, "ttys001", "-zsh"],
      [13, 12, "ttys009", "kiro-cli"],
      [14, 13, "ttys009", "node"],
    ]);
    expect(owningProcess(14, rows)?.pid).toBe(11);
  });
  it("never uses the lease process itself", () => {
    const rows = rowsOf([
      [10, 1, "ttys001", "-zsh"],
      [11, 10, "ttys001", "kiro-cli"],
    ]);
    expect(owningProcess(11, rows)).toBeNull();
  });
  it("matches the base name only", () => {
    const rows = rowsOf([
      [10, 1, "ttys001", "/opt/kiro-cli-old"],
      [11, 10, "ttys001", "/a/kiro-cli/node"],
      [12, 11, "ttys001", "node"],
    ]);
    expect(owningProcess(12, rows)).toBeNull();
  });
  it("returns null without a kiro-cli ancestor", () => {
    expect(owningProcess(600, parsePs(SPIKE_PS))).toBeNull();
  });
  it("stops at a missing parent and at an unknown lease pid", () => {
    const rows = rowsOf([[20, 999, "ttys001", "node"]]);
    expect(owningProcess(20, rows)).toBeNull();
    expect(owningProcess(4242, rows)).toBeNull();
  });
  it("terminates on cycles", () => {
    const rows = rowsOf([
      [30, 31, "ttys004", "node"],
      [31, 32, "ttys004", "kiro-cli"],
      [32, 31, "ttys004", "bun"],
    ]);
    expect(owningProcess(30, rows)?.pid).toBe(31);
    const self = rowsOf([[40, 40, "ttys004", "node"]]);
    expect(owningProcess(40, self)).toBeNull();
  });
  it("stops after the depth limit", () => {
    const chain: [number, number, string | null, string][] = [[1, 0, "ttys005", "kiro-cli"]];
    for (let pid = 2; pid <= MAX_ANCESTOR_DEPTH + 2; pid += 1) chain.push([pid, pid - 1, "ttys005", "sh"]);
    const rows = rowsOf(chain);
    // Lease at depth 64 above pid 1: reachable. One more level: not.
    expect(owningProcess(MAX_ANCESTOR_DEPTH + 1, rows)?.pid).toBe(1);
    expect(owningProcess(MAX_ANCESTOR_DEPTH + 2, rows)).toBeNull();
  });
});

describe("resolveTtys (R3.6, R4.3, R4.4, R4.6, R7.19)", () => {
  const rows = parsePs(SPIKE_PS);
  it("keys spike sessions by Session_Id with their own tty", () => {
    const sessions: LiveCliSessionRef[] = [
      { sessionId: "sess_a", pid: 720 },
      { sessionId: "sess_b", pid: 920 },
    ];
    expect(resolveTtys(sessions, rows)).toEqual(
      new Map([
        ["sess_a", { tty: "ttys002", ambiguous: false }],
        ["sess_b", { tty: "ttys003", ambiguous: false }],
      ]),
    );
  });
  it("gives no tty without an owner or when the owner has no tty", () => {
    const noTty = rowsOf([
      [10, 1, null, "kiro-cli"],
      [11, 10, "ttys001", "node"],
    ]);
    expect(resolveTtys([{ sessionId: "s", pid: 11 }], noTty).get("s")).toEqual({ tty: null, ambiguous: false });
    expect(resolveTtys([{ sessionId: "s", pid: 4242 }], rows).get("s")).toEqual({ tty: null, ambiguous: false });
  });
  it("marks every session on a shared tty ambiguous (C6)", () => {
    const shared = rowsOf([
      [10, 1, "ttys002", "-zsh"],
      [11, 10, "ttys002", "kiro-cli"],
      [12, 11, "ttys002", "node"],
      [13, 10, "ttys002", "kiro-cli"],
      [14, 13, "ttys002", "node"],
      [15, 1, null, "kiro-cli"],
      [16, 15, null, "node"],
      [17, 1, null, "kiro-cli"],
      [18, 17, null, "node"],
    ]);
    const result = resolveTtys(
      [
        { sessionId: "a", pid: 12 },
        { sessionId: "b", pid: 14 },
        { sessionId: "c", pid: 16 },
        { sessionId: "d", pid: 18 },
      ],
      shared,
    );
    expect(result.get("a")).toEqual({ tty: "ttys002", ambiguous: true });
    expect(result.get("b")).toEqual({ tty: "ttys002", ambiguous: true });
    // Sessions without a tty are never ambiguous.
    expect(result.get("c")).toEqual({ tty: null, ambiguous: false });
    expect(result.get("d")).toEqual({ tty: null, ambiguous: false });
  });
  it("returns no entry for a kiro-cli process without a lease (R3.6)", () => {
    const result = resolveTtys([{ sessionId: "sess_a", pid: 720 }], rows);
    expect([...result.keys()]).toEqual(["sess_a"]);
  });
  it("a repeated Session_Id counts once", () => {
    const result = resolveTtys(
      [
        { sessionId: "sess_a", pid: 720 },
        { sessionId: "sess_a", pid: 720 },
      ],
      rows,
    );
    expect(result.get("sess_a")).toEqual({ tty: "ttys002", ambiguous: false });
  });
  it("a Tangent_Child passed by mistake would make its parent ambiguous, so callers filter it (R7.19)", () => {
    const result = resolveTtys(
      [
        { sessionId: "parent", pid: 720 },
        { sessionId: "tangent", pid: 720 },
      ],
      rows,
    );
    expect(result.get("parent")?.ambiguous).toBe(true);
  });
});
