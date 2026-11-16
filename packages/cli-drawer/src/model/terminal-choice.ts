/**
 * Preferred_Terminal choice for new windows (design: "Terminal adapters", R14).
 *
 * Owner decision (2026-11-16, answer to the task 1.21 open question): opening
 * a NEW window for New Session or a past-session resume is a user-initiated
 * press and MAY launch the chosen terminal app when it is not running. That
 * is the expected result: a new window opens. Requirement 26.3 ("no AppleScript
 * call to a Terminal_App that is not running") covers background polling, tab
 * listing, focus and sends, not `openWindow`. So the choice below looks only
 * at what is installed, never at what is running.
 *
 * Order: the preferred app if installed, else the other app if installed,
 * else `none` (the caller shows a "no terminal" notification and opens nothing).
 * Any setting other than `iterm2` or `terminal` takes the default `iterm2`
 * path (R14.3; the settings loader logs the one warning).
 */
import type { TerminalApp } from "../mac/scripts";

export const DEFAULT_TERMINAL: TerminalApp = "iterm2";

export type TerminalChoice = TerminalApp | "none";

export interface InstalledTerminals {
  readonly iterm2: boolean;
  readonly terminal: boolean;
}

/** `true` for the two accepted Preferred_Terminal values (R14.1). */
export function isTerminalApp(value: unknown): value is TerminalApp {
  return value === "iterm2" || value === "terminal";
}

/**
 * Pick the Terminal_App for a new window. `setting` is the raw Preferred_Terminal
 * value; `installed` says which bundles exist.
 */
export function chooseTerminal(setting: unknown, installed: InstalledTerminals): TerminalChoice {
  const preferred: TerminalApp = isTerminalApp(setting) ? setting : DEFAULT_TERMINAL;
  const other: TerminalApp = preferred === "iterm2" ? "terminal" : "iterm2";
  if (installed[preferred] === true) return preferred;
  if (installed[other] === true) return other;
  return "none";
}

/** `chooseTerminal` with the installed flags read from `TerminalPort.installed` (task 1.21). */
export async function chooseTerminalFor(
  port: { installed(app: TerminalApp): Promise<boolean> },
  setting: unknown,
): Promise<TerminalChoice> {
  const [iterm2, terminal] = await Promise.all([port.installed("iterm2"), port.installed("terminal")]);
  return chooseTerminal(setting, { iterm2, terminal });
}
