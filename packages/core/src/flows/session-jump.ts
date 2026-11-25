import type { ChatFocusStrategy } from "../automation/chat-focus";
import type { AutomationPort } from "../automation/port";
import { SESSIONS_SHORTCUTS } from "../catalogue/shortcuts";
import type { PanelState, SessionPanelsReader } from "../stats/focus-signal";

export type { PanelState } from "../stats/focus-signal";

/**
 * Jump to the IDE session tab that a caller names as waiting (owner request 2026-11-20).
 * It only focuses the chat and presses the verified Next Tab / Previous Tab shortcuts, all of them in a quick
 * row, then checks `sessionPanels.focused` once. Kiro writes that value about a second after a tab change, so
 * waiting after every press made a long jump slow. If the focus ends up on another tab of the list, it presses
 * once more from there (one correction round). It never sends any other key (no run, trust or reject shortcut).
 */
export type JumpFallbackReason = "no-window" | "wrong-window" | "no-tab" | "ambiguous" | "focus-unknown" | "unverified" | "not-frontmost" | "mismatch" | "timeout" | "error";
export type JumpResult = { status: "jumped" | "focused" } | { status: "fallback"; reason: JumpFallbackReason } | { status: "busy" };

/** The Kiro window of one workspace folder. Neither method sends a key. */
export interface WorkspaceWindows {
  /** Brings the window that has `folder` open to the front. */
  raise(folder: string): Promise<void>;
  /** True when the front Kiro window is the one that has `folder` open. */
  frontShows(folder: string): Promise<boolean>;
}
export interface SessionJumpDeps {
  panels: SessionPanelsReader;
  windows: WorkspaceWindows;
  focus: Pick<ChatFocusStrategy, "ensure">;
  automation: Pick<AutomationPort, "pressShortcut" | "isKiroFrontmost">;
  now(): number;
  delay(ms: number): Promise<void>;
  /** Wait for the workspace window to come to the front. Default 1500 ms. */
  pollTimeoutMs?: number;
  pollIntervalMs?: number;
  /** Wait for `sessionPanels.focused` to reach the target after a batch of presses. Default 2500 ms. */
  settleTimeoutMs?: number;
  /** Pause between two presses of a batch. Default 80 ms. */
  pressGapMs?: number;
}

const fallback = (reason: JumpFallbackReason): JumpResult => ({ status: "fallback", reason });

export function createSessionJump(deps: SessionJumpDeps): { run(waitingIds: readonly string[]): Promise<JumpResult> } {
  const timeoutMs = deps.pollTimeoutMs ?? 1500;
  const intervalMs = deps.pollIntervalMs ?? 100;
  const settleMs = deps.settleTimeoutMs ?? 2500;
  const gapMs = deps.pressGapMs ?? 80;
  let busy = false;

  /** Polls until `focused` is the target or the time is up. Returns the last value read. */
  async function waitTarget(workspace: string, target: string): Promise<string | null> {
    const start = deps.now();
    for (;;) {
      const focused = (await deps.panels.read(workspace))?.focused ?? null;
      if (focused === target || deps.now() - start >= settleMs) return focused;
      await deps.delay(intervalMs);
    }
  }

  async function showWorkspace(folder: string): Promise<boolean> {
    await deps.windows.raise(folder);
    const start = deps.now();
    for (;;) {
      if (await deps.windows.frontShows(folder)) return true;
      if (deps.now() - start >= timeoutMs) return false;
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
    // The tab list and the check belong to this workspace, so the keys must go to its window (several Kiro windows can be open).
    if (state.folder === undefined) return fallback("no-window");
    if (!(await showWorkspace(state.folder))) return fallback("wrong-window");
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
    await deps.focus.ensure();
    let at = from;
    // Round 0 presses toward the target. Round 1 is the one correction from wherever the focus landed.
    for (let round = 0; round < 2; round++) {
      const forward = (target - at + n) % n;
      // Tie: Next Tab, because only its wrap was checked on the deck.
      const step = forward <= n - forward ? 1 : -1;
      const count = Math.min(step === 1 ? forward : n - forward, n);
      const def = step === 1 ? next : prev;
      for (let i = 0; i < count; i++) {
        if (!(await deps.automation.isKiroFrontmost())) return fallback("not-frontmost");
        await deps.automation.pressShortcut({ key: def.candidate.key, modifiers: [...def.candidate.modifiers] });
        if (i < count - 1) await deps.delay(gapMs);
      }
      const last = await waitTarget(state.workspace, id);
      if (last === id) return { status: "jumped" };
      const landed = last === null ? -1 : tabs.indexOf(last);
      // No move at all: the presses were lost or Kiro is not answering, so do not press again.
      if (landed < 0 || landed === at) return fallback(landed < 0 && last !== null ? "mismatch" : "timeout");
      at = landed;
    }
    return fallback("mismatch");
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
