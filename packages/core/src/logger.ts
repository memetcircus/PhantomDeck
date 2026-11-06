export interface Logger {
  debug(message: string, ...meta: unknown[]): void;
  info(message: string, ...meta: unknown[]): void;
  warn(message: string, ...meta: unknown[]): void;
  error(message: string, ...meta: unknown[]): void;
}

const noop = (): void => {};

/** A logger that discards everything. Use it in tests. */
export function createSilentLogger(): Logger {
  return { debug: noop, info: noop, warn: noop, error: noop };
}
