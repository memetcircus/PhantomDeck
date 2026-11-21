import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureHooksOnStart, shippedTemplatePath } from "../src/hook-ensure";
import { HOOK_FILE_NAME, renderTemplate } from "../src/hook-template";

const here = path.dirname(fileURLToPath(import.meta.url));
const sourceTemplate = path.resolve(here, "..", "hooks", HOOK_FILE_NAME);
const FOREIGN = JSON.stringify({ version: "v1", hooks: [{ name: "other", trigger: "Stop", action: { type: "command", command: "x" } }] });

let home: string;
let file: string;
const logs: { level: string; msg: string }[] = [];
const logger = {
  info: (m: string) => void logs.push({ level: "info", msg: m }),
  warn: (m: string) => void logs.push({ level: "warn", msg: m }),
};
const run = (port = 9958) => ensureHooksOnStart({ home, port, templatePath: sourceTemplate, logger });

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "pd-ensure-"));
  file = path.join(home, ".kiro", "hooks", HOOK_FILE_NAME);
  logs.length = 0;
});
afterEach(() => {
  try { chmodSync(path.join(home, ".kiro"), 0o755); } catch { /* absent */ }
  rmSync(home, { recursive: true, force: true });
});

describe("ensureHooksOnStart", () => {
  it("writes the rendered template, creating the hooks dir, mode 0644", () => {
    expect(run(9961)).toBe("installed");
    const text = readFileSync(file, "utf8");
    expect(text).toBe(renderTemplate(readFileSync(sourceTemplate, "utf8"), 9961));
    expect(text).not.toContain("__PORT__");
    expect(statSync(file).mode & 0o777).toBe(0o644);
    expect(logs.map((l) => l.level)).toEqual(["info"]);
  });
  it("leaves an owned identical file untouched", () => {
    run();
    const old = new Date(2020, 1, 1);
    utimesSync(file, old, old);
    expect(run()).toBe("unchanged");
    expect(statSync(file).mtimeMs).toBe(old.getTime());
  });
  it("rewrites an owned file whose port differs", () => {
    run(9958);
    expect(run(9970)).toBe("updated");
    expect(readFileSync(file, "utf8")).toContain("127.0.0.1:9970/");
  });
  it("never overwrites a foreign file and warns", () => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, FOREIGN);
    expect(run()).toBe("foreign-file-kept");
    expect(readFileSync(file, "utf8")).toBe(FOREIGN);
    expect(logs.some((l) => l.level === "warn")).toBe(true);
  });
  it("does not throw on an unwritable dir and warns once with no path", () => {
    mkdirSync(path.join(home, ".kiro"));
    chmodSync(path.join(home, ".kiro"), 0o500);
    expect(run()).toBe("failed");
    const warns = logs.filter((l) => l.level === "warn");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.msg).not.toContain(home);
  });
  it("does not throw when the template is missing", () => {
    expect(ensureHooksOnStart({ home, port: 9958, templatePath: path.join(home, "nope.json"), logger })).toBe("failed");
  });
});

describe("shipped template", () => {
  it("equals the source template", () => {
    expect(readFileSync(shippedTemplatePath(path.resolve(here, "..", "com.phantomdeck.deck.sdPlugin")), "utf8")).toBe(
      readFileSync(sourceTemplate, "utf8"),
    );
  });
});
