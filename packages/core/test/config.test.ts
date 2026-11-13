import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isPhaseShipped, ensureDictationShortcut, loadConfig } from "../src/config/config";
import { SCENE_FRAME_INTERVAL_MS } from "../src/scene/constants";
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
    expect(config.dictationShortcut).toBe("ctrl+opt+d");
    expect(config.receiverToken).toBeUndefined();
    expect(SHIPPED_PHASE).toBe(2);
    expect(isPhaseShipped(1)).toBe(true);
    expect(isPhaseShipped(2)).toBe(true);
    expect(isPhaseShipped(3)).toBe(false);
  });

  // Validates: Requirements 14.12
  it("LP-5: the sceneFrameIntervalMs default is 66 ms, derived from the shared constants", () => {
    expect(DEFAULTS.sceneFrameIntervalMs).toBe(66);
    expect(DEFAULTS.sceneFrameIntervalMs).toBe(SCENE_FRAME_INTERVAL_MS);
    write({ sceneFrameIntervalMs: 0 });
    const { config, fellBack } = loadConfig(file);
    expect(config.sceneFrameIntervalMs).toBe(66);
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
    else if (field === "receiverToken") expect(config[field]).toBeUndefined();
    else if (field === "dictationShortcut") expect(config[field]).toBe("ctrl+opt+d");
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

  it("creates a missing config securely with the default Voice shortcut", () => {
    const missing = join(dir, "nested", "config.json");

    ensureDictationShortcut(missing);

    expect(JSON.parse(readFileSync(missing, "utf8"))).toEqual({ dictationShortcut: "ctrl+opt+d" });
    expect(statSync(join(dir, "nested")).mode & 0o777).toBe(0o700);
    expect(statSync(missing).mode & 0o777).toBe(0o600);
  });

  it("persists the default Voice shortcut with private permissions and preserves fields", () => {
    write({ httpPort: 1234, unknownField: { keep: true } });

    ensureDictationShortcut(file);

    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      httpPort: 1234,
      unknownField: { keep: true },
      dictationShortcut: "ctrl+opt+d",
    });
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("replaces an invalid Voice shortcut without changing valid config fields", () => {
    write({ dictationShortcut: "not-a-shortcut", wsPort: 9957, extra: "preserve" });

    ensureDictationShortcut(file);

    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      dictationShortcut: "ctrl+opt+d",
      wsPort: 9957,
      extra: "preserve",
    });
  });

  it("keeps an existing valid Voice shortcut unchanged", () => {
    write({ dictationShortcut: "shift+f1", extra: true });
    const before = readFileSync(file, "utf8");

    ensureDictationShortcut(file);

    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("leaves malformed JSON untouched when it cannot preserve fields safely", () => {
    write("{not json");

    expect(() => ensureDictationShortcut(file)).toThrow("malformed config");
    expect(readFileSync(file, "utf8")).toBe("{not json");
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
