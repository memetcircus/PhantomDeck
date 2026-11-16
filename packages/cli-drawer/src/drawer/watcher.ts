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
 * - Publishes a `CliSnapshot` to its subscribers when it changes, together
 *   with the Session_Ids of Live_CLI_Sessions that ended.
 * - Dispatches nothing to the core store (R24.1, R24.3). A Tangent_Child gets
 *   no card (R7.11).
 *
 * Until task 7.6 every `LiveSession.state` is `idle` and `children` carry no
 * log state. Until task 9.4 `past` is empty.
 */
import type { PollTimer } from "@phantomdeck/core";
import { join } from "node:path";
import type { CliFs } from "../io/cli-fs";
import type { LeaseReader } from "../io/lease-reader";
import type { ProcessResolver } from "../io/process-resolver";
import type { SessionJsonFacts, SessionJsonReader } from "../io/session-json";
import type { SessionLocator } from "../io/session-locator";
import type { TerminalApp } from "../mac/scripts";
import { createIgnoredTangentReporter, type LeaseFacts, linkGroups, toLeaseFacts } from "../model/groups";
import { type CardState, orderCards } from "../model/order";
import type { CliLog } from "./logging";

export const WATCH_INTERVAL_MS = 2000;
/** Terminal tab list refresh while the drawer is open (design "Drawer refresh interval"). */
export const TAB_LIST_INTERVAL_MS = 10_000;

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
  /** Group Card_State. Always `idle` until task 7.6. */
  readonly state: LiveCardState;
  /** Activity_Time; 0 while the drawer is closed. */
  readonly activityMs: number;
  /** `session.json` facts; null while the drawer is closed (R26.1). */
  readonly title: string | null;
  readonly folder: string | null;
  readonly modelId: string | null;
  /** Tangent_Childs of the group, by Session_Id. Log states arrive in task 7.6. */
  readonly children: readonly { readonly sessionId: string }[];
}

export interface CliSnapshot {
  /** Live_CLI_Sessions only. Card order while the drawer is open, else Session_Id order. */
  readonly live: readonly LiveSession[];
  /** Past sessions arrive with the past scan (task 9.4); empty until then. */
  readonly past: readonly never[];
  readonly waiting: boolean;
}

export interface CliWatcherChange {
  readonly snapshot: CliSnapshot;
  /** Live_CLI_Sessions that were in the previous snapshot and are gone now. */
  readonly ended: readonly string[];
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
  /** Used only for the Activity_Time stats while the drawer is open. */
  fs: CliFs;
  /** Optional until task 2.16. Called only while the drawer is open. */
  listTabs?: ListTabs;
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
  /** One poll; joins the running poll if there is one. Never rejects. */
  poll(): Promise<void>;
}

export const EMPTY_SNAPSHOT: CliSnapshot = Object.freeze({ live: Object.freeze([]), past: Object.freeze([]), waiting: false });

export function createCliWatcher(deps: CliWatcherDeps): CliWatcher {
  const { timer, now, leases, locator, sessionJson, processes, fs, listTabs, log } = deps;
  const intervalMs = deps.intervalMs ?? WATCH_INTERVAL_MS;
  const reportIgnored = createIgnoredTangentReporter(log);
  const listeners = new Set<(change: CliWatcherChange) => void>();
  let current: CliSnapshot = EMPTY_SNAPSHOT;
  let currentKey = JSON.stringify(EMPTY_SNAPSHOT);
  let handle: unknown;
  let started = false;
  /** Bumped by `stop()`, so a poll that outlives its loop publishes nothing. */
  let generation = 0;
  let inflight: Promise<void> | null = null;
  let drawerOpen = false;
  let tabs: ReadonlyMap<string, TerminalApp> = new Map();
  let tabsAt: number | null = null;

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
    const key = JSON.stringify(next);
    const nextIds = new Set(next.live.map((s) => s.sessionId));
    const ended = current.live.map((s) => s.sessionId).filter((id) => !nextIds.has(id));
    if (key === currentKey && ended.length === 0) return;
    current = next;
    currentKey = key;
    for (const id of ended) log?.debug("cli session ended", { sessionId: id });
    const change: CliWatcherChange = { snapshot: next, ended };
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

    const sessions: LiveSession[] = [];
    for (const f of parents) {
      const tty = ttys.get(f.sessionId) ?? { tty: null, ambiguous: false };
      const json = open ? (jsons.get(f.sessionId) ?? null) : null;
      const dir = dirs.get(f.sessionId);
      sessions.push({
        sessionId: f.sessionId,
        pid: f.pid,
        tty: tty.tty,
        ambiguous: tty.ambiguous,
        app: tty.tty === null ? null : (tabs.get(tty.tty) ?? null),
        state: "idle",
        activityMs: open && dir !== undefined ? await activityOf(dir) : 0,
        title: json?.title ?? null,
        folder: json?.folder ?? null,
        modelId: json?.modelId ?? null,
        children: (linked.groups.get(f.sessionId) ?? []).map((sessionId) => ({ sessionId })),
      });
    }
    const live = open
      ? orderCards(sessions.map((s) => ({ sessionId: s.sessionId, state: s.state, timeMs: s.activityMs, s }))).map((c) => c.s)
      : sessions;
    if (gen !== generation) return;
    publish({ live, past: [], waiting: false });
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
      if (!open) tabsAt = null;
      else if (started) tick();
    },
    snapshot: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    poll,
  };
}
