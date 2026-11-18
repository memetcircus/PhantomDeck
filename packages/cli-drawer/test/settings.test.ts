import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CliLog } from "../src/drawer/logging";
import { createSettingsStore, DEFAULT_SETTINGS, settingsPath, type SettingsFs } from "../src/io/settings";
import { chooseTerminal, chooseTerminalFor } from "../src/model/terminal-choice";

let fixture: string | undefined;
afterEach(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true });
  fixture = undefined;
});

/** A real settings path under a fresh temp home. */
function tempPath(): string {
  fixture = mkdtempSync(join(tmpdir(), "pd-cli-settings-"));
  return settingsPath(fixture);
}

function plantFile(path: string, body: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
}

/** A `CliLog` that records every line with its arguments. */
function recordingLog(): { log: CliLog; lines: string[] } {
  const lines: string[] = [];
  const rec = (level: string) => (event: string, facts?: unknown) =>
    lines.push(`${level} ${event}${facts === undefined ? "" : " " + JSON.stringify(facts)}`);
  const log: CliLog = {
    debug: rec("debug"),
    info: rec("info"),
    warn: rec("warn"),
    error: rec("error"),
    command: (event, command) => lines.push(`command ${event} ${command.name}`),
  };
  return { log, lines };
}

/** The real `node:fs/promises`, with each call recorded. */
function spyFs(): { fs: SettingsFs; calls: string[] } {
  const calls: string[] = [];
  const fs: SettingsFs = {
    readFile: (p) => readFile(p),
    writeFile: (p, d, o) => {
      calls.push(`write ${p} ${o.mode.toString(8)} ${o.flag}`);
      return writeFile(p, d, o);
    },
    rename: (a, b) => {
      calls.push(`rename ${a} ${b}`);
      return rename(a, b);
    },
    unlink: (p) => unlink(p),
    mkdir: (p, o) => mkdir(p, o),
  };
  return { fs, calls };
}

describe("settings load", () => {
  it("a missing file gives the defaults with no warning", async () => {
    const { log, lines } = recordingLog();
    const store = createSettingsStore({ log, path: tempPath() });
    expect(await store.load()).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toEqual({ preferredTerminal: "iterm2", resumeIdForm: "session-id" });
    expect(lines).toEqual([]);
  });

  it("reads valid fields", async () => {
    const path = tempPath();
    plantFile(path, JSON.stringify({ preferredTerminal: "terminal", lastFolder: "/Users/me/p", resumeIdForm: "uuid" }));
    const { log, lines } = recordingLog();
    expect(await createSettingsStore({ log, path }).load()).toEqual({ preferredTerminal: "terminal", resumeIdForm: "uuid", lastFolder: "/Users/me/p" });
    expect(lines).toEqual([]);
  });

  it("each invalid field falls back alone, with one warning naming only the field", async () => {
    const secretTerm = "warp-SECRET-1";
    const secretFolder = "relative/SECRET-2";
    const path = tempPath();

    plantFile(path, JSON.stringify({ preferredTerminal: secretTerm, lastFolder: "/Users/me/ok" }));
    let rec = recordingLog();
    expect(await createSettingsStore({ log: rec.log, path }).load()).toEqual({ preferredTerminal: "iterm2", resumeIdForm: "session-id", lastFolder: "/Users/me/ok" });
    expect(rec.lines).toEqual(["warn cli settings field preferredTerminal is invalid, using its default"]);

    for (const bad of [secretFolder, "/a\nSECRET-3", "/" + "x".repeat(1024), 42]) {
      plantFile(path, JSON.stringify({ preferredTerminal: "terminal", lastFolder: bad }));
      rec = recordingLog();
      expect(await createSettingsStore({ log: rec.log, path }).load()).toEqual({ preferredTerminal: "terminal", resumeIdForm: "session-id" });
      expect(rec.lines).toEqual(["warn cli settings field lastFolder is invalid, using its default"]);
      expect(rec.lines.join("\n")).not.toContain("SECRET");
    }
  });

  it("a malformed, non-object or oversized file gives the defaults with one warning and no throw", async () => {
    const path = tempPath();
    for (const body of ["{not json SECRET", "[1,2]", "null", '"x"', JSON.stringify({ lastFolder: "/" + "a".repeat(70_000) })]) {
      plantFile(path, body);
      const { log, lines } = recordingLog();
      expect(await createSettingsStore({ log, path }).load()).toEqual(DEFAULT_SETTINGS);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(/^warn cli settings file ignored/);
      expect(lines[0]).not.toContain("SECRET");
    }
  });

  it("reads resumeIdForm and pastSessionsFolder; each invalid one falls back alone with a value-free warning", async () => {
    const path = tempPath();
    plantFile(path, JSON.stringify({ resumeIdForm: "uuid", pastSessionsFolder: "/Users/me/work" }));
    let rec = recordingLog();
    expect(await createSettingsStore({ log: rec.log, path }).load()).toEqual({
      preferredTerminal: "iterm2",
      resumeIdForm: "uuid",
      pastSessionsFolder: "/Users/me/work",
    });
    expect(rec.lines).toEqual([]);

    plantFile(path, JSON.stringify({ resumeIdForm: "SECRET-form", pastSessionsFolder: "/Users/me/work" }));
    rec = recordingLog();
    expect(await createSettingsStore({ log: rec.log, path }).load()).toEqual({
      preferredTerminal: "iterm2",
      resumeIdForm: "session-id",
      pastSessionsFolder: "/Users/me/work",
    });
    expect(rec.lines).toEqual(["warn cli settings field resumeIdForm is invalid, using its default"]);

    for (const bad of ["rel/SECRET", "/a\nSECRET", 7]) {
      plantFile(path, JSON.stringify({ resumeIdForm: "uuid", pastSessionsFolder: bad }));
      rec = recordingLog();
      expect(await createSettingsStore({ log: rec.log, path }).load()).toEqual({ preferredTerminal: "iterm2", resumeIdForm: "uuid" });
      expect(rec.lines).toEqual(["warn cli settings field pastSessionsFolder is invalid, using its default"]);
      expect(rec.lines.join("\n")).not.toContain("SECRET");
    }
  });

  it("does not repeat the same warnings on the next load", async () => {
    const path = tempPath();
    plantFile(path, JSON.stringify({ resumeIdForm: "nope" }));
    const rec = recordingLog();
    const store = createSettingsStore({ log: rec.log, path });
    await store.load();
    await store.load();
    expect(rec.lines).toHaveLength(1);
    plantFile(path, JSON.stringify({ resumeIdForm: "nope", preferredTerminal: "x" }));
    await store.load();
    expect(rec.lines).toHaveLength(3);
  });

  it("a path that is a directory is ignored without a throw", async () => {
    const path = tempPath();
    mkdirSync(path, { recursive: true });
    const { log, lines } = recordingLog();
    expect(await createSettingsStore({ log, path }).load()).toEqual(DEFAULT_SETTINGS);
    expect(lines).toHaveLength(1);
  });
});

