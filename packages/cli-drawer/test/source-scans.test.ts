import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { scanCliReferences, scanSources } from "../../core/test/helpers/hygiene-scan";
import {
  type CliScanViolation,
  scanCliAcpServe,
  scanCliDrawerSources,
  scanKeystrokes,
  scanNetworkListeners,
  scanScriptText,
  scanQuotingHelpers,
  scanStopHandlers,
  scanTmpAndLogFiles,
  scanWorkDispatch,
} from "./helpers/source-scan";
import { CHOOSE_FOLDER, FOCUS_TTY, FRONT_TAB, LIST_TTYS, OPEN_WINDOW, SEND_FIXED, SEND_INTERRUPT } from "../src/mac/scripts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const pkgSrc = join(repoRoot, "packages", "cli-drawer", "src");

let fixture: string | undefined;
afterEach(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true });
  fixture = undefined;
});

/** Plant `files` under `<tmp>/packages/<pkg>/src` and return the fixture root. */
function plant(files: Record<string, string>, pkg = "cli-drawer"): string {
  fixture = mkdtempSync(join(tmpdir(), "pd-cli-scan-"));
  const src = join(fixture, "packages", pkg, "src");
  mkdirSync(src, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const full = join(src, name);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return fixture;
}

function plantSrc(files: Record<string, string>): string {
  return join(plant(files), "packages", "cli-drawer", "src");
}

const where = (v: CliScanViolation[]): string[] => v.map((x) => `${x.rule} ${x.file}:${x.line}`);

describe("cli-drawer source scans on the real tree", () => {
  it("every cli-drawer scan is clean for packages/cli-drawer/src", () => {
    expect(scanCliDrawerSources(pkgSrc)).toEqual([]);
  });

  it("scanSources hygiene (console, /tmp literals) is clean for cli-drawer (R28.1)", () => {
    expect(scanSources(repoRoot).filter((v) => v.file.startsWith(pkgSrc))).toEqual([]);
  });

  it("scanCliReferences is clean for packages/core/src (R1.3)", () => {
    expect(scanCliReferences(repoRoot)).toEqual([]);
  });
});

describe("no network listener (R27.1)", () => {
  it("flags createServer, listen( and net.", () => {
    const src = plantSrc({
      "io/server.ts": [
        'import { createServer } from "node:http";',
        "const s = createServer();",
        "s.listen(9999);",
        "const sock = net.connect(1);",
        "// a comment may say createServer or listen( without a hit",
      ].join("\n"),
    });
    expect(where(scanNetworkListeners(src))).toEqual([
      "network-listener io/server.ts:1",
      "network-listener io/server.ts:2",
      "network-listener io/server.ts:3",
      "network-listener io/server.ts:4",
    ]);
  });
});

describe("no acp or serve argument to kiro-cli (R2.3)", () => {
  it("flags acp and serve as argv items or command words", () => {
    const src = plantSrc({
      "io/spawn.ts": [
        'execFile(cli, ["acp"]);',
        'execFile(cli, ["serve", "--port", "1"]);',
        "const line = `${cli} acp --agent-engine v3`;",
        'const ok = ["chat", "--list-models", "-f", "json"];',
        'const text = "Observed by the deck";',
        "// kiro-cli acp is never started",
      ].join("\n"),
    });
    expect(where(scanCliAcpServe(src))).toEqual([
      "cli-acp-serve io/spawn.ts:1",
      "cli-acp-serve io/spawn.ts:2",
      "cli-acp-serve io/spawn.ts:3",
    ]);
  });
});

describe("appleScriptLiteral and shellQuote are the only quoting helpers (R27.3, R27.5)", () => {
  it("flags another helper, a helper outside quoting.ts and an inline escape", () => {
    const src = plantSrc({
      "model/quoting.ts": [
        "export function shellQuote(s: string): string { return s.replaceAll(\"'\", \"'\\\\''\"); }",
        "export function appleScriptLiteral(s: string): string { return s; }",
        "export function escapeForScript(s: string): string { return s; }",
      ].join("\n"),
      "mac/script.ts": [
        "const quoteArg = (s: string) => s;",
        "export function shellQuote(s: string): string { return s; }",
        'const t = name.replace(/"/g, "\\\\\\"");',
        'const ok = title.replace(/\\s+/g, " ");',
      ].join("\n"),
    });
    expect(where(scanQuotingHelpers(src))).toEqual([
      "quoting-helper mac/script.ts:1",
      "quoting-helper mac/script.ts:2",
      "inline-escape mac/script.ts:3",
      "quoting-helper model/quoting.ts:3",
    ]);
  });
});

describe("no Stop handler registration (R2.5)", () => {
  it("flags the core Stop handler API", () => {
    const src = plantSrc({
      "drawer/stop.ts": [
        'import { createStopFlow, type StopHandlers } from "@phantomdeck/core";',
        "const handlers: StopHandlers = { cli: () => undefined };",
        "export const flow = createStopFlow(store, handlers, \"cli\");",
        "// R2.5: the CLI drawer registers no Stop handler",
      ].join("\n"),
    });
    expect(where(scanStopHandlers(src))).toEqual([
      "stop-handler drawer/stop.ts:1",
      "stop-handler drawer/stop.ts:2",
      "stop-handler drawer/stop.ts:3",
    ]);
  });
});

describe("no work event dispatch (R24.1)", () => {
  it("flags hook events, the Stop key and work event types", () => {
    const src = plantSrc({
      "watch/watcher.ts": [
        'store.hookEvent({ type: "SUBMIT", id });',
        'store.hookEvent({ type: "STOP_HOOK", id });',
        "store.stopKey();",
        'const e = { type: "WORK_START" };',
        "const w = reduceWork(state, event);",
        'const card = { state: "working", label: "submit" };',
        "// no WORK_START from the CLI watcher",
      ].join("\n"),
    });
    expect(where(scanWorkDispatch(src))).toEqual([
      "work-dispatch watch/watcher.ts:1",
      "work-dispatch watch/watcher.ts:2",
      "work-dispatch watch/watcher.ts:3",
      "work-dispatch watch/watcher.ts:4",
      "work-dispatch watch/watcher.ts:5",
    ]);
  });
});

describe("no /tmp and no log file writes (R28.1)", () => {
  it("flags temp paths, appends, write streams and .log files", () => {
    const src = plantSrc({
      "io/log.ts": [
        'const p = "/tmp/phantomdeck-cli";',
        "const d = tmpdir();",
        'appendFileSync(p, "line");',
        "const s = createWriteStream(p);",
        'const f = join(home, "cli.log");',
        'const lib = join(home, "Library/Logs/phantomdeck");',
        'await writeFile(join(dir, "cli.json.tmp-1"), body, { mode: 0o600 });',
        "// never write to /tmp",
      ].join("\n"),
    });
    expect(where(scanTmpAndLogFiles(src))).toEqual([
      "tmp-path io/log.ts:1",
      "tmp-path io/log.ts:2",
      "log-file io/log.ts:3",
      "log-file io/log.ts:4",
      "log-file io/log.ts:5",
      "log-file io/log.ts:6",
    ]);
  });

  it("scanSources flags a /tmp literal and console logging in cli-drawer", () => {
    const root = plant({ "bad.ts": 'const p = "/tmp/x";\nconsole.log(p);\n' });
    expect(scanSources(root).map((v) => v.rule).sort()).toEqual(["console", "tmp-literal"]);
  });
});

describe("static script text only in mac/scripts.ts (R27.2, R27.3)", () => {
  it("flags ${, a substituted template and + in mac/scripts.ts", () => {
    const src = plantSrc({
      "mac/scripts.ts": [
        "export const A = `function run(argv) { return '${x}'; }`;",
        'export const B = "function run(argv) {" + tail;',
        'export const C = ["function run(argv) {", "}"].join("\\n");',
        "// a comment may say ${ without a hit",
      ].join("\n"),
    });
    expect(where(scanScriptText(src))).toEqual([
      "script-interpolation mac/scripts.ts:1",
      "script-interpolation mac/scripts.ts:1",
      "script-interpolation mac/scripts.ts:2",
    ]);
  });

  it("flags script text built in any other file", () => {
    const src = plantSrc({
      "mac/terminal-port.ts": [
        'const s = "function run(argv) { return 1; }";',
        "const t = `Application('com.apple.Terminal').doScript(${cmd})`;",
        'const ok = ["-l", "JavaScript", "-e", OPEN_WINDOW.terminal, cmd];',
        "// Application('System Events') is addressed by CHOOSE_FOLDER",
      ].join("\n"),
    });
    expect(where(scanScriptText(src))).toEqual([
      "script-builder mac/terminal-port.ts:1",
      "script-builder mac/terminal-port.ts:2",
    ]);
  });

  it("flags keystroke( and keyCode( everywhere except inside SEND_FIXED and SEND_INTERRUPT in mac/scripts.ts", () => {
    const src = plantSrc({
      "mac/scripts.ts": [
        "export const SEND_FIXED = {",
        '  iterm2: ["se.keystroke(argv[2]);", "se.keyCode(36);"].join("\\n"),',
        "};",
        'export const S = ["se.keystroke(argv[0]);", "se.keyCode(36);"].join("\\n");',
        "export const SEND_INTERRUPT = {",
        "  iterm2: [\"se.keyCode(8, { using: 'control down' });\"].join(\"\\n\"),",
        "};",
      ].join("\n"),
      "mac/other.ts": "// keystroke( in a comment is fine\nconst k = se.keyCode(36);\n",
      "mac/send.ts": 'const SEND_FIXED = "se.keystroke(x)";\n',
    });
    expect(where(scanKeystrokes(src))).toEqual([
      "keystroke mac/other.ts:2",
      "keystroke mac/scripts.ts:4",
      "keystroke mac/send.ts:1",
    ]);
  });

  it("the real SEND_FIXED and SEND_INTERRUPT hold the keystroke calls and no other constant does", () => {
    for (const app of ["iterm2", "terminal"] as const) {
      expect(SEND_FIXED[app]).toMatch(/\bkeystroke\(/);
      expect(SEND_FIXED[app].match(/\bkeyCode\(/g)).toHaveLength(1);
      // One Ctrl+C, no text and no Enter (R32.9).
      expect(SEND_INTERRUPT[app]).not.toMatch(/\bkeystroke\s*\(/);
      expect(SEND_INTERRUPT[app].match(/\bkeyCode\s*\(/g)).toHaveLength(1);
      expect(SEND_INTERRUPT[app]).toContain("se.keyCode(8, { using: 'control down' });");
      expect(SEND_INTERRUPT[app]).not.toContain("keyCode(36)");
      expect(SEND_INTERRUPT[app]).not.toContain("${");
      for (const other of [FRONT_TAB, LIST_TTYS, FOCUS_TTY, OPEN_WINDOW]) {
        expect(other[app]).not.toMatch(/\bkeystroke\s*\(|\bkeyCode\s*\(/);
      }
    }
    expect(CHOOSE_FOLDER).not.toMatch(/\bkeystroke\s*\(|\bkeyCode\s*\(/);
  });
});

describe("scanCliReferences over packages/core/src (R1.3)", () => {
  it("flags a CLI reference planted in core", () => {
    const root = plant({ "cli.ts": 'export const bin = "kiro-cli";\nexport function approveTool(): void {}\n' }, "core");
    expect(scanCliReferences(root).map((v) => `${v.rule}:${v.line}`)).toEqual(["kiro-cli:1", "approval:2"]);
  });
});
