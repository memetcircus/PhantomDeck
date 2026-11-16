import { isValidSessionId } from "@phantomdeck/core";
import { describe, expect, it } from "vitest";
import { isModelId, isSessionId } from "../src/model/ids";

describe("isSessionId (R27.7)", () => {
  it("accepts lease and directory names", () => {
    expect(isSessionId("sess_0f8e2c1a-1b2c-4d5e-8f90-a1b2c3d4e5f6")).toBe(true);
    expect(isSessionId("0f8e2c1a-1b2c-4d5e-8f90-a1b2c3d4e5f6")).toBe(true);
    expect(isSessionId("a".repeat(128))).toBe(true);
  });

  it.each([
    "",
    "..",
    "../sess_x",
    "sess/x",
    "sess\\x",
    "sess\0x",
    "sess x",
    "sess'x",
    'sess"x',
    "sess\nx",
    "sess$x",
    "sess`x`",
    "séss",
    "a".repeat(129),
  ])("refuses %j", (id) => {
    expect(isSessionId(id)).toBe(false);
  });

  it("refuses non-strings", () => {
    for (const v of [undefined, null, 42, {}, ["sess_x"]]) expect(isSessionId(v)).toBe(false);
  });

  it("agrees with core isValidSessionId", () => {
    for (const v of ["sess_ok", "", "..", "x".repeat(129), "a b"]) {
      expect(isSessionId(v)).toBe(isValidSessionId(v));
    }
  });
});

describe("isModelId (R17.4)", () => {
  it.each(["auto", "claude-sonnet-5.5", "vendor:model_v1.2", "a".repeat(64)])("accepts %j", (id) => {
    expect(isModelId(id)).toBe(true);
  });

  it.each([
    "",
    "a".repeat(65),
    "claude sonnet",
    "model'x",
    'model"x',
    "model\nx",
    "model\tx",
    "model;rm",
    "$(id)",
    "`id`",
    "model/x",
    "modèle",
  ])("refuses %j", (id) => {
    expect(isModelId(id)).toBe(false);
  });

  it("refuses non-strings", () => {
    for (const v of [undefined, null, 1, {}]) expect(isModelId(v)).toBe(false);
  });
});
