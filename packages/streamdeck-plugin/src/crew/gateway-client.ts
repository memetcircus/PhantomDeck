/**
 * Kiro Crew Gateway client (crew-sessions-drawer Requirement 2, design "GatewayClient").
 *
 * - A ticket is minted with `kirocrew token --ttl 15m`. Only stdout is read
 *   (stderr carries config warnings); the ticket is the `token` query value of
 *   the printed URL.
 * - `GET /?token=<ticket>` with the fixed Origin sets the auth cookies. They
 *   live in a private in-memory map. Every `/api/*` call sends them and the
 *   same Origin.
 * - On 401 or 403 the cookies are dropped and a new ticket is minted once;
 *   the call is retried once. A second failure is `auth`.
 * - After an `auth` result, no ticket is minted during a cooldown (30 s,
 *   doubling to 5 min, reset by a successful call), so a Gateway that keeps
 *   answering 401/403 does not run `kirocrew token` on every poll.
 * - A connection error, a timeout, 404 or 400 is `offline`.
 * - The ticket, the cookies and `kirocrew` output never reach a log line, a
 *   file or an error message. Logged events are fixed texts.
 */
import type { Logger } from "@phantomdeck/core";
import type { ExecPort } from "@phantomdeck/cli-drawer";
import { isSlotKey, parseSlotList, versionPasses, type SlotRow } from "./model";

/** Base URL and Origin are one constant, so they cannot drift. */
export const GATEWAY_ORIGIN = "http://localhost:5476";
export const REQUEST_TIMEOUT_MS = 2000;
export const TICKET_TTL = "15m";
export const MINT_TIMEOUT_MS = 10_000;
export const MINT_MAX_BUFFER = 64 * 1024;
/** After an `auth` result no new ticket is minted for 30 s, doubling per failure up to 5 min; a successful call resets it. */
export const LOGIN_BACKOFF_MS = 30_000;
export const LOGIN_BACKOFF_MAX_MS = 300_000;

export type GatewayFailure = "offline" | "auth" | "version" | "bad-response";
export type GatewayResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: GatewayFailure };

export interface GatewayClient {
  /** `GET /api/status`, gated on version ≥ 0.12.0. */
  status(): Promise<GatewayResult<{ version: string }>>;
  /** `GET /api/chat/slots`, parsed to the read fields. */
  slots(): Promise<GatewayResult<readonly SlotRow[]>>;
  /**
   * `POST /api/chat/slots` with the body `{"name": name}` (Grid's `CreateSlot`). The value is the
   * response `key` when it is a string, else undefined. The caller validates the key.
   */
  createSlot(name: string): Promise<GatewayResult<string | undefined>>;
  /** `POST /api/chat/slots/<slotKey>/stop` with no body. An invalid key is `bad-response` with no request. */
  stop(slotKey: string): Promise<GatewayResult<void>>;
}

export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

export interface GatewayClientDeps {
  /** Absolute path of `kirocrew`; undefined when it was not found (every call fails with `auth`). */
  readonly kirocrewPath: string | undefined;
  readonly exec: ExecPort;
  readonly logger: Logger;
  /** Default: global `fetch`. */
  readonly fetch?: FetchFn;
  /** Default: `REQUEST_TIMEOUT_MS`. */
  readonly timeoutMs?: number;
  /** Default: `Date.now`. */
  readonly now?: () => number;
}

interface StoredCookie {
  readonly value: string;
  readonly path: string;
}

/** The `token` query value of the first URL in `stdout`, or null. */
export function ticketFromStdout(stdout: string): string | null {
  const urls = stdout.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
  for (const u of urls) {
    try {
      const t = new URL(u).searchParams.get("token");
      if (t) return t;
    } catch {
      // not a URL; try the next one
    }
  }
  return null;
}

/** `name`, `value` and `Path` of one `Set-Cookie` line; null when malformed. */
export function parseSetCookie(line: string): { name: string; value: string; path: string } | null {
  const [pair, ...attrs] = line.split(";");
  const eq = pair?.indexOf("=") ?? -1;
  if (pair === undefined || eq <= 0) return null;
  const name = pair.slice(0, eq).trim();
  const value = pair.slice(eq + 1).trim();
  if (name === "") return null;
  let path = "/";
  for (const a of attrs) {
    const [k, v] = a.split("=");
    if (k?.trim().toLowerCase() === "path" && v !== undefined && v.trim().startsWith("/")) path = v.trim();
  }
  return { name, value, path };
}

type Raw = { kind: "response"; res: Response } | { kind: "offline" };

