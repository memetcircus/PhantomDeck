import { describe, expect, it } from "vitest";
import { createRepositoryRootProvider } from "../src/repository-roots";

describe("createRepositoryRootProvider", () => {
  it("falls back to the plugin process repository when no hook cwd exists", async () => {
    const roots = createRepositoryRootProvider(() => undefined, () => "/Users/akif/Projects/PhantomDeck");
    await expect(roots.currentRepositoryPath()).resolves.toBe("/Users/akif/Projects/PhantomDeck");
  });

  it("prefers the latest hook cwd over the process repository", async () => {
    const roots = createRepositoryRootProvider(() => "/work/repo", () => "/Users/akif/Projects/PhantomDeck");
    await expect(roots.currentRepositoryPath()).resolves.toBe("/work/repo");
  });
});
