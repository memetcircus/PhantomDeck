import { describe, expect, it } from "vitest";
import { createHookCwdTracker, createRepositoryRootProvider } from "../src/repository-roots";

describe("createRepositoryRootProvider", () => {
  it("falls back to the plugin process repository when no hook cwd exists", async () => {
    const roots = createRepositoryRootProvider(() => undefined, () => "/Users/akif/Projects/PhantomDeck");
    await expect(roots.currentRepositoryPath()).resolves.toBe("/Users/akif/Projects/PhantomDeck");
  });

  it("prefers the latest hook cwd over the process repository", async () => {
    const roots = createRepositoryRootProvider(() => "/work/repo", () => "/Users/akif/Projects/PhantomDeck");
    await expect(roots.currentRepositoryPath()).resolves.toBe("/work/repo");
  });

  it("does not reuse a stale PhantomDeck cwd after the active workspace signal disappears", async () => {
    const tracker = createHookCwdTracker();
    const roots = createRepositoryRootProvider(tracker.current);

    tracker.update("/Users/akif/Projects/PhantomDeck");
    tracker.update("/Users/akif/Projects/mxkiro");
    await expect(roots.currentRepositoryPath()).resolves.toBe("/Users/akif/Projects/mxkiro");

    tracker.clear();
    await expect(roots.currentRepositoryPath()).resolves.toBeUndefined();
  });
});
