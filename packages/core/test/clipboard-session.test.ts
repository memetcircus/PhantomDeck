import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BusyError, withClipboard } from "../src/automation/clipboard-session";
import { FakeAutomation } from "./fakes/fake-automation";

describe("withClipboard", () => {
  // **Validates: Requirements 16.1, 16.3, 16.4**
  it("restores the clipboard after a successful flow", async () => {
    const fake = new FakeAutomation({ clipboardText: "before" });

    await withClipboard(fake, async () => {
      await fake.pasteboard.writeText("during");
    });

    expect(fake.clipboardText).toBe("before");
    expect(fake.methodNames).toEqual([
      "pasteboard.snapshot",
      "pasteboard.writeText",
      "pasteboard.restore",
    ]);
  });

  // **Validates: Requirements 16.1, 16.3, 16.4**
  it.each(["throw", "cancel"])('restores the clipboard when the flow %s', async (failure) => {
    const fake = new FakeAutomation({ clipboardText: "before" });
    const error = new Error(failure);

    await expect(
      withClipboard(fake, async () => {
        await fake.pasteboard.writeText("during");
        throw error;
      }),
    ).rejects.toBe(error);

    expect(fake.clipboardText).toBe("before");
    expect(fake.methodNames).toEqual([
      "pasteboard.snapshot",
      "pasteboard.writeText",
      "pasteboard.restore",
    ]);
  });

  // **Validates: Requirements 16.3**
  it("rejects a concurrent flow without touching the clipboard", async () => {
    const fake = new FakeAutomation({ clipboardText: "before" });
    let releaseFirst!: () => void;
    let firstStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      firstStarted = resolve;
    });
    const firstCanFinish = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = withClipboard(fake, async () => {
      firstStarted();
      await firstCanFinish;
    });
    await started;

    const second = withClipboard(fake, async () => {
      throw new Error("the second callback must not run");
    });

    await expect(second).rejects.toBeInstanceOf(BusyError);
    expect(fake.methodNames).toEqual(["pasteboard.snapshot"]);

    releaseFirst();
    await first;
    expect(fake.methodNames).toEqual(["pasteboard.snapshot", "pasteboard.restore"]);
  });

  // **Validates: Requirements 16.1, 16.3, 16.4**
  it("restores exactly once for every success and failure sequence", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.boolean(), { minLength: 1, maxLength: 20 }), async (outcomes) => {
        const fake = new FakeAutomation({ clipboardText: "before" });

        for (const succeeds of outcomes) {
          try {
            await withClipboard(fake, async () => {
              await fake.pasteboard.writeText("during");
              if (!succeeds) throw new Error("flow failed");
            });
          } catch (error) {
            expect(error).toBeInstanceOf(Error);
          }
        }

        const snapshots = fake.methodNames.filter((method) => method === "pasteboard.snapshot");
        const restores = fake.methodNames.filter((method) => method === "pasteboard.restore");
        expect(snapshots).toHaveLength(outcomes.length);
        expect(restores).toHaveLength(outcomes.length);
      }),
    );
  });
});
