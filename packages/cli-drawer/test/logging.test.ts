import type { Logger } from "@phantomdeck/core";
import { describe, expect, it } from "vitest";
import { commandName, createCliLog, type CliSessionFacts } from "../src/drawer/logging";

type Line = [level: keyof Logger, message: string, ...meta: unknown[]];

function recorder(): { logger: Logger; lines: Line[] } {
  const lines: Line[] = [];
  const logger: Logger = {
    debug: (m, ...meta) => lines.push(["debug", m, ...meta]),
    info: (m, ...meta) => lines.push(["info", m, ...meta]),
    warn: (m, ...meta) => lines.push(["warn", m, ...meta]),
    error: (m, ...meta) => lines.push(["error", m, ...meta]),
  };
  return { logger, lines };
}

const facts: CliSessionFacts = {
  sessionId: "sess_0f0e0d0c-0b0a-4908-8706-050403020100",
  title: "Secret title",
  folder: "/Users/me/secret-project",
};

describe("redacting CLI log helpers (R28)", () => {
  it("logs session facts at debug only (R28.3)", () => {
    const { logger, lines } = recorder();
    const log = createCliLog(logger);
    log.debug("cli card", facts);
    log.info("cli card", facts);
    log.warn("cli card", facts);
    log.error("cli card", facts);
    expect(lines).toEqual([
      ["debug", "cli card", facts],
      ["info", "cli card"],
      ["warn", "cli card"],
      ["error", "cli card"],
    ]);
  });

  it("drops tokens, host ids and message text even at debug (R28.2)", () => {
    const { logger, lines } = recorder();
    const leaky = { ...facts, token: "tok-123", instanceId: "i-1", hostId: "h-1", prompt: "hello" };
    createCliLog(logger).debug("cli lease", leaky as CliSessionFacts);
    expect(lines).toEqual([["debug", "cli lease", facts]]);
    expect(JSON.stringify(lines)).not.toMatch(/tok-123|i-1|h-1|hello/);
  });

  it("logs a typed command by name only (R28.4)", () => {
    const { logger, lines } = recorder();
    const log = createCliLog(logger);
    log.command("cli command sent", { name: "model", id: "claude-sonnet-4" } as { name: string });
    log.command("cli command sent", { name: "/voice\rrm -rf" });
    log.command("cli command sent", { name: "enter" }, "debug", facts);
    expect(lines).toEqual([
      ["info", "cli command sent: model"],
      ["info", "cli command sent: unknown"],
      ["debug", "cli command sent: enter", facts],
    ]);
    expect(commandName({ name: "compact" })).toBe("compact");
  });
});
