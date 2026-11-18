/**
 * CliWatcher: discovery (R2.1, R7.11, R7.19, R9.7, R24.1, R24.3, R26.1,
 * R26.2, R26.5; design "Watcher loop and resource limits").
 *
 * - Polls every `WATCH_INTERVAL_MS` with the injected timer. One poll at a
 *   time: a tick that finds the previous poll still running is skipped (R26.5).
 * - Closed drawer (R26.1): lease scan with liveness, the cached `session.json`
 *   facts of each CLI_Lease Session_Dir (tangent facts only; no title, folder
 *   or model is used), `linkGroups` to split Live_CLI_Sessions from
 *   Tangent_Childs, and `ps` through the `ProcessResolver` for new
 *   Live_CLI_Session pids only. A Tangent_Child never reaches the resolver
 *   (R7.19), so it cannot mark its parent Ambiguous_TTY.
 * - Open drawer (R26.2): additionally the `session.json` title, folder and
 *   model, the Activity_Time stats and the card order every poll, and the
 *   terminal tab list on open and every `TAB_LIST_INTERVAL_MS`.
 * - Every poll, open or closed (R6.9, R7.16): the `messages.jsonl` of every
 *   Session_Group member (the parent and each linked Tangent_Child) through
 *   one per-path `LogTracker`. An ignored Tangent_Dir is in no group, so its
 *   file is never read (R7.17). The poll awaits all reads, then `retain`s the
 *   member paths, so entries of ended sessions and of children that left
 *   their group are deleted.
 * - `LiveSession.state` and the snapshot `waiting` flag come from
 *   `groupCardState` (R7.13 to R7.15, R23.10); each child carries its own log
 *   state.
 * - Publishes a `CliSnapshot` to its subscribers when it changes, together
 *   with the Session_Ids of Live_CLI_Sessions that ended and whether the
 *   `waiting` flag changed.
 * - Dispatches nothing to the core store (R24.1, R24.3). A Tangent_Child gets
 *   no card (R7.11).
 *
 * - Past cards (task 9.1, owner rule): only while the drawer is open and
 *   only when free Session_Slots remain after the live cards, the
 *   `PastScanner` fills them with the most recently closed CLI sessions, at
 *   most every `PAST_SCAN_INTERVAL_MS`. Between scans the cached list is
 *   reused, without the Session_Ids that have a CLI_Lease now and cut to the
 *   free slots. Every CLI_Lease of the poll (live sessions, Tangent_Childs and
 *   ignored Tangent_Dirs) is excluded from the scan. Closing the drawer drops
 *   the list, and a closed drawer scans nothing (R26.1).
 */
import type { PollTimer } from "@phantomdeck/core";
import { join } from "node:path";
import type { CliFs } from "../io/cli-fs";
import type { LogTracker } from "../io/log-tracker";
import type { LeaseReader } from "../io/lease-reader";
import type { ProcessResolver } from "../io/process-resolver";
import type { SessionJsonFacts, SessionJsonReader } from "../io/session-json";
import type { SessionLocator } from "../io/session-locator";
import type { TerminalApp } from "../mac/scripts";
import { createIgnoredTangentReporter, type LeaseFacts, linkGroups, toLeaseFacts } from "../model/groups";
import { groupCardState } from "../model/card-state";
import { EMPTY_LOG_STATE, type LogState } from "../model/log-records";
import { type CardState, orderCards } from "../model/order";
import type { PastScanner } from "../io/past-scanner";
import { timeBadge } from "../model/badge";
import type { PastEntry } from "../model/past";
import { SESSION_SLOT_COUNT } from "./layout";
import type { CliLog } from "./logging";

export const WATCH_INTERVAL_MS = 2000;
/** Terminal tab list refresh while the drawer is open (design "Drawer refresh interval"). */
export const TAB_LIST_INTERVAL_MS = 10_000;
/** Past-session scan interval while the drawer is open (design "Drawer refresh interval"). */
export const PAST_SCAN_INTERVAL_MS = 10_000;

/** Card_State of a lease-backed card. */
export type LiveCardState = Exclude<CardState, "past">;

