/**
 * Keeps the two session jump keybindings in Kiro's user `keybindings.json` (owner decision 2026-11-25).
 * They run Kiro's own session tab commands with no chat focus condition, so the Sessions approval jump
 * never needs the chat focus key (Cmd+L), which attaches the editor selection as a chip.
 *
 * Same rules as the hook install: it never throws, never creates Kiro's folder, keeps every user entry and
 * comment (it only inserts text before the closing `]`), writes atomically with the file's own mode, writes
 * through a symlink, and leaves the file untouched when it cannot read it or the keys are bound to something else.
 */
import { chmodSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { KIRO_JUMP_KEYBINDINGS } from "@phantomdeck/core";

export const KEYBINDINGS_FILE = "keybindings.json";
const MARK = "// PhantomDeck: session jump keys (Kiro's session tab commands without the chat focus condition).";

export type KeybindingsOutcome = "installed" | "updated" | "unchanged" | "conflict" | "unreadable" | "no-kiro" | "failed";
export type MergeResult = { status: "write"; text: string } | { status: "unchanged" | "conflict" | "unreadable" };

/** Kiro's user settings folder on macOS. */
export function kiroUserDir(home: string): string {
  return path.join(home, "Library", "Application Support", "Kiro", "User");
}

interface Scanned {
  /** The text with comments blanked and trailing commas removed, for JSON.parse. */
  stripped: string;
  /** Index of the closing `]` of the top-level list in the original text. */
  close: number;
  /** The last significant character before that `]`. */
  beforeClose: string;
}

/** Scans a JSONC document whose top level is a list. Undefined when it is not one. */
function scan(text: string): Scanned | undefined {
  const out: string[] = [];
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  if (i === 1) out.push(" ");
  let depth = 0;
  let started = false;
  let close = -1;
  let lastSig = "";
  let beforeClose = "";
  while (i < text.length) {
    const c = text[i]!;
    const d = text[i + 1];
    if (c === "/" && d === "/") {
      let j = text.indexOf("\n", i);
      if (j < 0) j = text.length;
      out.push(" ".repeat(j - i));
      i = j;
      continue;
    }
    if (c === "/" && d === "*") {
      const j = text.indexOf("*/", i + 2);
      if (j < 0) return undefined;
      out.push(text.slice(i, j + 2).replace(/[^\n]/g, " "));
      i = j + 2;
      continue;
    }
    if (/\s/.test(c)) {
      out.push(c);
      i += 1;
      continue;
    }
    if (close >= 0 || (!started && c !== "[")) return undefined;
    started = true;
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') {
        if (text[j] === "\n") return undefined;
        j += text[j] === "\\" ? 2 : 1;
      }
      if (j >= text.length) return undefined;
      out.push(text.slice(i, j + 1));
      lastSig = '"';
      i = j + 1;
      continue;
    }
    if (c === "]" || c === "}") {
      for (let k = out.length - 1; k >= 0; k--) {
        const t = out[k]!;
        if (t.trim() === "") continue;
        if (t === ",") out[k] = " ";
        break;
      }
      depth -= 1;
      if (depth < 0) return undefined;
      if (depth === 0) {
        if (c !== "]") return undefined;
        close = i;
        beforeClose = lastSig;
      }
    } else if (c === "[" || c === "{") {
      depth += 1;
    }
    out.push(c);
    lastSig = c;
    i += 1;
  }
  return close < 0 ? undefined : { stripped: out.join(""), close, beforeClose };
}

/** Parses a JSONC list (comments and trailing commas allowed). Undefined when it is not one. */
export function parseJsonc(text: string): unknown {
  const s = scan(text);
  if (s === undefined) return undefined;
  try {
    return JSON.parse(s.stripped);
  } catch {
    return undefined;
  }
}

const ALIASES: Record<string, string> = { option: "alt", opt: "alt", control: "ctrl", command: "cmd", meta: "cmd" };
function normalizeKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((chord) => chord.split("+").map((p) => ALIASES[p] ?? p).sort().join("+"))
    .join(" ");
}

