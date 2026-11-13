import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Logger } from "../logger";
import { isValidSessionId } from "../work/session-id";

export const HOOK_BODY_LIMIT_BYTES = 64 * 1024;
export const HOOK_BIND_HOST = "127.0.0.1";
export const UNKNOWN_SESSION = "unknown";
/** Longest accepted payload `cwd` (macOS PATH_MAX). A longer value is dropped, not rejected. */
export const HOOK_CWD_MAX_LENGTH = 1024;

export const PROMPT_SUBMIT_PATH = "/v1/hook/prompt-submit";
export const AGENT_STOP_PATH = "/v1/hook/agent-stop";
export const HEALTH_PATH = "/v1/health";

export interface HookServerOptions {
  /** Port to listen on. 0 picks a free port (tests). */
  port: number;
  logger: Logger;
  /**
   * `cwd` is the hook payload working directory, passed only when it is an absolute path of at
   * most HOOK_CWD_MAX_LENGTH characters. Events from every workspace are forwarded (no allowlist).
   */
  onSubmit: (sessionId: string, cwd?: string) => void | Promise<void>;
  onStop: (sessionId: string, cwd?: string) => void | Promise<void>;
}

export interface HookServer {
  /** Resolves true when listening, false when the port could not be bound. Never rejects. */
  start(): Promise<boolean>;
  stop(): Promise<void>;
  /** The bound port, or undefined when not listening. */
  port(): number | undefined;
  /** The bound address, or undefined when not listening. */
  address(): string | undefined;
}

function reply(res: http.ServerResponse, status: number, headers: Record<string, string> = {}, body?: string): void {
  if (res.headersSent || res.writableEnded) return;
  res.writeHead(status, headers);
  res.end(body);
}

/** Reads the body with a byte cap. Resolves null when the cap is exceeded. */
function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    req.on("data", (chunk: Buffer) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        chunks.length = 0;
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!done) {
        done = true;
        resolve(Buffer.concat(chunks));
      }
    });
    req.on("error", (err) => {
      if (!done) {
        done = true;
        reject(err);
      }
    });
    req.on("close", () => {
      if (!done) {
        done = true;
        resolve(Buffer.concat(chunks));
      }
    });
  });
}

export function createHookServer(options: HookServerOptions): HookServer {
  const { logger } = options;
  let listening = false;

  const stateRoutes: Record<string, (id: string, cwd?: string) => void | Promise<void>> = {
    [PROMPT_SUBMIT_PATH]: options.onSubmit,
    [AGENT_STOP_PATH]: options.onStop,
  };

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      // Never log the body or the request. Only the error message.
      logger.warn("hook server handler failed", err instanceof Error ? err.message : String(err));
      reply(res, 500);
    });
  });

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const boundPort = (server.address() as AddressInfo | null)?.port;

    // 1. Host check (DNS rebinding).
    const host = req.headers.host;
    if (boundPort === undefined || (host !== `127.0.0.1:${boundPort}` && host !== `localhost:${boundPort}`)) {
      reply(res, 403);
      return;
    }

    // 2. Any Origin header, even empty, is a browser request.
    if (req.headers.origin !== undefined) {
      reply(res, 403);
      return;
    }

    // 3. Route.
    let pathname: string;
    try {
      pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    } catch {
      reply(res, 404);
      return;
    }

    if (pathname === HEALTH_PATH) {
      if (req.method !== "GET") {
        reply(res, 405, { Allow: "GET" });
        return;
      }
      reply(res, 200, { "Content-Type": "application/json" }, JSON.stringify({ status: "ok" }));
      return;
    }

    const callback = Object.prototype.hasOwnProperty.call(stateRoutes, pathname) ? stateRoutes[pathname] : undefined;
    if (!callback) {
      reply(res, 404);
      return;
    }

    // 4. Method.
    if (req.method !== "POST") {
      reply(res, 405, { Allow: "POST" });
      return;
    }

    // 5. Body cap.
    const declared = Number(req.headers["content-length"]);
    const body = Number.isFinite(declared) && declared > HOOK_BODY_LIMIT_BYTES ? null : await readBody(req, HOOK_BODY_LIMIT_BYTES);
    if (body === null) {
      res.writeHead(413, { Connection: "close" });
      res.end(() => req.socket.destroy());
      return;
    }

    // 6. JSON.
    let parsed: unknown;
    if (body.length > 0) {
      try {
        parsed = JSON.parse(body.toString("utf8"));
      } catch {
        reply(res, 400);
        return;
      }
    }

    // 7. Session id.
    let sessionId = UNKNOWN_SESSION;
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) && "session_id" in parsed) {
      const candidate = (parsed as Record<string, unknown>).session_id;
      if (!isValidSessionId(candidate)) {
        reply(res, 400);
        return;
      }
      sessionId = candidate;
    }

    // 8. Working directory: kept in memory by the caller, never logged.
    const rawCwd = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>).cwd : undefined;
    // Optional metadata only: never logged at info level and never used to build a file path.
    const cwd =
      typeof rawCwd === "string" &&
      rawCwd.length <= HOOK_CWD_MAX_LENGTH &&
      rawCwd.startsWith("/") &&
      !/[\u0000-\u001f]/.test(rawCwd)
        ? rawCwd
        : undefined;
    // 9. Tracker.
    await (cwd === undefined ? callback(sessionId) : callback(sessionId, cwd));
    logger.debug("hook event", pathname, sessionId);
    reply(res, 204);
  }

  server.on("clientError", (_err, socket) => {
    if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    else socket.destroy();
  });

  return {
    start(): Promise<boolean> {
      return new Promise((resolve) => {
        const onError = (err: NodeJS.ErrnoException): void => {
          if (err.code === "EADDRINUSE") {
            logger.error(`hook server: port ${options.port} is already in use; hooks are disabled`);
          } else {
            logger.error("hook server failed to start", err.message);
          }
          resolve(false);
        };
        server.once("error", onError);
        server.listen(options.port, HOOK_BIND_HOST, () => {
          server.off("error", onError);
          server.on("error", (err) => logger.warn("hook server error", err.message));
          listening = true;
          resolve(true);
        });
      });
    },
    stop(): Promise<void> {
      return new Promise((resolve) => {
        if (!listening) {
          resolve();
          return;
        }
        listening = false;
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
    port: () => (listening ? (server.address() as AddressInfo).port : undefined),
    address: () => (listening ? (server.address() as AddressInfo).address : undefined),
  };
}
