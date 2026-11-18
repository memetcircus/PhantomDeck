import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  HOOK_FILE_NAME,
  defaultTemplatePath,
  installHooks,
  isOwnedHookFile,
  uninstallHooks,
} from "../scripts/install-hooks";

const FOREIGN = JSON.stringify({
  version: "v1",
  hooks: [{ name: "mxkiro-bridge", trigger: "Stop", action: { type: "command", command: "echo x" } }],
});

let home: string;
let hooksDir: string;
let foreignPath: string;
let configPath: string;
const lines: string[] = [];
const print = (l: string) => void lines.push(l);

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "pd-home-"));
  hooksDir = path.join(home, ".kiro", "hooks");
  mkdirSync(hooksDir, { recursive: true });
  foreignPath = path.join(hooksDir, "mxkiro-bridge.json");
  writeFileSync(foreignPath, FOREIGN);
  configPath = path.join(home, "config.json");
  lines.length = 0;
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const target = () => path.join(hooksDir, HOOK_FILE_NAME);
const foreign = () => readFileSync(foreignPath);

describe("installHooks", () => {
  it("installs with the default port and leaves the foreign file byte-identical", () => {
    const before = foreign();
    const r = installHooks({ home, configPath, print });
    expect(r.outcome).toBe("installed");
    expect(foreign().equals(before)).toBe(true);
    expect(readdirSync(hooksDir).sort()).toEqual(["mxkiro-bridge.json", HOOK_FILE_NAME]);
    expect(lines.length).toBeGreaterThan(0);
  });

  it("writes hooks that call the loopback server with POST, a timeout and exit 0", () => {
    installHooks({ home, configPath });
    const parsed = JSON.parse(readFileSync(target(), "utf8")) as {
      version: string;
      hooks: { name: string; trigger: string; action: { command: string } }[];
    };
    expect(parsed.version).toBe("v1");
    expect(parsed.hooks.map((h) => h.trigger).sort()).toEqual(["Stop", "UserPromptSubmit"]);
    for (const h of parsed.hooks) {
      expect(h.name.startsWith("phantomdeck-")).toBe(true);
      expect(h.action.command).toContain("http://127.0.0.1:9958/v1/hook/");
      expect(h.action.command).toContain("-X POST");
      expect(h.action.command).toMatch(/-m \d+/);
      expect(h.action.command).toContain("--data-binary @-");
      expect(h.action.command.endsWith("exit 0")).toBe(true);
    }
    expect(readFileSync(target(), "utf8")).not.toContain("__PORT__");
  });

  it("substitutes a custom port from the config file", () => {
    writeFileSync(configPath, JSON.stringify({ httpPort: 12345 }));
    installHooks({ home, configPath });
    const text = readFileSync(target(), "utf8");
    expect(text).toContain("127.0.0.1:12345/v1/hook/prompt-submit");
    expect(text).toContain("127.0.0.1:12345/v1/hook/agent-stop");
    expect(text).not.toContain("9958");
  });

  it("is idempotent: a reinstall leaves both files byte-identical", () => {
    installHooks({ home, configPath });
    const first = readFileSync(target());
    const foreignBefore = foreign();
    const r = installHooks({ home, configPath, print });
    expect(r.outcome).toBe("unchanged");
    expect(readFileSync(target()).equals(first)).toBe(true);
    expect(foreign().equals(foreignBefore)).toBe(true);
  });

  it("updates its own file when the port changes", () => {
    installHooks({ home, configPath });
    writeFileSync(configPath, JSON.stringify({ httpPort: 4000 }));
    expect(installHooks({ home, configPath }).outcome).toBe("updated");
    expect(readFileSync(target(), "utf8")).toContain(":4000/");
  });

  it("dry run writes nothing", () => {
    const r = installHooks({ home, configPath, dryRun: true, print });
    expect(r.outcome).toBe("installed");
    expect(existsSync(target())).toBe(false);
    expect(readdirSync(hooksDir)).toEqual(["mxkiro-bridge.json"]);
    expect(lines.join("\n")).toContain("[dry-run]");
  });

  it("creates the hooks directory when it does not exist", () => {
    const fresh = mkdtempSync(path.join(tmpdir(), "pd-fresh-"));
    try {
      expect(installHooks({ home: fresh, configPath }).outcome).toBe("installed");
      expect(existsSync(path.join(fresh, ".kiro", "hooks", HOOK_FILE_NAME))).toBe(true);
    } finally {
      rmSync(fresh, { recursive: true, force: true });
    }
  });

  it("refuses to overwrite a same-named file with non-phantomdeck hooks", () => {
    const mixed = JSON.stringify({
      version: "v1",
      hooks: [{ name: "phantomdeck-a" }, { name: "somebody-else" }],
    });
    writeFileSync(target(), mixed);
    const r = installHooks({ home, configPath, print });
    expect(r.outcome).toBe("refused");
    expect(readFileSync(target(), "utf8")).toBe(mixed);
    expect(lines.join("\n")).toContain("refused");
  });

  it("refuses when the existing file is not valid hook JSON", () => {
    writeFileSync(target(), "not json");
    expect(installHooks({ home, configPath }).outcome).toBe("refused");
    expect(readFileSync(target(), "utf8")).toBe("not json");
  });
});

describe("uninstallHooks", () => {
  it("removes only its own file", () => {
    installHooks({ home, configPath });
    const before = foreign();
    const r = uninstallHooks({ home, print });
    expect(r.outcome).toBe("removed");
    expect(existsSync(target())).toBe(false);
    expect(foreign().equals(before)).toBe(true);
  });

  it("dry run keeps the file", () => {
    installHooks({ home, configPath });
    const before = readFileSync(target());
    expect(uninstallHooks({ home, dryRun: true }).outcome).toBe("removed");
    expect(readFileSync(target()).equals(before)).toBe(true);
  });

  it("reports not-installed and refuses a foreign same-named file", () => {
    expect(uninstallHooks({ home }).outcome).toBe("not-installed");
    writeFileSync(target(), FOREIGN);
    expect(uninstallHooks({ home }).outcome).toBe("refused");
    expect(readFileSync(target(), "utf8")).toBe(FOREIGN);
  });
});

describe("isOwnedHookFile", () => {
  it("accepts only files whose hooks all start with phantomdeck-", () => {
    expect(isOwnedHookFile(JSON.stringify({ hooks: [{ name: "phantomdeck-x" }] }))).toBe(true);
    expect(isOwnedHookFile(JSON.stringify({ hooks: [] }))).toBe(false);
    expect(isOwnedHookFile(FOREIGN)).toBe(false);
    expect(isOwnedHookFile("[]")).toBe(false);
  });
});

describe("repo hook files", () => {
  it("keeps no enabled __PORT__ hook under .kiro/hooks and ships the template", () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
    const dir = path.join(root, ".kiro", "hooks");
    for (const f of readdirSync(dir)) {
      expect(readFileSync(path.join(dir, f), "utf8")).not.toContain("__PORT__");
    }
    const tpl = readFileSync(defaultTemplatePath(), "utf8");
    expect(tpl).toContain("__PORT__");
  });
});
