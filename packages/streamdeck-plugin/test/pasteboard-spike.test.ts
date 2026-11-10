import { describe, expect, it, vi } from "vitest";
import {
  parsePasteboardSpikeArgs,
  runPasteboardSpike,
  type PasteboardSpikeCase,
} from "../scripts/pasteboard-spike";

function fakePasteboard() {
  const calls: string[] = [];
  const pasteboard = {
    snapshot: vi.fn(async () => {
      calls.push("snapshot");
      return { kind: "pasteboard-snapshot" as const, data: "opaque-test-snapshot" };
    }),
    restore: vi.fn(async () => {
      calls.push("restore");
    }),
    writeText: vi.fn(async (text: string) => {
      calls.push(`writeText:${text}`);
    }),
    readText: vi.fn(async () => "must not be read"),
    writeFileRefs: vi.fn(async () => {
      calls.push("writeFileRefs");
    }),
  };
  return { pasteboard, calls };
}

describe("pasteboard spike argument parsing", () => {
  it.each(["image", "file", "rich-text"] as const)("accepts %s", (testCase) => {
    expect(parsePasteboardSpikeArgs(["--case", testCase])).toEqual({
      testCase,
      help: false,
    });
  });

  it("allows interactive selection when no case is supplied", () => {
    expect(parsePasteboardSpikeArgs([])).toEqual({ help: false });
  });

  it("rejects unknown arguments and cases", () => {
    expect(parsePasteboardSpikeArgs(["--unknown"])).toMatchObject({
      help: false,
      error: expect.stringContaining("unknown argument"),
    });
    expect(parsePasteboardSpikeArgs(["--case", "video"])).toMatchObject({
      help: false,
      error: expect.stringContaining("--case must be one of"),
    });
  });
});

describe("runPasteboardSpike", () => {
  it.each(["image", "file", "rich-text"] as const)(
    "snapshots, overwrites and restores the %s case",
    async (testCase: PasteboardSpikeCase) => {
      const { pasteboard, calls } = fakePasteboard();
      const prompts: string[] = [];

      await runPasteboardSpike({
        automation: { pasteboard },
        testCase,
        confirm: async (message) => {
          prompts.push(message);
        },
      });

      expect(calls[0]).toBe("snapshot");
      expect(calls[1]).toMatch(/^writeText:PhantomDeck pasteboard spike/);
      expect(calls[2]).toBe("restore");
      expect(pasteboard.readText).not.toHaveBeenCalled();
      expect(pasteboard.writeFileRefs).not.toHaveBeenCalled();
      expect(prompts).toHaveLength(3);
      expect(prompts.join(" ")).not.toContain("opaque-test-snapshot");
    },
  );

  it("restores the snapshot when the overwrite confirmation fails", async () => {
    const { pasteboard, calls } = fakePasteboard();
    let confirmations = 0;

    await expect(
      runPasteboardSpike({
        automation: { pasteboard },
        testCase: "rich-text",
        confirm: async () => {
          confirmations += 1;
          if (confirmations === 2) throw new Error("owner stopped the check");
        },
      }),
    ).rejects.toThrow("owner stopped the check");

    expect(calls).toEqual([
      "snapshot",
      "writeText:PhantomDeck pasteboard spike rich-text overwrite",
      "restore",
    ]);
  });
});
