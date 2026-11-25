import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fc from "fast-check";
import { ensureJumpKeybindings, kiroUserDir, mergeJumpKeybindings, parseJsonc } from "../src/kiro-keybindings";

const NEXT = { key: "ctrl+alt+cmd+right", command: "kiroAgent.chat.nextSessionTab" };
const PREV = { key: "ctrl+alt+cmd+left", command: "kiroAgent.chat.previousSessionTab" };
const ours = (text: string) => {
  const parsed = parseJsonc(text) as Array<Record<string, unknown>>;
  return parsed.filter((e) => e.command === NEXT.command || e.command === PREV.command);
};

describe("parseJsonc", () => {
  it("reads comments, trailing commas and strings that look like comments", () => {
    const text = '// head\n[\n  /* block */ { "key": "a", "command": "x//y", "when": "a, ]" }, // tail\n]\n';
    expect(parseJsonc(text)).toEqual([{ key: "a", command: "x//y", when: "a, ]" }]);
  });
  it("returns undefined for broken input", () => {
    expect(parseJsonc("[ { ")).toBeUndefined();
    expect(parseJsonc('[ "unterminated ]')).toBeUndefined();
  });
});

describe("mergeJumpKeybindings", () => {
  it("creates the list when there is no file or it is blank", () => {
    for (const input of [null, "", "  \n"]) {
      const r = mergeJumpKeybindings(input);
      expect(r.status).toBe("write");
      if (r.status === "write") expect(ours(r.text)).toEqual([NEXT, PREV]);
    }
  });
  it("adds the bindings and keeps the user's entries and comments", () => {
    const user = '// my keys\n[\n  { "key": "cmd+k", "command": "foo" } // mine\n]\n';
    const r = mergeJumpKeybindings(user);
    expect(r.status).toBe("write");
    if (r.status !== "write") return;
    expect(r.text).toContain("// my keys");
    expect(r.text).toContain("// mine");
    expect(parseJsonc(r.text)).toEqual([{ key: "cmd+k", command: "foo" }, NEXT, PREV]);
  });
  it("handles an empty list and a trailing comma", () => {
    for (const user of ["[]", '[\n  { "key": "cmd+k", "command": "foo" },\n]']) {
      const r = mergeJumpKeybindings(user);
      expect(r.status).toBe("write");
      if (r.status === "write") expect(ours(r.text)).toEqual([NEXT, PREV]);
    }
  });
  it("adds only the missing binding and reports unchanged when both are there", () => {
    const one = JSON.stringify([NEXT]);
    const r = mergeJumpKeybindings(one);
    expect(r.status).toBe("write");
    if (r.status !== "write") return;
    expect(ours(r.text)).toEqual([NEXT, PREV]);
    expect(mergeJumpKeybindings(r.text)).toEqual({ status: "unchanged" });
  });
  it("treats the same keys in another modifier order as ours", () => {
    const text = JSON.stringify([{ key: "cmd+ctrl+alt+right", command: NEXT.command }, { key: "alt+cmd+ctrl+left", command: PREV.command }]);
    expect(mergeJumpKeybindings(text)).toEqual({ status: "unchanged" });
  });
  it("refuses when the user bound one of the keys to something else or removed the command", () => {
    expect(mergeJumpKeybindings(JSON.stringify([{ key: "ctrl+alt+cmd+right", command: "foo" }]))).toEqual({ status: "conflict" });
    expect(mergeJumpKeybindings(JSON.stringify([{ key: "ctrl+alt+cmd+left", command: `-${PREV.command}` }]))).toEqual({ status: "conflict" });
    expect(mergeJumpKeybindings(JSON.stringify([{ ...NEXT, when: "editorFocus" }]))).toEqual({ status: "conflict" });
  });
  it("refuses a file it cannot read as a list", () => {
    for (const bad of ["{}", "[ {", "nope", '"x"']) expect(mergeJumpKeybindings(bad)).toEqual({ status: "unreadable" });
  });
  it("property: a written result parses, keeps every user entry in order and is then unchanged", () => {
    const entry = fc.record({ key: fc.constantFrom("cmd+k", "cmd+j", "shift+f1"), command: fc.string({ maxLength: 12 }) });
    fc.assert(
      fc.property(fc.array(entry, { maxLength: 6 }), fc.boolean(), fc.boolean(), (entries, comment, trailing) => {
        let body = entries.map((e) => `  ${JSON.stringify(e)}`).join(",\n");
        if (trailing && entries.length > 0) body += ",";
        const text = `${comment ? "// user\n" : ""}[\n${body}\n]\n`;
        const r = mergeJumpKeybindings(text);
        expect(r.status).toBe("write");
        if (r.status !== "write") return;
        expect(parseJsonc(r.text)).toEqual([...entries, NEXT, PREV]);
        expect(mergeJumpKeybindings(r.text)).toEqual({ status: "unchanged" });
      }),
    );
  });
});

describe("ensureJumpKeybindings", () => {
  let home: string;
  let dir: string;
  let file: string;
  const logs: string[] = [];
  const logger = { info: (m: string) => void logs.push(`info ${m}`), warn: (m: string) => void logs.push(`warn ${m}`) };
  const run = () => ensureJumpKeybindings({ home, logger });
  beforeEach(() => {
    home = mkdtempSync(path.join(tmpdir(), "pd-keys-"));
    dir = kiroUserDir(home);
    file = path.join(dir, "keybindings.json");
    logs.length = 0;
  });
  afterEach(() => {
    try { chmodSync(dir, 0o755); } catch { /* absent */ }
    rmSync(home, { recursive: true, force: true });
  });
  it("does nothing when Kiro's user folder does not exist", () => {
    expect(run()).toBe("no-kiro");
    expect(() => statSync(dir)).toThrow();
  });
  it("installs, then reports unchanged, and keeps the file mode", () => {
    mkdirSync(dir, { recursive: true });
    expect(run()).toBe("installed");
    expect(ours(readFileSync(file, "utf8"))).toEqual([NEXT, PREV]);
    chmodSync(file, 0o600);
    expect(run()).toBe("unchanged");
    writeFileSync(file, JSON.stringify([{ key: "cmd+k", command: "foo" }]));
    chmodSync(file, 0o600);
    expect(run()).toBe("updated");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(parseJsonc(readFileSync(file, "utf8"))).toEqual([{ key: "cmd+k", command: "foo" }, NEXT, PREV]);
  });
  it("leaves a conflicting or unreadable file byte for byte", () => {
    mkdirSync(dir, { recursive: true });
    for (const [text, outcome] of [["[ {", "unreadable"], [JSON.stringify([{ key: "ctrl+alt+cmd+right", command: "foo" }]), "conflict"]] as const) {
      writeFileSync(file, text);
      expect(run()).toBe(outcome);
      expect(readFileSync(file, "utf8")).toBe(text);
    }
  });
  it("writes through a symlinked file and keeps the link", () => {
    mkdirSync(dir, { recursive: true });
    const real = path.join(home, "dotfiles-keybindings.json");
    writeFileSync(real, "[]");
    symlinkSync(real, file);
    expect(run()).toBe("updated");
    expect(ours(readFileSync(real, "utf8"))).toEqual([NEXT, PREV]);
    expect(readFileSync(file, "utf8")).toBe(readFileSync(real, "utf8"));
  });
  it("never throws and reports failed when the folder is not writable", () => {
    mkdirSync(dir, { recursive: true });
    chmodSync(dir, 0o500);
    expect(run()).toBe("failed");
    expect(logs.some((l) => l.startsWith("warn"))).toBe(true);
  });
});
