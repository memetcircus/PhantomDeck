import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isPhaseShipped, loadConfig } from "../src/config/config";
import { frameIntervalMs, SCENE_INBETWEEN_FRAMES, SCENE_SOURCE_STEP_MS } from "../src/scene/constants";
import { DEFAULTS, DEFAULT_THRESHOLDS, SHIPPED_PHASE } from "../src/config/defaults";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pd-config-"));
  file = join(dir, "config.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const write = (v: unknown) => writeFileSync(file, typeof v === "string" ? v : JSON.stringify(v));

describe("loadConfig", () => {
  it("returns defaults when the file is missing, with nothing reported", () => {
    const { config, fellBack } = loadConfig(file);
    expect(fellBack).toEqual([]);
    expect(config).toEqual({ ...DEFAULTS, thresholds: DEFAULT_THRESHOLDS });
    expect(config.dictationShortcut).toBeUndefined();
    expect(config.receiverToken).toBeUndefined();
    expect(SHIPPED_PHASE).toBe(1);
    expect(isPhaseShipped(1)).toBe(true);
    expect(isPhaseShipped(2)).toBe(false);
  });

  // Validates: Requirements 14.12
  it("LP-5: the sceneFrameIntervalMs default is 133 ms, derived from the shared constants", () => {
    expect(DEFAULTS.sceneFrameIntervalMs).toBe(133);
    expect(DEFAULTS.sceneFrameIntervalMs).toBe(frameIntervalMs(SCENE_SOURCE_STEP_MS, SCENE_INBETWEEN_FRAMES));
    write({ sceneFrameIntervalMs: 0 });
    const { config, fellBack } = loadConfig(file);
    expect(config.sceneFrameIntervalMs).toBe(133);
    expect(fellBack).toEqual(["sceneFrameIntervalMs"]);
  });
  it("applies valid values", () => {
    write({
      httpPort: 1234,
      receiverToken: "abc",
      dictationShortcut: "ctrl+opt+d",
      chatFocus: "cmdShiftL",
      thresholds: { ctxWorried: 10 },
    });
    const { config, fellBack } = loadConfig(file);
    expect(fellBack).toEqual([]);
    expect(config.httpPort).toBe(1234);
    expect(config.receiverToken).toBe("abc");
    expect(config.dictationShortcut).toBe("ctrl+opt+d");
    expect(config.chatFocus).toBe("cmdShiftL");
    expect(config.thresholds).toEqual({ ...DEFAULT_THRESHOLDS, ctxWorried: 10 });
  });

  it("defaults chatFocus to cmdL when the file is missing", () => {
    const { config, fellBack } = loadConfig(join(dir, "none.json"));
    expect(config.chatFocus).toBe("cmdL");
    expect(fellBack).toEqual([]);
  });

  it.each(["cmdL", "assumeFocused", "cmdShiftL"])("accepts chatFocus %s", (value) => {
    write({ chatFocus: value });
    const { config, fellBack } = loadConfig(file);
    expect(config.chatFocus).toBe(value);
    expect(fellBack).toEqual([]);
  });

  it("falls back to cmdL alone for an invalid chatFocus and reports it", () => {
    write({ chatFocus: "bogus", httpPort: 1234 });
    const { config, fellBack } = loadConfig(file);
    expect(config.chatFocus).toBe("cmdL");
    expect(config.httpPort).toBe(1234);
    expect(fellBack).toEqual(["chatFocus"]);
  });

  const invalid: [string, Record<string, unknown>][] = [
    ["httpPort", { httpPort: 70000 }],
    ["wsPort", { wsPort: "9957" }],
    ["receiverPort", { receiverPort: 0 }],
    ["receiverToken", { receiverToken: "" }],
    ["dictationShortcut", { dictationShortcut: 5 }],
    ["chatFocus", { chatFocus: "cmdK" }],
    ["sceneFrameIntervalMs", { sceneFrameIntervalMs: -1 }],
    ["workTimeoutMs", { workTimeoutMs: 1.5 }],
    ["thresholds", { thresholds: [] }],
    ["thresholds.ctxWorried", { thresholds: { ctxWorried: 120 } }],
    ["thresholds.ctxOnfire", { thresholds: { ctxOnfire: "x" } }],
    ["thresholds.mediaWorried", { thresholds: { mediaWorried: 0 } }],
    ["thresholds.mediaOnfire", { thresholds: { mediaOnfire: null } }],
  ];

  it.each(invalid)("falls back for %s alone", (field, bad) => {
    // A valid neighbour must survive.
    write({ ...bad, workTimeoutMs: field === "workTimeoutMs" ? 1.5 : 1000 });
    const { config, fellBack } = loadConfig(file);
    expect(fellBack).toContain(field);
    const expectedBad = field === "workTimeoutMs" ? [field] : [field];
    expect(fellBack).toEqual(expectedBad);
    const ref = loadConfig(join(dir, "none.json")).config;
    if (field === "workTimeoutMs") expect(config.workTimeoutMs).toBe(ref.workTimeoutMs);
    else expect(config.workTimeoutMs).toBe(1000);
    if (field.startsWith("thresholds")) expect(config.thresholds).toEqual(DEFAULT_THRESHOLDS);
    else if (field === "receiverToken" || field === "dictationShortcut") expect(config[field]).toBeUndefined();
    else expect((config as unknown as Record<string, unknown>)[field]).toBe(
      (ref as unknown as Record<string, unknown>)[field],
    );
  });

  it("ignores unknown fields", () => {
    write({ bogus: 1, thresholds: { extra: 2 }, shippedPhase: 9 });
    const { config, fellBack } = loadConfig(file);
    expect(fellBack).toEqual([]);
    expect(config).toEqual({ ...DEFAULTS, thresholds: DEFAULT_THRESHOLDS });
    expect(config).not.toHaveProperty("bogus");
  });

  it("reports a corrupt file and uses defaults", () => {
    write("{not json");
    const { config, fellBack } = loadConfig(file);
    expect(fellBack).toEqual(["file"]);
    expect(config.httpPort).toBe(9958);
  });

  it("never writes the file", () => {
    write({ httpPort: "bad" });
    const before = readFileSync(file, "utf8");
    const mtime = statSync(file).mtimeMs;
    loadConfig(file);
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(statSync(file).mtimeMs).toBe(mtime);
    const missing = join(dir, "sub", "missing.json");
    loadConfig(missing);
    expect(readdirSync(dir).sort()).toEqual(["config.json"]);
  });
});
