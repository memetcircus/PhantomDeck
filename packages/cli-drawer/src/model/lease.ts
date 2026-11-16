/**
 * Lease parsing (R3). Pure, no I/O.
 *
 * A Lease is `~/.kiro/session-leases/<Session_Id>.lease`, a JSON object. Only
 * `clientName`, `pid` and `parentPid` are read (R3.5). `token`, `instanceId`
 * and `hostId` are never copied into any object, so they cannot reach a log
 * or a snapshot (R28.2).
 */
import { LEASE_MAX_BYTES as CORE_LEASE_MAX_BYTES } from "@phantomdeck/core";
import { isSessionId } from "./ids";

/** Lease size cap in bytes (design constants, R3.3). Same as core. */
export const LEASE_MAX_BYTES: number = CORE_LEASE_MAX_BYTES;

export const LEASE_SUFFIX = ".lease";

const CLI_CLIENT = "kiro-cli";

/** A CLI_Lease with only the fields the package uses. */
export interface LiveLease {
  readonly sessionId: string;
  readonly pid: number;
  readonly parentPid: number | null;
}

/** The Session_Id of a lease file name, or null when the name is not `<Session_Id>.lease` (R3.4). */
export function leaseSessionId(name: string): string | null {
  if (typeof name !== "string" || !name.endsWith(LEASE_SUFFIX)) return null;
  const stem = name.slice(0, -LEASE_SUFFIX.length);
  return isSessionId(stem) ? stem : null;
}

function isPositivePid(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/**
 * Parse one lease file. Returns a `LiveLease` only for a valid name, text of
 * at most `LEASE_MAX_BYTES` bytes that parses to a JSON object with
 * `clientName` equal to `kiro-cli` and a positive safe integer `pid`.
 * Liveness is not checked here.
 */
export function parseLease(name: string, text: string | null): LiveLease | null {
  const sessionId = leaseSessionId(name);
  if (sessionId === null || typeof text !== "string") return null;
  if (new TextEncoder().encode(text).length > LEASE_MAX_BYTES) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.clientName !== CLI_CLIENT) return null;
  const pid = record.pid;
  if (!isPositivePid(pid)) return null;
  const parentPid = isPositivePid(record.parentPid) ? record.parentPid : null;
  return { sessionId, pid, parentPid };
}