describe("settings save", () => {
  it("writes mode 0600 through a temp file in the same directory, then renames", async () => {
    const path = tempPath();
    const { fs, calls } = spyFs();
    const store = createSettingsStore({ log: recordingLog().log, path, fs });
    await store.load();
    expect(await store.saveLastFolder("/Users/me/proj")).toBe(true);

    expect(calls).toHaveLength(2);
    const [write, ren] = calls as [string, string];
    const temp = write.split(" ")[1]!;
    expect(dirname(temp)).toBe(dirname(path));
    expect(temp).not.toBe(path);
    expect(write).toBe(`write ${temp} 600 wx`);
    expect(ren).toBe(`rename ${temp} ${path}`);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ lastFolder: "/Users/me/proj" });
    expect(readdirSync(dirname(path))).toEqual(["cli.json"]);
    expect(store.current()).toEqual({ preferredTerminal: "iterm2", resumeIdForm: "session-id", lastFolder: "/Users/me/proj" });
  });

  it("writes only when lastFolder changes, and keeps other keys", async () => {
    const path = tempPath();
    plantFile(path, JSON.stringify({ preferredTerminal: "terminal", lastFolder: "/a", pastSessionsFolder: "/w" }));
    const { fs, calls } = spyFs();
    const store = createSettingsStore({ log: recordingLog().log, path, fs });
    await store.load();
    expect(await store.saveLastFolder("/a")).toBe(false);
    expect(calls).toEqual([]);
    expect(await store.saveLastFolder("/b")).toBe(true);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ preferredTerminal: "terminal", lastFolder: "/b", pastSessionsFolder: "/w" });
  });

  it("refuses an invalid folder and never overwrites a malformed file", async () => {
    const path = tempPath();
    const { fs, calls } = spyFs();
    const { log, lines } = recordingLog();
    const store = createSettingsStore({ log, path, fs });
    expect(await store.saveLastFolder("rel/SECRET")).toBe(false);
    plantFile(path, "{broken");
    expect(await store.saveLastFolder("/ok")).toBe(false);
    expect(readFileSync(path, "utf8")).toBe("{broken");
    expect(calls).toEqual([]);
    expect(lines.join("\n")).not.toContain("SECRET");
  });
});

describe("chooseTerminal (R14)", () => {
  const both = { iterm2: true, terminal: true };
  it("iterm2 when preferred and installed", () => {
    expect(chooseTerminal("iterm2", both)).toBe("iterm2");
  });
  it("terminal when preferred", () => {
    expect(chooseTerminal("terminal", both)).toBe("terminal");
  });
  it("terminal when iTerm2 is missing (R14.2)", () => {
    expect(chooseTerminal("iterm2", { iterm2: false, terminal: true })).toBe("terminal");
  });
  it("an unknown value takes the default iterm2 path (R14.3)", () => {
    expect(chooseTerminal("warp", both)).toBe("iterm2");
    expect(chooseTerminal(undefined, { iterm2: false, terminal: true })).toBe("terminal");
  });
  it("the other app when the preferred one is missing, none when neither is installed", () => {
    expect(chooseTerminal("terminal", { iterm2: true, terminal: false })).toBe("iterm2");
    expect(chooseTerminal("iterm2", { iterm2: false, terminal: false })).toBe("none");
  });
  it("chooseTerminalFor reads TerminalPort.installed for both apps", async () => {
    const asked: string[] = [];
    const port = {
      installed: async (app: "iterm2" | "terminal") => {
        asked.push(app);
        return app === "terminal";
      },
    };
    expect(await chooseTerminalFor(port, "iterm2")).toBe("terminal");
    expect(asked.sort()).toEqual(["iterm2", "terminal"]);
  });
});