export function createGatewayClient(deps: GatewayClientDeps): GatewayClient {
  const doFetch: FetchFn = deps.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = deps.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const cookies = new Map<string, StoredCookie>();
  let session: Promise<GatewayFailure | null> | null = null;
  const now = deps.now ?? Date.now;
  let authFailures = 0;
  let noLoginUntil = 0;
  const noteAuthFailure = (): void => {
    authFailures += 1;
    noLoginUntil = now() + Math.min(LOGIN_BACKOFF_MS * 2 ** (authFailures - 1), LOGIN_BACKOFF_MAX_MS);
  };

  const send = async (path: string, init: RequestInit): Promise<Raw> => {
    try {
      const res = await doFetch(`${GATEWAY_ORIGIN}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      return { kind: "response", res };
    } catch {
      // Connection refused, timeout or abort. The error text is not logged: it may carry the URL.
      return { kind: "offline" };
    }
  };

  const storeCookies = (res: Response): void => {
    for (const line of res.headers.getSetCookie()) {
      const c = parseSetCookie(line);
      if (c) cookies.set(c.name, { value: c.value, path: c.path });
    }
  };

  const cookieHeader = (path: string): string =>
    [...cookies]
      .filter(([, c]) => path === c.path || path.startsWith(c.path.endsWith("/") ? c.path : `${c.path}/`))
      .map(([name, c]) => `${name}=${c.value}`)
      .join("; ");

  /** Mint a ticket and exchange it for cookies. Null on success. */
  const login = async (): Promise<GatewayFailure | null> => {
    cookies.clear();
    if (now() < noLoginUntil) return "auth";
    const failure = await mintAndExchange();
    if (failure === "auth") noteAuthFailure();
    return failure;
  };
  const mintAndExchange = async (): Promise<GatewayFailure | null> => {
    if (deps.kirocrewPath === undefined) {
      deps.logger.info("crew login failed (no kirocrew)");
      return "auth";
    }
    let ticket: string | null;
    try {
      const out = await deps.exec(deps.kirocrewPath, ["token", "--ttl", TICKET_TTL], {
        timeoutMs: MINT_TIMEOUT_MS,
        maxBuffer: MINT_MAX_BUFFER,
      });
      ticket = ticketFromStdout(out.stdout);
    } catch {
      ticket = null;
    }
    if (ticket === null) {
      deps.logger.info("crew login failed (mint)");
      return "auth";
    }
    const raw = await send(`/?token=${encodeURIComponent(ticket)}`, {
      method: "GET",
      headers: { Origin: GATEWAY_ORIGIN },
      redirect: "manual",
    });
    if (raw.kind === "offline") return "offline";
    const status = raw.res.status;
    if (status === 404 || status === 400) return "offline";
    if (status < 200 || status >= 400) {
      deps.logger.info("crew login failed (exchange)");
      return "auth";
    }
    storeCookies(raw.res);
    if (cookies.size === 0) {
      deps.logger.info("crew login failed (no cookies)");
      return "auth";
    }
    deps.logger.debug("crew login ok");
    return null;
  };

  /** One login at a time; concurrent callers share it. */
  const ensureLogin = (): Promise<GatewayFailure | null> => {
    if (session === null) {
      session = login().finally(() => {
        session = null;
      });
    }
    return session;
  };

  const api = async (method: "GET" | "POST", path: string, body?: string): Promise<GatewayResult<Response>> => {
    let reminted = false;
    for (;;) {
      if (cookies.size === 0) {
        const failure = await ensureLogin();
        if (failure !== null) return { ok: false, reason: failure };
      }
      const raw = await send(path, {
        method,
        headers: {
          Origin: GATEWAY_ORIGIN,
          Cookie: cookieHeader(path),
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body }),
        redirect: "manual",
      });
      if (raw.kind === "offline") return { ok: false, reason: "offline" };
      const status = raw.res.status;
      if (status === 401 || status === 403) {
        cookies.clear();
        if (reminted) {
          deps.logger.info("crew auth refused");
          noteAuthFailure();
          return { ok: false, reason: "auth" };
        }
        reminted = true;
        continue;
      }
      if (status === 404 || status === 400) return { ok: false, reason: "offline" };
      if (status < 200 || status >= 300) return { ok: false, reason: "bad-response" };
      storeCookies(raw.res);
      authFailures = 0;
      noLoginUntil = 0;
      return { ok: true, value: raw.res };
    }
  };

  const json = async (res: Response): Promise<unknown> => {
    try {
      return await res.json();
    } catch {
      return undefined;
    }
  };

  return {
    async status() {
      const r = await api("GET", "/api/status");
      if (!r.ok) return r;
      const body = await json(r.value);
      const version = body !== null && typeof body === "object" ? (body as Record<string, unknown>).version : undefined;
      if (typeof version !== "string") return { ok: false, reason: "bad-response" };
      if (!versionPasses(version)) return { ok: false, reason: "version" };
      return { ok: true, value: { version } };
    },
    async slots() {
      const r = await api("GET", "/api/chat/slots");
      if (!r.ok) return r;
      const rows = parseSlotList(await json(r.value));
      if (rows === null) return { ok: false, reason: "bad-response" };
      return { ok: true, value: rows };
    },
    async createSlot(name) {
      const r = await api("POST", "/api/chat/slots", JSON.stringify({ name }));
      if (!r.ok) return r;
      const body = await json(r.value);
      const key = body !== null && typeof body === "object" ? (body as Record<string, unknown>).key : undefined;
      return { ok: true, value: typeof key === "string" ? key : undefined };
    },
    async stop(slotKey) {
      if (!isSlotKey(slotKey)) return { ok: false, reason: "bad-response" };
      const r = await api("POST", `/api/chat/slots/${encodeURIComponent(slotKey)}/stop`);
      if (!r.ok) return r;
      await r.value.body?.cancel();
      return { ok: true, value: undefined };
    },
  };
}
