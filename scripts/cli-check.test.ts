import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { parseCliCheckArgs } from "./cli-check-args";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("cli-check argument parser", () => {
  it("prints help for no arguments, --help and -h", () => {
    expect(parseCliCheckArgs([])).toEqual({ help: true });
    expect(parseCliCheckArgs(["--"])).toEqual({ help: true });
    expect(parseCliCheckArgs(["listTtys", "--help"])).toEqual({ help: true });
    expect(parseCliCheckArgs(["-h"])).toEqual({ help: true });
  });

  it("parses each method with its explicit arguments", () => {
    expect(parseCliCheckArgs(["running"])).toEqual({ help: false, command: { method: "running" } });
    expect(parseCliCheckArgs(["installed", "terminal"])).toEqual({
      help: false,
      command: { method: "installed", app: "terminal" },
    });
    expect(parseCliCheckArgs(["listTtys", "iterm2"])).toEqual({
      help: false,
      command: { method: "listTtys", app: "iterm2" },
    });
    expect(parseCliCheckArgs(["openWindow", "iterm2", "kiro-cli chat"])).toEqual({
      help: false,
      command: { method: "openWindow", app: "iterm2", command: "kiro-cli chat" },
    });
    expect(parseCliCheckArgs(["chooseFolder", "/Users"])).toEqual({
      help: false,
      command: { method: "chooseFolder", defaultLocation: "/Users" },
    });
  });

  it("normalizes the tty of focusTty", () => {
    for (const raw of ["ttys007", "/dev/ttys007"]) {
      expect(parseCliCheckArgs(["focusTty", "terminal", raw])).toEqual({
        help: false,
        command: { method: "focusTty", app: "terminal", tty: "ttys007" },
      });
    }
  });

  it("parses frontTab and sendFixed with a Fixed_Command only (C9)", () => {
    expect(parseCliCheckArgs(["frontTab"])).toEqual({ help: false, command: { method: "frontTab" } });
    for (const name of ["voice", "compact", "tangent", "enter"] as const) {
      expect(parseCliCheckArgs(["sendFixed", "iterm2", "/dev/ttys007", name])).toEqual({
        help: false,
        command: { method: "sendFixed", app: "iterm2", tty: "ttys007", fixed: { name } },
      });
    }
    expect(parseCliCheckArgs(["sendFixed", "terminal", "ttys003", "model", "claude-sonnet-5.5"])).toEqual({
      help: false,
      command: { method: "sendFixed", app: "terminal", tty: "ttys003", fixed: { name: "model", id: "claude-sonnet-5.5" } },
    });
  });

  it("sendFixed refuses any text that is not a Fixed_Command", () => {
    const bad: string[][] = [
      ["sendFixed", "iterm2", "ttys007", "/voice"],
      ["sendFixed", "iterm2", "ttys007", "hello"],
      ["sendFixed", "iterm2", "ttys007", "voice", "extra"],
      ["sendFixed", "iterm2", "ttys007", "model"],
      ["sendFixed", "iterm2", "ttys007", "model", "a b"],
      ["sendFixed", "iterm2", "ttys007", "model", "x'; rm -rf ~"],
      ["sendFixed", "iterm2", "ttys007", "model", "a".repeat(65)],
      ["sendFixed", "iterm2", "ttys007", "model", "auto", "extra"],
      ["sendFixed", "iterm2", "??", "voice"],
      ["sendFixed", "Terminal.app", "ttys007", "voice"],
      ["sendFixed", "iterm2", "ttys007"],
    ];
    for (const argv of bad) {
      const parsed = parseCliCheckArgs(argv);
      expect("error" in parsed, argv.join(" ")).toBe(true);
    }
  });

  it("drops one leading -- separator", () => {
    expect(parseCliCheckArgs(["--", "listTtys", "terminal"])).toEqual({
      help: false,
      command: { method: "listTtys", app: "terminal" },
    });
  });

  it("rejects unknown methods, unknown apps, wrong arity and bad values", () => {
    const bad: string[][] = [
      ["sendFixed", "/voice"],
      ["frontTab", "iterm2"],
      ["listTtys"],
      ["listTtys", "iterm2", "extra"],
      ["listTtys", "Terminal.app"],
      ["running", "iterm2"],
      ["focusTty", "iterm2"],
      ["focusTty", "iterm2", "??"],
      ["focusTty", "iterm2", "ttys007; rm -rf"],
      ["openWindow", "terminal", "   "],
      ["chooseFolder", "relative/path"],
      ["chooseFolder"],
    ];
    for (const argv of bad) {
      const parsed = parseCliCheckArgs(argv);
      expect(parsed.help, argv.join(" ")).toBe(false);
      expect("error" in parsed, argv.join(" ")).toBe(true);
    }
  });
});

describe("cli-check stays out of the plugin bundle", () => {
  function sourceFiles(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
      else if (name.endsWith(".ts")) out.push(full);
    }
    return out;
  }

  it("no bundled package source imports cli-check", () => {
    for (const pkg of ["core", "cli-drawer", "streamdeck-plugin"]) {
      for (const file of sourceFiles(path.join(root, "packages", pkg, "src"))) {
        expect(readFileSync(file, "utf8"), file).not.toMatch(/cli-check/);
      }
    }
  });

  it("a built bin/plugin.js holds no cli-check code", () => {
    const bundle = path.join(root, "packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin/bin/plugin.js");
    if (!existsSync(bundle)) return;
    const text = readFileSync(bundle, "utf8");
    expect(text).not.toMatch(/cli-check/);
    expect(text).not.toContain("parseCliCheckArgs");
  });
});
