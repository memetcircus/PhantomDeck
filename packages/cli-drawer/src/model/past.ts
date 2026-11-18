/**
 * Past-session classification (R5.2 to R5.4, R5.7, R7.11; design
 * "PastScanner"). Pure, no I/O.
 *
 * `classifySessionJson` returns an entry only if the text is at most
 * `maxBytes`, parses to an object, has `_meta.kiro.executionTarget` as an
 * object (the CLI marker) and has a string `lastModifiedAt` that `Date.parse`
 * accepts. `status`, `source` and `.lock` files are not inputs (R5.2). A
 * Tangent_Dir has no marker, so it never becomes a past entry (R7.11).
 * Name, time and folder come from `title`, `lastModifiedAt` and
 * `workspacePaths[0]` (R5.3).
 */
import { parseSessionJson, SESSION_JSON_MAX_BYTES } from "../io/session-json";

/** One Past_CLI_Session (design "Data Models"). */
export interface PastEntry {
  readonly sessionId: string;
  /** `title`, or the empty string when it is missing; the card falls back to the folder name. */
  readonly title: string;
  /** `workspacePaths[0]`, or null. Validated again at press time (R13.3). */
  readonly folder: string | null;
  /** `Date.parse(lastModifiedAt)`. */
  readonly lastModifiedMs: number;
  /** Absolute Session_Dir. */
  readonly dir: string;
}

export type PastFacts = Omit<PastEntry, "sessionId" | "dir">;

export function classifySessionJson(text: string, maxBytes: number = SESSION_JSON_MAX_BYTES): PastFacts | null {
  const facts = parseSessionJson(text, Math.min(maxBytes, SESSION_JSON_MAX_BYTES));
  if (facts === null || !facts.hasMarker || facts.lastModifiedAt === null) return null;
  const lastModifiedMs = Date.parse(facts.lastModifiedAt);
  if (!Number.isFinite(lastModifiedMs)) return null;
  return { title: facts.title ?? "", folder: facts.folder, lastModifiedMs };
}

/** Workspace filter (R5.7): with a filter folder set, only entries of exactly that folder pass. */
export function passesPastFilter(entry: Pick<PastEntry, "folder">, filter: string | undefined): boolean {
  return filter === undefined || entry.folder === filter;
}

/** Past order (R9.3, R9.4): `lastModifiedAt` newest first, then Session_Id ascending. */
export function comparePast(a: PastEntry, b: PastEntry): number {
  if (a.lastModifiedMs !== b.lastModifiedMs) return a.lastModifiedMs > b.lastModifiedMs ? -1 : 1;
  return a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0;
}