/** One Live_CLI_Session and its Session_Group. */
export interface LiveSession {
  readonly sessionId: string;
  readonly pid: number;
  readonly tty: string | null;
  readonly ambiguous: boolean;
  /** Terminal_App whose cached tab list holds `tty`, else null. */
  readonly app: TerminalApp | null;
  /** Group Card_State from `groupCardState` (R7.13 to R7.15). */
  readonly state: LiveCardState;
  /** Activity_Time; 0 while the drawer is closed. */
  readonly activityMs: number;
  /** `session.json` facts; null while the drawer is closed (R26.1). */
  readonly title: string | null;
  readonly folder: string | null;
  readonly modelId: string | null;
  /** `turn_start` records in the session's own log so far (Voice key: a keyboard Enter after a stop). */
  readonly turnStarts?: number;
  /**
   * `timestamp` (ms) of the last `turn_start` in the session's own log; absent
   * when none. With each child's `log.lastTurnStartAt` it feeds the Tangent
   * key's `turnStart` events on every poll (R22.5).
   */
  readonly lastTurnStartAt?: number;
  /** Tangent_Childs of the group with the state of each child's own `messages.jsonl` (R7.9, R7.16). */
  readonly children: readonly { readonly sessionId: string; readonly log: LogState }[];
}

/** One past card: a Past_CLI_Session with its time badge at the poll that built it. */
export interface PastSession extends PastEntry {
  readonly state: "past";
  /** `timeBadge(now - lastModifiedMs)` (R11). */
  readonly badge: string;
}

export interface CliSnapshot {
  /** Live_CLI_Sessions only. Card order while the drawer is open, else Session_Id order. */
  readonly live: readonly LiveSession[];
  /** Past cards after the live cards, newest first; empty while the drawer is closed (R26.1). */
  readonly past: readonly PastSession[];
  /** True while at least one Live_CLI_Session is a Waiting_Session (R23.10). */
  readonly waiting: boolean;
}

export interface CliWatcherChange {
  readonly snapshot: CliSnapshot;
  /** Live_CLI_Sessions that were in the previous snapshot and are gone now. */
  readonly ended: readonly string[];
  /** True when `snapshot.waiting` differs from the previous snapshot's flag. */
  readonly waitingChanged: boolean;
}

/** Tab list port: normalized tty to the Terminal_App that holds it (task 2.16 provides it). */
export type ListTabs = () => Promise<ReadonlyMap<string, TerminalApp>>;

export interface CliWatcherDeps {
  timer: PollTimer;
  now: () => number;
  leases: LeaseReader;
  locator: SessionLocator;
  sessionJson: SessionJsonReader;
  processes: ProcessResolver;
  /** Per-path `messages.jsonl` reader of the Session_Group members. */
  logs: LogTracker;
  /** Used only for the Activity_Time stats while the drawer is open. */
  fs: CliFs;
  /** Optional until task 2.16. Called only while the drawer is open. */
  listTabs?: ListTabs;
  /** Past-session scan (task 9.1). Without it `past` stays empty. Called only while the drawer is open. */
  past?: PastScanner;
  /** The `pastSessionsFolder` setting (R5.7), read before each past scan. Absent: every folder. */
  pastFilter?: () => Promise<string | undefined>;
  log?: CliLog;
  intervalMs?: number;
}

export interface CliWatcher {
  /** Start the poll loop and run the first poll at once. A second call does nothing. */
  start(): void;
  /** Stop the loop. A poll that is still running publishes nothing. */
  stop(): void;
  /** Drawer visibility from the contribution's show and hide hooks. Opening polls at once. */
  setDrawerOpen(open: boolean): void;
  snapshot(): CliSnapshot;
  /** Called on every snapshot change. Returns the unsubscribe function. */
  subscribe(listener: (change: CliWatcherChange) => void): () => void;
  /**
   * Called after every finished poll, changed or not, after the change
   * listeners. The Voice key's REC timeout reads these ticks (R18.5).
   * Returns the unsubscribe function.
   */
  subscribePolls(listener: () => void): () => void;
  /** One poll; joins the running poll if there is one. Never rejects. */
  poll(): Promise<void>;
}

export const EMPTY_SNAPSHOT: CliSnapshot = Object.freeze({ live: Object.freeze([]), past: Object.freeze([]), waiting: false });

/** Snapshot comparison key: a `Set` of open approvals becomes its sorted ids. */
function snapshotKey(s: CliSnapshot): string {
  return JSON.stringify(s, (_k, v: unknown) => (v instanceof Set ? [...(v as Set<string>)].sort() : v));
}

