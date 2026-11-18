import type { CatalogueItem } from "./catalogue";
import { isModelId, isSessionId } from "./ids";
import { shellQuote } from "./quoting";

/**
 * Command lines the CLI package writes into a new terminal window
 * (design "New Session and resume", R15.2, R15.4, R27.5).
 * Pure functions, no I/O. Checking that the folder exists is the caller's job.
 */

/** Longest folder path accepted (design: at most 1024 characters). */
export const MAX_FOLDER_LENGTH = 1024;

/** C0 controls, DEL and C1 controls. A newline would split the command in an interactive shell. */
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f]/;

function isAbsoluteClean(path: unknown, maxLength: number): path is string {
  return (
    typeof path === "string" &&
    path.length <= maxLength &&
    path.startsWith("/") &&
    !CONTROL_CHARACTER.test(path)
  );
}

/** Folder rule of the design: absolute, at most 1024 characters, no control characters. */
export function isAcceptableFolder(folder: unknown): folder is string {
  return isAbsoluteClean(folder, MAX_FOLDER_LENGTH);
}

/**
 * `cd -- <q(folder)> && <q(kiroCliPath)>` (design). Returns null when the
 * folder breaks the folder rule or the executable path is not absolute or
 * holds a control character (R27.9: the resolver returns an absolute path).
 * Both values enter the command only through `shellQuote` (R15.4, R27.5).
 */
export function buildNewSessionCommand(folder: string, kiroCliPath: string): string | null {
  if (!isAcceptableFolder(folder)) return null;
  if (!isAbsoluteClean(kiroCliPath, Number.MAX_SAFE_INTEGER)) return null;
  return `cd -- ${shellQuote(folder)} && ${shellQuote(kiroCliPath)}`;
}

/**
 * The id form `--resume-id` gets (design decision 7, Open Question 13):
 * `session-id` is the `sess_<uuid>` directory name, `uuid` the bare uuid.
 * Check C3 confirms the default.
 */
export type ResumeIdForm = "session-id" | "uuid";
export const RESUME_ID_FORMS: readonly ResumeIdForm[] = ["session-id", "uuid"];
export const DEFAULT_RESUME_ID_FORM: ResumeIdForm = "session-id";

export function isResumeIdForm(value: unknown): value is ResumeIdForm {
  return value === "session-id" || value === "uuid";
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * The id written after `--resume-id` (design "New Session and resume"):
 * the Session_Id itself for `session-id` (it must pass `isSessionId`); for
 * `uuid` the Session_Id without `sess_`, which must be a lower-case uuid.
 * Anything else gives null.
 */
export function toResumeId(sessionId: string, form: ResumeIdForm): string | null {
  if (!isSessionId(sessionId)) return null;
  if (form === "session-id") return sessionId;
  if (form !== "uuid" || !sessionId.startsWith("sess_")) return null;
  const bare = sessionId.slice("sess_".length);
  return UUID.test(bare) ? bare : null;
}

/**
 * `cd -- <q(folder)> && <q(kiroCliPath)> chat --resume-id <q(resumeId)>`
 * (design, R13.1, R13.2). Null when the folder or executable breaks the rules
 * of `buildNewSessionCommand`, or `toResumeId` refuses the id. Every value
 * enters the command only through `shellQuote` (R27.5).
 */
export function buildResumeCommand(folder: string, kiroCliPath: string, sessionId: string, form: ResumeIdForm): string | null {
  const base = buildNewSessionCommand(folder, kiroCliPath);
  const id = toResumeId(sessionId, form);
  if (base === null || id === null) return null;
  return `${base} chat --resume-id ${shellQuote(id)}`;
}

/**
 * A Model_Id that passed the pattern and the catalogue check (`toModelId`,
 * task 7.2). The brand keeps a raw string out of `/model <id>` (R17.4).
 */
export type ModelId = string & { readonly __brand: "ModelId" };

/**
 * A Model_Id for `/model <id>` (R17.4): `raw` must match the Model_Id pattern
 * and equal the `model_id` of a catalogue item. Anything else gives null.
 */
export function toModelId(raw: unknown, catalogue: readonly CatalogueItem[]): ModelId | null {
  if (!isModelId(raw)) return null;
  return catalogue.some((item) => item.model_id === raw) ? (raw as ModelId) : null;
}
/** The Fixed_Commands, the only things the deck types into a terminal tab (R17.1, R17.2). */
export type FixedCommand =
  | { readonly name: "voice" }
  | { readonly name: "compact" }
  | { readonly name: "tangent" }
  | { readonly name: "model"; readonly id: ModelId }
  | { readonly name: "enter" };

/** What `sendFixed` types: `text` (may be empty), then exactly one Enter (R17.3). */
export interface Keystrokes {
  readonly text: string;
  readonly enter: true;
}

const FIXED_TEXT: Readonly<Record<"voice" | "compact" | "tangent" | "enter", string>> = {
  voice: "/voice",
  compact: "/compact",
  tangent: "/tangent",
  enter: "",
};

/**
 * True for a well-formed Fixed_Command: a known name with no other fields, and
 * for `model` an `id` that passes the Model_Id pattern. A runtime check for
 * values that reached the port through a cast.
 */
export function isFixedCommand(value: unknown): value is FixedCommand {
  if (value === null || typeof value !== "object") return false;
  const keys = Object.keys(value);
  const name = (value as { name?: unknown }).name;
  if (name === "model") {
    return keys.length === 2 && keys.includes("id") && isModelId((value as { id?: unknown }).id);
  }
  return keys.length === 1 && typeof name === "string" && Object.prototype.hasOwnProperty.call(FIXED_TEXT, name);
}

/**
 * `voice` to `/voice`, `compact` to `/compact`, `tangent` to `/tangent`,
 * `model` to `/model <id>` and `enter` to the empty text, each followed by one
 * Enter (design "Fixed commands"). Throws for anything that is not a Fixed_Command.
 */
export function buildKeystrokes(cmd: FixedCommand): Keystrokes {
  if (!isFixedCommand(cmd)) throw new TypeError("not a fixed command");
  if (cmd.name === "model") return { text: `/model ${cmd.id}`, enter: true };
  return { text: FIXED_TEXT[cmd.name], enter: true };
}
