export const MODIFIERS = ["ctrl", "opt", "shift", "cmd"] as const;
export type Modifier = (typeof MODIFIERS)[number];

/** Named keys are sent by key code. Any other key is a single character sent as a keystroke. */
export const NAMED_KEYS = [
  "up",
  "down",
  "left",
  "right",
  "return",
  "escape",
  "tab",
  "space",
  "delete",
  "f1",
  "f2",
  "f3",
  "f4",
  "f5",
  "f6",
  "f7",
  "f8",
  "f9",
  "f10",
  "f11",
  "f12",
] as const;

export interface Shortcut {
  key: string;
  modifiers: Modifier[];
}

export type ShortcutParseResult =
  | { ok: true; shortcut: Shortcut }
  | { ok: false; message: string };

const CHAR_KEY = /^[a-z0-9]$/;
const MODIFIER_ALIASES: Record<string, Modifier> = {
  ctrl: "ctrl",
  control: "ctrl",
  opt: "opt",
  option: "opt",
  alt: "opt",
  shift: "shift",
  cmd: "cmd",
  command: "cmd",
};

function isValidKey(key: string): boolean {
  return CHAR_KEY.test(key) || (NAMED_KEYS as readonly string[]).includes(key);
}

/**
 * Parses text such as "ctrl+opt+d". Case-insensitive, whitespace around parts is ignored.
 * At least one modifier is required. The result has modifiers in canonical order.
 */
export function parseShortcut(text: string): ShortcutParseResult {
  if (typeof text !== "string" || text.trim() === "") {
    return { ok: false, message: "Shortcut is empty." };
  }
  const parts = text.split("+").map((p) => p.trim().toLowerCase());
  if (parts.some((p) => p === "")) {
    return { ok: false, message: `Shortcut "${text}" has an empty part.` };
  }
  const key = parts[parts.length - 1]!;
  const seen = new Set<Modifier>();
  for (const part of parts.slice(0, -1)) {
    const mod = MODIFIER_ALIASES[part];
    if (mod === undefined) {
      return { ok: false, message: `Unknown modifier "${part}" in shortcut "${text}".` };
    }
    if (seen.has(mod)) {
      return { ok: false, message: `Duplicate modifier "${mod}" in shortcut "${text}".` };
    }
    seen.add(mod);
  }
  if (seen.size === 0) {
    return { ok: false, message: `Shortcut "${text}" needs at least one modifier.` };
  }
  if (!isValidKey(key)) {
    return { ok: false, message: `Unknown key "${key}" in shortcut "${text}".` };
  }
  return { ok: true, shortcut: { key, modifiers: MODIFIERS.filter((m) => seen.has(m)) } };
}

/** Formats a shortcut as canonical text. Throws if the shortcut is not valid. */
export function formatShortcut(s: Shortcut): string {
  if (!isValidKey(s.key)) throw new Error(`Invalid shortcut key "${s.key}".`);
  if (s.modifiers.length === 0) throw new Error("Shortcut needs at least one modifier.");
  if (new Set(s.modifiers).size !== s.modifiers.length) throw new Error("Duplicate modifier.");
  const ordered = MODIFIERS.filter((m) => s.modifiers.includes(m));
  return [...ordered, s.key].join("+");
}
