/**
 * CrewPoller (crew-sessions-drawer Requirement 2.4, design "CrewPoller").
 *
 * - `start()` checks `GET /api/status` once. Online, it polls
 *   `GET /api/chat/slots` at once and then every 2.5 s, also while the
 *   Crew_Drawer is closed, so the approval blink works on home and on the
 *   working screen (owner decision 2026-11-19).
 * - Any failure (connection error, 404, 400, old version, auth, bad body)
 *   is Offline. While offline it retries `status()` every 15 s.
 * - It never calls a single-slot GET: the client has no such method.
 * - Each poll builds a `CrewSnapshot` from the pure functions in `model.ts`.
 *   Subscribers get a change only when the snapshot differs, with
 *   `waitingChanged` (the shape the Approval_Pulse reads) and `onlineChanged`.
 * - One timer at a time (`setTimeout` chain), so polls never overlap.
 *   Offline and online are logged once per transition, never per poll.
 */
import type { Logger, PollTimer } from "@phantomdeck/core";
import type { GatewayClient, GatewayFailure } from "./gateway-client";
import { crewAlert, crewCards, type CrewCard, type CrewSnapshot } from "./model";

export const SLOTS_POLL_MS = 2500;
export const STATUS_RETRY_MS = 15_000;
/** After `boost()` the offline status check runs this often, for `STATUS_FAST_WINDOW_MS`. */
export const STATUS_FAST_MS = 2000;
export const STATUS_FAST_WINDOW_MS = 30_000;

export const OFFLINE_SNAPSHOT: CrewSnapshot = Object.freeze({ online: false, cards: Object.freeze([]), waiting: false });

export interface CrewChange {
  readonly snapshot: CrewSnapshot;
  readonly waitingChanged: boolean;
  readonly onlineChanged: boolean;
}

export type CrewListener = (change: CrewChange) => void;

export interface CrewPoller {
  start(): void;
  stop(): void;
  snapshot(): CrewSnapshot;
  subscribe(listener: CrewListener): () => void;
  /** Retry the offline status check every 2 s for 30 s (after the Crew app was launched). No effect online. */
  boost(): void;
}

export interface CrewPollerDeps {
  readonly client: Pick<GatewayClient, "status" | "slots">;
  readonly timer: Pick<PollTimer, "setTimeout" | "clearTimeout">;
  readonly logger: Logger;
  /** Default: `Date.now`. */
  readonly now?: () => number;
}

const sameCards = (a: readonly CrewCard[], b: readonly CrewCard[]): boolean =>
  a.length === b.length && a.every((c, i) => c.slotKey === b[i]!.slotKey && c.name === b[i]!.name && c.state === b[i]!.state && c.activityMs === b[i]!.activityMs);

const sameSnapshot = (a: CrewSnapshot, b: CrewSnapshot): boolean =>
  a.online === b.online && a.waiting === b.waiting && sameCards(a.cards, b.cards);

/** A poller that never starts: the drawer stays Offline (asset build, check-layout, no `kirocrew`). */
export function createOfflinePoller(): CrewPoller {
  return { start: () => {}, stop: () => {}, snapshot: () => OFFLINE_SNAPSHOT, subscribe: () => () => {}, boost: () => {} };
}

export function createCrewPoller(deps: CrewPollerDeps): CrewPoller {
  const { client, timer, logger } = deps;
  const now = deps.now ?? Date.now;
  let fastUntil = 0;
  const listeners = new Set<CrewListener>();
  let snap: CrewSnapshot = OFFLINE_SNAPSHOT;
  let generation = 0;
  let running = false;
  let handle: unknown;
  /** Last logged state; null until the first result after `start`. */
  let logged: "online" | "offline" | null = null;

  const publish = (next: CrewSnapshot): void => {
    if (sameSnapshot(snap, next)) return;
    const prev = snap;
    snap = next;
    const change: CrewChange = {
      snapshot: next,
      waitingChanged: prev.waiting !== next.waiting,
      onlineChanged: prev.online !== next.online,
    };
    for (const listener of [...listeners]) {
      try {
        listener(change);
      } catch {
        // A failing subscriber must not stop the poll loop or the others.
      }
    }
  };

  const schedule = (g: number, run: (g: number) => Promise<void>, ms: number): void => {
    handle = timer.setTimeout(() => {
      handle = undefined;
      if (g === generation) void run(g);
    }, ms);
  };

  const goOffline = (g: number, reason: GatewayFailure): void => {
    if (logged !== "offline") logger.info(`crew offline (${reason})`);
    logged = "offline";
    publish(OFFLINE_SNAPSHOT);
    schedule(g, checkStatus, now() < fastUntil ? STATUS_FAST_MS : STATUS_RETRY_MS);
  };

  async function pollSlots(g: number): Promise<void> {
    let result: Awaited<ReturnType<GatewayClient["slots"]>>;
    try {
      result = await client.slots();
    } catch {
      result = { ok: false, reason: "offline" };
    }
    if (g !== generation) return;
    if (!result.ok) {
      goOffline(g, result.reason);
      return;
    }
    const rows = result.value;
    publish({ online: true, cards: crewCards(rows), waiting: crewAlert(rows) });
    schedule(g, pollSlots, SLOTS_POLL_MS);
  }

  async function checkStatus(g: number): Promise<void> {
    let result: Awaited<ReturnType<GatewayClient["status"]>>;
    try {
      result = await client.status();
    } catch {
      result = { ok: false, reason: "offline" };
    }
    if (g !== generation) return;
    if (!result.ok) {
      goOffline(g, result.reason);
      return;
    }
    if (logged !== "online") logger.info("crew online");
    logged = "online";
    await pollSlots(g);
  }

  return {
    start() {
      if (running) return;
      running = true;
      generation += 1;
      void checkStatus(generation);
    },
    stop() {
      if (!running) return;
      running = false;
      generation += 1;
      if (handle !== undefined) timer.clearTimeout(handle);
      handle = undefined;
    },
    boost() {
      fastUntil = now() + STATUS_FAST_WINDOW_MS;
      // Offline with the slow retry pending: replace it with a fast one.
      if (running && !snap.online && handle !== undefined) {
        timer.clearTimeout(handle);
        schedule(generation, checkStatus, STATUS_FAST_MS);
      }
    },
    snapshot: () => snap,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
