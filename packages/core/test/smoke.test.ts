import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { CORE_VERSION } from "../src/index";

describe("workspace smoke test", () => {
  it("loads the core package", () => {
    expect(CORE_VERSION).toBe("0.0.0");
  });

  it("runs fast-check", () => {
    fc.assert(fc.property(fc.integer(), (n) => n + 0 === n));
  });
});
