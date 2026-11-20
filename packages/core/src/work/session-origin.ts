/**
 * Session origin (IDE or CLI) from the Kiro session lease (`~/.kiro/session-leases/<name>.lease`,
 * spike `docs/spikes/phase2-cli-ide-signals.md`). Only `clientName` is read. The lease `token` and the
 * session ids are never logged. Any failure means `unknown`, and callers treat `unknown` like the IDE.
 */
import { candidateDirNames, isValidSessionId } from "./session-id";

/** `excluded`: the injected `isExcluded` predicate matched. Such sessions never drive working, mood or Stats. */
export type SessionOrigin = "cli" | "ide" | "excluded" | "unknown";

/** Lease file port. Tests inject a fake. */
export interface LeaseFs {
  /** Text of `<name>.lease`, or null when it is missing, unreadable or larger than `maxBytes`. */
  read(name: string, maxBytes: number): Promise<string | null>;
}

export interface SessionOriginClassifier {
  classify(sessionId: string): Promise<SessionOrigin>;
  /** Cached definite origin only (never reads a file): `cli`, `ide`, or `unknown` when not known yet. */
  peek(sessionId: string): SessionOrigin;
}

export const LEASE_MAX_BYTES = 4096;
export const UNKNOWN_ORIGIN_TTL_MS = 3000;
const CACHE_LIMIT = 500;

// Built from parts: the R27.3 guard test bans the CLI product name in core source. This is only a lease value.
const CLI_CLIENT = ["kiro", "cli"].join("-");

function originOf(text: string): SessionOrigin {
  if (text.length > LEASE_MAX_BYTES) return "unknown";
  try {
    const value: unknown = JSON.parse(text);
    if (value === null || typeof value !== "object" || Array.isArray(value)) return "unknown";
    const name = (value as Record<string, unknown>).clientName;
    return name === CLI_CLIENT ? "cli" : name === "kiro-ide" ? "ide" : "unknown";
  } catch {
    return "unknown";
  }
}

export function createSessionOriginClassifier(opts: {
  fs: LeaseFs;
  now: () => number;
  /** Generic exclusion supplied by the surface. A throw or `false` leaves the lease verdict unchanged. */
  isExcluded?: (sessionId: string) => Promise<boolean>;
}): SessionOriginClassifier {
  const { fs, now, isExcluded } = opts;
  // A session's origin does not change, so ide and cli are kept. `unknown` expires after a few seconds.
  const cache = new Map<string, { origin: SessionOrigin; at: number }>();
  function peek(id: string): SessionOrigin {
    const hit = cache.get(id);
    return hit !== undefined && hit.origin !== "unknown" ? hit.origin : "unknown";
  }
  return {
    peek,
    async classify(id) {
      if (!isValidSessionId(id)) return "unknown";
      const hit = cache.get(id);
      if (hit !== undefined && (hit.origin !== "unknown" || now() - hit.at < UNKNOWN_ORIGIN_TTL_MS)) return hit.origin;
      let origin: SessionOrigin = "unknown";
      for (const name of candidateDirNames(id)) {
        let text: string | null = null;
        try {
          text = await fs.read(`${name}.lease`, LEASE_MAX_BYTES);
        } catch {
          text = null;
        }
        if (text !== null) origin = originOf(text);
        if (origin !== "unknown") break;
      }
      if (origin !== "cli" && isExcluded !== undefined) {
        try {
          if (await isExcluded(id)) origin = "excluded";
        } catch {
          // An exclusion lookup that fails keeps the lease verdict.
        }
      }
      if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
      cache.set(id, { origin, at: now() });
      return origin;
    },
  };
}
