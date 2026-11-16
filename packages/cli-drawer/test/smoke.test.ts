import { describe, expect, it } from "vitest";
import { installCliDrawer } from "../src/index";
import { cliDeps } from "./helpers/deps";

describe("installCliDrawer handle", () => {
  it("contributes the drawer; start and stop do nothing yet (no timer, no notification)", () => {
    const d = cliDeps();
    const handle = installCliDrawer(d);
    expect(d.registry.contribution("kiro-cli")).toBeDefined();
    expect(() => handle.start()).not.toThrow();
    expect(() => handle.stop()).not.toThrow();
    expect(d.notify).not.toHaveBeenCalled();
    expect(d.timer.setInterval).not.toHaveBeenCalled();
    expect(d.timer.setTimeout).not.toHaveBeenCalled();
  });
});
