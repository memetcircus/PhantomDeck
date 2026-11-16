/**
 * `KeystrokePort` (design "Terminal adapters" and "Fixed commands", R16.4,
 * R17.1 to R17.3, R17.5, R27.2).
 *
 * `sendFixed` is the only method of the CLI package that types. It accepts
 * only a Fixed_Command and runs the static `SEND_FIXED` constant of the
 * expected app with `[bundleId, tty, text]` as argv. The script re-checks the
 * frontmost app and the front tab tty in the same osascript process and types
 * nothing on a mismatch. Permission errors map through `mac/errors.ts`
 * (task 1.20) and reach the caller as `OsaPortError`.
 *
 * `sendInterrupt` is the one other typing method: one Ctrl+C for hold to
 * stop (R32.9) through `SEND_INTERRUPT`, with argv `[bundleId, tty]`.
 *
 * This port logs nothing; the send pipeline logs the command name only, and
 * the hold-stop flow logs `interrupt` only (R28.4).
 */
import type { ExecPort } from "../io/exec";
import { buildKeystrokes, type FixedCommand, isFixedCommand } from "../model/commands";
import { type GuardFailure, isGuardFailure, terminalAppForBundle } from "../model/guard";
import { normalizeTty } from "../model/process-tree";
import { OsaPortError, runOsa } from "./osascript";
import { SEND_FIXED, SEND_INTERRUPT, TERMINAL_BUNDLE_IDS } from "./scripts";

/** Where `sendFixed` may type: the Terminal_App bundle id and the tab tty that passed the Send_Guard. */
export interface SendExpectation {
  readonly bundleId: string;
  readonly tty: string;
}

export interface KeystrokePort {
  /**
   * Type one Fixed_Command and one Enter into the front tab, only if the
   * frontmost app is `expect.bundleId` and its front tab tty is `expect.tty`.
   * Returns `sent`, or the `GuardFailure` of the in-script re-check.
   * Throws `OsaPortError` on an osascript failure (permission, timeout).
   */
  sendFixed(cmd: FixedCommand, expect: SendExpectation): Promise<"sent" | GuardFailure>;
  /**
   * The Interrupt_Key of hold to stop (R32.9): one Ctrl+C, no text, no Enter,
   * through `SEND_INTERRUPT` with the same in-script re-check as `sendFixed`.
   * Returns `sent` or the `GuardFailure` of the re-check. Throws
   * `OsaPortError` on an osascript failure. Logs name it only `interrupt`.
   */
  sendInterrupt(expect: SendExpectation): Promise<"sent" | GuardFailure>;
}

export interface KeystrokePortDeps {
  exec: ExecPort;
}

const GUARD_PREFIX = "guard-failed:";

/** Map a `SEND_FIXED` result to `sent` or a GuardFailure, or null when the shape is wrong. */
export function parseSendResult(out: Record<string, unknown>): "sent" | GuardFailure | null {
  const result = out.result;
  if (result === "sent") return "sent";
  if (typeof result === "string" && result.startsWith(GUARD_PREFIX)) {
    const reason = result.slice(GUARD_PREFIX.length);
    if (isGuardFailure(reason)) return reason;
  }
  return null;
}

export function createKeystrokePort(deps: KeystrokePortDeps): KeystrokePort {
  const { exec } = deps;
  return {
    async sendFixed(cmd, expect) {
      // A value that reached here through a cast types nothing (R17.1, R17.2).
      if (!isFixedCommand(cmd)) throw new OsaPortError({ kind: "failed" });
      const app = terminalAppForBundle(expect.bundleId);
      if (app === null) return "not-terminal";
      const tty = typeof expect.tty === "string" ? normalizeTty(expect.tty) : null;
      if (tty === null) return "no-tty";
      const { text } = buildKeystrokes(cmd);
      const out = await runOsa(exec, SEND_FIXED[app], [TERMINAL_BUNDLE_IDS[app], tty, text], {
        addressed: "System Events",
      });
      const result = parseSendResult(out);
      if (result === null) throw new OsaPortError({ kind: "failed" });
      return result;
    },
    async sendInterrupt(expect) {
      const app = terminalAppForBundle(expect.bundleId);
      if (app === null) return "not-terminal";
      const tty = typeof expect.tty === "string" ? normalizeTty(expect.tty) : null;
      if (tty === null) return "no-tty";
      const out = await runOsa(exec, SEND_INTERRUPT[app], [TERMINAL_BUNDLE_IDS[app], tty], {
        addressed: "System Events",
      });
      const result = parseSendResult(out);
      if (result === null) throw new OsaPortError({ kind: "failed" });
      return result;
    },
  };
}