const messagesPath = (dir: string | undefined): string | null => (dir === undefined ? null : join(dir, "messages.jsonl"));

export function createCliWatcher(deps: CliWatcherDeps): CliWatcher {
  const { timer, now, leases, locator, sessionJson, processes, logs, fs, listTabs, log } = deps;
  const pastScanner = deps.past;
  const intervalMs = deps.intervalMs ?? WATCH_INTERVAL_MS;
  const reportIgnored = createIgnoredTangentReporter(log);
  const listeners = new Set<(change: CliWatcherChange) => void>();
  const pollListeners = new Set<() => void>();
  let current: CliSnapshot = EMPTY_SNAPSHOT;
  let currentKey = snapshotKey(EMPTY_SNAPSHOT);
  let handle: unknown;
  let started = false;
  /** Bumped by `stop()`, so a poll that outlives its loop publishes nothing. */
  let generation = 0;
  let inflight: Promise<void> | null = null;
  let drawerOpen = false;
  let tabs: ReadonlyMap<string, TerminalApp> = new Map();
  let tabsAt: number | null = null;
  let pastEntries: readonly PastEntry[] = [];
  let pastAt: number | null = null;

  /** Past cards for the free slots (owner rule): scan at most every 10 s, else reuse the cached list. */
  async function pastCards(liveCount: number, leaseIds: ReadonlySet<string>): Promise<PastSession[]> {
    if (pastScanner === undefined || !drawerOpen) return [];
    const free = SESSION_SLOT_COUNT - liveCount;
    if (free <= 0) return [];
    const t = now();
    if (pastAt === null || t - pastAt >= PAST_SCAN_INTERVAL_MS) {
      pastAt = t;
      let filter: string | undefined;
      try {
        filter = await deps.pastFilter?.();
      } catch {
        filter = undefined;
      }
      pastEntries = await pastScanner.scan(free, leaseIds, filter);
    }
    const at = now();
    return pastEntries
      .filter((e) => !leaseIds.has(e.sessionId))
      .slice(0, free)
      .map((e) => ({ ...e, state: "past" as const, badge: timeBadge(at - e.lastModifiedMs) }));
  }

  async function activityOf(dir: string): Promise<number> {
    let newest = 0;
    for (const path of [dir, join(dir, "session.json"), join(dir, "messages.jsonl")]) {
      try {
        const st = await fs.lstat(path);
        if (Number.isFinite(st.mtimeMs) && st.mtimeMs > newest) newest = st.mtimeMs;
      } catch {
        // A missing file adds nothing.
      }
    }
    return newest;
  }

  async function refreshTabs(): Promise<void> {
    if (listTabs === undefined) return;
    const t = now();
    if (tabsAt !== null && t - tabsAt < TAB_LIST_INTERVAL_MS) return;
    tabsAt = t;
    try {
      tabs = await listTabs();
    } catch {
      log?.debug("cli tab list failed");
    }
  }

  function publish(next: CliSnapshot): void {
    const key = snapshotKey(next);
    const nextIds = new Set(next.live.map((s) => s.sessionId));
    const ended = current.live.map((s) => s.sessionId).filter((id) => !nextIds.has(id));
    if (key === currentKey && ended.length === 0) return;
    const waitingChanged = next.waiting !== current.waiting;
    current = next;
    currentKey = key;
    for (const id of ended) log?.debug("cli session ended", { sessionId: id });
    if (waitingChanged) log?.debug(next.waiting ? "cli waiting on" : "cli waiting off");
    const change: CliWatcherChange = { snapshot: next, ended, waitingChanged };
    for (const listener of [...listeners]) {
      try {
        listener(change);
      } catch {
        log?.warn("cli watcher listener failed");
      }
    }
  }

  async function runPoll(gen: number): Promise<void> {
    const open = drawerOpen;
    const found = await leases.scan();
    const facts: LeaseFacts[] = [];
    const dirs = new Map<string, string>();
    const jsons = new Map<string, SessionJsonFacts | null>();
    for (const lease of found) {
      const dir = await locator.locate(lease.sessionId);
      const json = dir === null ? null : await sessionJson.readSessionJson(dir);
      if (dir !== null) dirs.set(lease.sessionId, dir);
      jsons.set(lease.sessionId, json);
      facts.push(toLeaseFacts(lease, json));
    }
    const linked = linkGroups(facts);
    reportIgnored(linked.ignored);
    // Live_CLI_Sessions only (R7.19): a Tangent_Child shares its parent's pid and tty.
    const parents = facts.filter((f) => linked.groups.has(f.sessionId));
    const ttys = await processes.resolve(parents.map((f) => ({ sessionId: f.sessionId, pid: f.pid })));
    if (open) await refreshTabs();

    // Log state of every Session_Group member, also while the drawer is closed (R6.9, R7.16).
    const members = new Map<string, readonly string[]>();
    const paths = new Set<string>();
    for (const f of parents) {
      const ids = [f.sessionId, ...(linked.groups.get(f.sessionId) ?? [])];
      members.set(f.sessionId, ids);
      for (const id of ids) {
        const path = messagesPath(dirs.get(id));
        if (path !== null) paths.add(path);
      }
    }
    const states = new Map<string, LogState>();
    await Promise.all(
      [...paths].map(async (path) => {
        states.set(path, await logs.read(path));
      }),
    );
    // After every read of this poll has settled (no read can re-add a dropped entry).
    logs.retain(paths);
    const logOf = (id: string): LogState => {
      const path = messagesPath(dirs.get(id));
      return (path === null ? undefined : states.get(path)) ?? EMPTY_LOG_STATE;
    };

    const sessions: LiveSession[] = [];
    for (const f of parents) {
      const ids = members.get(f.sessionId) ?? [f.sessionId];
      const children = ids.slice(1).map((sessionId) => ({ sessionId, log: logOf(sessionId) }));
      const tty = ttys.get(f.sessionId) ?? { tty: null, ambiguous: false };
      const json = open ? (jsons.get(f.sessionId) ?? null) : null;
      const dir = dirs.get(f.sessionId);
      const own = logOf(f.sessionId);
      sessions.push({
        sessionId: f.sessionId,
        pid: f.pid,
        tty: tty.tty,
        ambiguous: tty.ambiguous,
        app: tty.tty === null ? null : (tabs.get(tty.tty) ?? null),
        state: groupCardState([logOf(f.sessionId), ...children.map((c) => c.log)]),
        activityMs: open && dir !== undefined ? await activityOf(dir) : 0,
        title: json?.title ?? null,
        folder: json?.folder ?? null,
        modelId: json?.modelId ?? null,
        turnStarts: own.turnStarts ?? 0,
        ...(own.lastTurnStartAt === undefined ? {} : { lastTurnStartAt: own.lastTurnStartAt }),
        children,
      });
    }
    const live = open
      ? orderCards(sessions.map((s) => ({ sessionId: s.sessionId, state: s.state, timeMs: s.activityMs, s }))).map((c) => c.s)
      : sessions;
    const past = open ? await pastCards(sessions.length, new Set(found.map((l) => l.sessionId))) : [];
    if (gen !== generation) return;
    publish({ live, past: drawerOpen ? past : [], waiting: sessions.some((s) => s.state === "waiting") });
    for (const listener of [...pollListeners]) {
      try {
        listener();
      } catch {
        log?.warn("cli watcher poll listener failed");
      }
    }
  }

  function poll(): Promise<void> {
    if (inflight !== null) return inflight;
    const gen = generation;
    const p = runPoll(gen)
      .catch(() => {
        log?.warn("cli watcher poll failed");
      })
      .finally(() => {
        inflight = null;
      });
    inflight = p;
    return p;
  }

  function tick(): void {
    // Single flight (R26.5): skip the tick while the previous poll runs.
    if (inflight !== null) return;
    void poll();
  }

  return {
    start() {
      if (started) return;
      started = true;
      handle = timer.setInterval(tick, intervalMs);
      tick();
    },
    stop() {
      if (!started) return;
      started = false;
      generation += 1;
      timer.clearInterval(handle);
      handle = undefined;
    },
    setDrawerOpen(open) {
      if (open === drawerOpen) return;
      drawerOpen = open;
      if (!open) {
        tabsAt = null;
        pastAt = null;
        pastEntries = [];
      }
      else if (started) tick();
    },
    snapshot: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribePolls(listener) {
      pollListeners.add(listener);
      return () => {
        pollListeners.delete(listener);
      };
    },
    poll,
  };
}