function freshFile(): string {
  return `${MARK}\n[\n${KIRO_JUMP_KEYBINDINGS.map((b) => `  ${JSON.stringify(b)}`).join(",\n")}\n]\n`;
}

/** Adds the missing jump bindings to the text of `keybindings.json` (null when the file does not exist). */
export function mergeJumpKeybindings(text: string | null): MergeResult {
  if (text === null || text.trim() === "") return { status: "write", text: freshFile() };
  const s = scan(text);
  if (s === undefined) return { status: "unreadable" };
  let list: unknown;
  try {
    list = JSON.parse(s.stripped);
  } catch {
    return { status: "unreadable" };
  }
  if (!Array.isArray(list)) return { status: "unreadable" };
  const missing: Array<{ key: string; command: string }> = [];
  for (const binding of KIRO_JUMP_KEYBINDINGS) {
    const key = normalizeKey(binding.key);
    const same = list.filter(
      (e): e is Record<string, unknown> =>
        typeof e === "object" && e !== null && typeof (e as { key?: unknown }).key === "string" && normalizeKey((e as { key: string }).key) === key,
    );
    const isOurs = (e: Record<string, unknown>): boolean => e.command === binding.command && e.when === undefined && e.args === undefined;
    if (same.some((e) => !isOurs(e))) return { status: "conflict" };
    if (!same.some(isOurs)) missing.push({ key: binding.key, command: binding.command });
  }
  if (missing.length === 0) return { status: "unchanged" };
  const comma = s.beforeClose === "[" || s.beforeClose === "," ? "" : ",";
  const insert = `${comma}\n  ${MARK}\n${missing.map((b) => `  ${JSON.stringify(b)}`).join(",\n")}\n`;
  return { status: "write", text: text.slice(0, s.close) + insert + text.slice(s.close) };
}

export interface KeybindingsOptions {
  home: string;
  logger: { info(msg: string): void; warn(msg: string): void };
}

/** Installs or updates the jump bindings. Never throws. */
export function ensureJumpKeybindings(opts: KeybindingsOptions): KeybindingsOutcome {
  const { logger } = opts;
  try {
    const dir = kiroUserDir(opts.home);
    try {
      if (!statSync(dir).isDirectory()) throw new Error("not a folder");
    } catch {
      logger.info("Kiro user folder not found; session jump keys not installed");
      return "no-kiro";
    }
    const file = path.join(dir, KEYBINDINGS_FILE);
    let target = file;
    let existing: string | null = null;
    let present = true;
    try {
      lstatSync(file);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      present = false;
    }
    if (present) {
      try {
        target = realpathSync(file);
        existing = readFileSync(target, "utf8");
      } catch {
        logger.warn("Kiro keybindings.json could not be read; left unchanged, session jump keys not installed");
        return "unreadable";
      }
    }
    const merged = mergeJumpKeybindings(existing);
    if (merged.status === "unchanged") {
      logger.info("Kiro session jump keys unchanged");
      return "unchanged";
    }
    if (merged.status === "conflict") {
      logger.warn("Kiro keybindings bind ctrl+alt+cmd+left/right to something else; left unchanged, session jump keys not installed");
      return "conflict";
    }
    if (merged.status !== "write") {
      logger.warn("Kiro keybindings.json is not a list PhantomDeck can read; left unchanged, session jump keys not installed");
      return "unreadable";
    }
    const mode = existing === null ? 0o644 : statSync(target).mode & 0o777;
    const tmp = `${target}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, merged.text, { encoding: "utf8", mode });
      chmodSync(tmp, mode);
      renameSync(tmp, target);
    } catch (err) {
      rmSync(tmp, { force: true });
      throw err;
    }
    const outcome = existing === null ? "installed" : "updated";
    logger.info(`Kiro session jump keys ${outcome}`);
    return outcome;
  } catch {
    logger.warn("Could not install the Kiro session jump keys");
    return "failed";
  }
}
