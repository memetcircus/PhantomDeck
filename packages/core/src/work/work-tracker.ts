export type SessionId = string;

export const DEFAULT_INACTIVITY_TIMEOUT_MS = 600_000;
export const STOP_SUPPRESSION_MS = 5000;

/**
 * One working session. Sessions are keyed on `session_id` only, so the global and the
 * workspace copy of the same hook event count once. `cwd` is metadata and never a key.
 */
export interface SessionEntry {
  deadline: number;
  /** Workspace the last submit came from, when the hook payload carried one. */
  cwd?: string;
}

export interface WorkState {
  /** Insertion order is refresh order: the last entry was refreshed most recently. */
  sessions: ReadonlyMap<SessionId, SessionEntry>;
  suppressUntil: number;
  lastSubmitted: SessionId | null;
}

export type WorkEvent =
  | { type: "SUBMIT"; id: SessionId; now: number; cwd?: string }
  | { type: "STOP_HOOK"; id: SessionId; now: number }
  | { type: "STOP_KEY"; now: number }
  | { type: "ACTIVITY"; id: SessionId; now: number }
  | { type: "TICK"; now: number };

export interface WorkTrackerOptions {
  inactivityTimeoutMs?: number;
  stopSuppressionMs?: number;
}

export function createWorkState(): WorkState {
  return { sessions: new Map(), suppressUntil: 0, lastSubmitted: null };
}

/**
 * Sets a deadline and moves the session to the end of the refresh order.
 * A new `cwd` replaces the stored one; without one, the stored `cwd` is kept.
 */
function refreshed(
  sessions: ReadonlyMap<SessionId, SessionEntry>,
  id: SessionId,
  deadline: number,
  cwd?: string,
): Map<SessionId, SessionEntry> {
  const keptCwd = cwd ?? sessions.get(id)?.cwd;
  const next = new Map(sessions);
  next.delete(id);
  next.set(id, keptCwd === undefined ? { deadline } : { deadline, cwd: keptCwd });
  return next;
}

/** Pure reducer. Returns a new state and never mutates its input. */
export function reduceWork(
  state: WorkState,
  event: WorkEvent,
  options: WorkTrackerOptions = {},
): WorkState {
  const timeout = options.inactivityTimeoutMs ?? DEFAULT_INACTIVITY_TIMEOUT_MS;
  const suppression = options.stopSuppressionMs ?? STOP_SUPPRESSION_MS;
  switch (event.type) {
    case "SUBMIT": {
      if (event.now < state.suppressUntil) return state;
      return {
        ...state,
        sessions: refreshed(state.sessions, event.id, event.now + timeout, event.cwd),
        lastSubmitted: event.id,
      };
    }
    case "STOP_HOOK": {
      if (!state.sessions.has(event.id)) return state;
      const sessions = new Map(state.sessions);
      sessions.delete(event.id);
      return { ...state, sessions };
    }
    case "STOP_KEY":
      return { ...state, sessions: new Map(), suppressUntil: event.now + suppression };
    case "ACTIVITY": {
      if (!state.sessions.has(event.id)) return state;
      return { ...state, sessions: refreshed(state.sessions, event.id, event.now + timeout) };
    }
    case "TICK": {
      let expired = false;
      const sessions = new Map<SessionId, SessionEntry>();
      for (const [id, entry] of state.sessions) {
        if (entry.deadline <= event.now) expired = true;
        else sessions.set(id, entry);
      }
      return expired ? { ...state, sessions } : state;
    }
  }
}

/** True while any tracked session, from any workspace, is working. */
export function workActive(state: WorkState): boolean {
  return state.sessions.size > 0;
}

/** lastSubmitted if still working, else the most recently refreshed session, else null. */
export function healthSession(state: WorkState): SessionId | null {
  if (state.lastSubmitted !== null && state.sessions.has(state.lastSubmitted)) {
    return state.lastSubmitted;
  }
  let last: SessionId | null = null;
  for (const id of state.sessions.keys()) last = id;
  return last;
}
