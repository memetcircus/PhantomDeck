import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  CHAT_FOCUS_VALUES,
  DEFAULTS,
  DEFAULT_THRESHOLDS,
  SHIPPED_PHASE,
  type PhantomDeckConfig,
  type Thresholds,
} from "./defaults";

export interface LoadedConfig {
  config: PhantomDeckConfig;
  /** Field names that were invalid and fell back (for example "thresholds.ctxOnfire"). */
  fellBack: string[];
}

export function defaultConfigPath(): string {
  return join(homedir(), ".config", "phantomdeck", "config.json");
}

/** Whether a Stream Deck key shipped in the given phase is available. */
export function isPhaseShipped(availableFrom: number): boolean {
  return availableFrom <= SHIPPED_PHASE;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isPort = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 65535;

const isPositiveInt = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v > 0;

const isPercent = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100;

const isNonEmptyString = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

function defaultsOnly(): PhantomDeckConfig {
  return { ...DEFAULTS, thresholds: { ...DEFAULT_THRESHOLDS } };
}

/**
 * Reads the config file and validates each field on its own. An invalid field
 * falls back to its default and is listed in `fellBack`. Unknown fields are
 * ignored. A missing file gives the defaults with nothing reported. An
 * unreadable or non-object file gives the defaults and reports "file".
 * Never writes the file and never throws.
 */
export function loadConfig(path: string = defaultConfigPath()): LoadedConfig {
  const config = defaultsOnly();
  const fellBack: string[] = [];

  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") fellBack.push("file");
    return { config, fellBack };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { config, fellBack: ["file"] };
  }
  if (!isPlainObject(raw)) return { config, fellBack: ["file"] };

  const present = (key: string) => Object.prototype.hasOwnProperty.call(raw, key);

  const numeric = (
    key: "httpPort" | "wsPort" | "receiverPort" | "sceneFrameIntervalMs" | "workTimeoutMs",
    ok: (v: unknown) => v is number,
  ) => {
    if (!present(key)) return;
    const v = raw[key];
    if (ok(v)) config[key] = v;
    else fellBack.push(key);
  };
  numeric("httpPort", isPort);
  numeric("wsPort", isPort);
  numeric("receiverPort", isPort);
  numeric("sceneFrameIntervalMs", isPositiveInt);
  numeric("workTimeoutMs", isPositiveInt);

  for (const key of ["receiverToken", "dictationShortcut"] as const) {
    if (!present(key)) continue;
    const v = raw[key];
    if (isNonEmptyString(v)) config[key] = v;
    else fellBack.push(key);
  }

  if (present("chatFocus")) {
    const v = raw.chatFocus;
    const match = CHAT_FOCUS_VALUES.find((c) => c === v);
    if (match) config.chatFocus = match;
    else fellBack.push("chatFocus");
  }

  if (present("thresholds")) {
    const t = raw.thresholds;
    if (!isPlainObject(t)) {
      fellBack.push("thresholds");
    } else {
      const check: Record<keyof Thresholds, (v: unknown) => v is number> = {
        ctxWorried: isPercent,
        ctxOnfire: isPercent,
        mediaWorried: isPositiveInt,
        mediaOnfire: isPositiveInt,
      };
      for (const name of Object.keys(check) as (keyof Thresholds)[]) {
        if (!Object.prototype.hasOwnProperty.call(t, name)) continue;
        const v = t[name];
        if (check[name](v)) config.thresholds[name] = v;
        else fellBack.push(`thresholds.${name}`);
      }
    }
  }

  return { config, fellBack };
}
