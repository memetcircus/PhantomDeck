/**
 * Redacting log helpers of the Kiro CLI drawer (R28).
 *
 * - Everything goes through the injected core `Logger` (the Stream Deck
 *   logger in the plugin). Nothing is written to a file (R28.1).
 * - Session titles, folders and Session_Ids reach the logger only at debug
 *   (R28.3). At info, warn and error they are dropped.
 * - Only those three facts are ever passed on. A Lease `token`, `instanceId`,
 *   `hostId`, prompt text or `messages.jsonl` content has no field here, and
 *   any extra key on the facts object is dropped at every level (R28.2).
 * - A typed Fixed_Command is logged only by its name (R28.4).
 */
import type { Logger } from "@phantomdeck/core";

/** The session facts that may appear in a debug line. */
export interface CliSessionFacts {
  readonly sessionId?: string;
  readonly title?: string;
  readonly folder?: string;
}

/** Names of the Fixed_Commands the deck types (R28.4). */
export type FixedCommandName = "voice" | "compact" | "tangent" | "model" | "enter";

const COMMAND_NAMES: ReadonlySet<string> = new Set<FixedCommandName>(["voice", "compact", "tangent", "model", "enter"]);

/** The name of a command, or `unknown` for anything that is not a Fixed_Command name. */
export function commandName(command: { readonly name: string }): FixedCommandName | "unknown" {
  return COMMAND_NAMES.has(command.name) ? (command.name as FixedCommandName) : "unknown";
}

/** Copy only `sessionId`, `title` and `folder` that are strings. */
export function pickSessionFacts(facts: CliSessionFacts | undefined): CliSessionFacts | undefined {
  if (facts === undefined || facts === null || typeof facts !== "object") return undefined;
  const out: { sessionId?: string; title?: string; folder?: string } = {};
  if (typeof facts.sessionId === "string") out.sessionId = facts.sessionId;
  if (typeof facts.title === "string") out.title = facts.title;
  if (typeof facts.folder === "string") out.folder = facts.folder;
  return Object.keys(out).length > 0 ? out : undefined;
}

export type CliLogLevel = "debug" | "info" | "warn" | "error";

export interface CliLog {
  /** `event` is a fixed text. Facts are logged. */
  debug(event: string, facts?: CliSessionFacts): void;
  /** `event` is a fixed text. Facts are dropped. */
  info(event: string, facts?: CliSessionFacts): void;
  warn(event: string, facts?: CliSessionFacts): void;
  error(event: string, facts?: CliSessionFacts): void;
  /** Log a typed command by name only, for example `cli command sent: model`. */
  command(event: string, command: { readonly name: string }, level?: CliLogLevel, facts?: CliSessionFacts): void;
}

/** Wrap a core `Logger` in the redacting helpers. */
export function createCliLog(logger: Logger): CliLog {
  const write = (level: CliLogLevel, message: string, facts: CliSessionFacts | undefined): void => {
    const kept = level === "debug" ? pickSessionFacts(facts) : undefined;
    if (kept === undefined) logger[level](message);
    else logger[level](message, kept);
  };
  return {
    debug: (event, facts) => write("debug", event, facts),
    info: (event, facts) => write("info", event, facts),
    warn: (event, facts) => write("warn", event, facts),
    error: (event, facts) => write("error", event, facts),
    command: (event, command, level = "info", facts) => write(level, `${event}: ${commandName(command)}`, facts),
  };
}
