import type { ChatFocusStrategy } from "../automation/chat-focus";
import type { AutomationPort } from "../automation/port";
import { SESSIONS_SHORTCUTS } from "../catalogue/shortcuts";
import type { PanelState, SessionPanelsReader } from "../stats/focus-signal";

export type { PanelState } from "../stats/focus-signal";

/**
 * Jump to the IDE session tab that a caller names as waiting (owner request 2026-11-20).
 * It only focuses the chat and presses the verified Next Tab / Previous Tab shortcuts, one at a time,
 * and checks `sessionPanels.focused` after each one. It never sends any other key (no run, trust or reject shortcut).
 */
export type JumpFallbackReason = "no-tab" | "ambiguous" | "focus-unknown" | "unverified" | "not-frontmost" | "mismatch" | "timeout" | "error";
export type JumpResult = { status: "jumped" | "focused" } | { status: "fallback"; reason: JumpFallbackReason } | { status: "busy" };

export interface SessionJumpDeps {
  panels: SessionPanelsReader;
  focus: Pick<ChatFocusStrategy, "ensure">;
  automation: Pick<AutomationPort, "pressShortcut" | "isKiroFrontmost">;
  now(): number;
  delay(ms: number): Promise<void>;
  /** Wait for `sessionPanels.focused` to move after one press. Default 1500 ms. */
  pollTimeoutMs?: number;
  pollIntervalMs?: number;
}

const fallback = (reason: JumpFallbackReason): JumpResult => ({ status: "fallback", reason });

export function createSessionJump(deps: SessionJumpDeps): { run(waitingIds: readonly string[]): Promise<JumpResult> } {
  const timeoutMs = deps.pollTimeoutMs ?? 1500;
  const intervalMs = deps.pollIntervalMs ?? 100;
  let busy = false;

  async function waitFocused(workspace: string, previous: string, expected: string): Promise<JumpResult | null> {
    const start = deps.now();
    for (;;) {
      const focused = (await deps.panels.read(workspace))?.focused ?? null;
      if (focused === expected) return null;
      if (focused !== null && focused !== previous) return fallback("mismatch");
      if (deps.now() - start >= timeoutMs) return fallback("timeout");
      await deps.delay(intervalMs);
    }
  }

  async function jump(waitingIds: readonly string[]): Promise<JumpResult> {
    const states = await deps.panels.list();
    const sidebar = (s: PanelState, id: string): boolean => s.entries.some((e) => e.id === id && e.location === "sidebar");
    const id = waitingIds.find((w) => states.some((s) => sidebar(s, w)));
    if (id === undefined) return fallback("no-tab");
    const hits = states.filter((s) => sidebar(s, id));
    if (hits.length !== 1) return fallback("ambiguous");
    const state = hits[0]!;
    const tabs = state.entries.filter((e) => e.location === "sidebar").map((e) => e.id);
    const n = tabs.length;
    const target = tabs.indexOf(id);
    const from = state.focused === null ? -1 : tabs.indexOf(state.focused);
    if (from < 0) return fallback("focus-unknown");
    if (from === target) {
      await deps.focus.ensure();
      return { status: "focused" };
    }
    const next = SESSIONS_SHORTCUTS["sessions.next-tab"];
    const prev = SESSIONS_SHORTCUTS["sessions.previous-tab"];
    if (!next.verified || !prev.verified) return fallback("unverified");
    const forward = (target - from + n) % n;
    // Tie: Next Tab, because only its wrap was checked on the deck.
    const step = forward <= n - forward ? 1 : -1;
    const presses = Math.min(step === 1 ? forward : n - forward, n);
    await deps.focus.ensure();
    let at = from;
    for (let i = 0; i < presses; i++) {
      if (!(await deps.automation.isKiroFrontmost())) return fallback("not-frontmost");
      const def = step === 1 ? next : prev;
      const expected = tabs[(at + step + n) % n]!;
      await deps.automation.pressShortcut({ key: def.candidate.key, modifiers: [...def.candidate.modifiers] });
      const failed = await waitFocused(state.workspace, tabs[at]!, expected);
      if (failed !== null) return failed;
      at = (at + step + n) % n;
    }
    return { status: "jumped" };
  }

  return {
    async run(waitingIds) {
      if (busy) return { status: "busy" };
      busy = true;
      try {
        return await jump(waitingIds);
      } catch {
        return fallback("error");
      } finally {
        busy = false;
      }
    },
  };
}
