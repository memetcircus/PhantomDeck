import type { ChatFocusStrategy } from "../automation/chat-focus";
import type { AutomationPort } from "../automation/port";
import { SESSIONS_SHORTCUTS } from "../catalogue/shortcuts";
import type { PanelState, SessionPanelsReader } from "../stats/focus-signal";

export type { PanelState } from "../stats/focus-signal";

/**
 * Jump to the IDE session tab that a caller names as waiting (owner request 2026-11-20).
 * It presses the verified Next Tab / Previous Tab shortcuts and, only when needed, the chat focus step.
 * The tab keys work only while the chat input has focus, but the chat focus key (Cmd+L) also attaches the
 * editor selection as a chip. So the first tab key goes out alone: if `sessionPanels.focused` moves, the chat
 * had focus and no chat focus key is sent. If it does not move, the key went to the editor, so the deck presses
 * the opposite key to undo it, focuses the chat and starts again. The remaining presses go out in a quick row and
 * `sessionPanels.focused` is checked once (Kiro writes it about a second after a tab change). If the focus ends up on
 * another tab of the list, one correction round presses from there. It never sends any other key (no run, trust or reject shortcut).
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
  /** Wait for `sessionPanels.focused` to move after the first (probe) press. Default 1800 ms. */
  probeTimeoutMs?: number;
  /** Pause between two presses of a batch. Default 80 ms. */
  pressGapMs?: number;
}

const fallback = (reason: JumpFallbackReason): JumpResult => ({ status: "fallback", reason });

export function createSessionJump(deps: SessionJumpDeps): { run(waitingIds: readonly string[]): Promise<JumpResult> } {
  const timeoutMs = deps.pollTimeoutMs ?? 1500;
  const intervalMs = deps.pollIntervalMs ?? 100;
  const settleMs = deps.settleTimeoutMs ?? 2500;
  const probeMs = deps.probeTimeoutMs ?? 1800;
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

  /** Polls until `focused` differs from `from`. Returns the new value, or null when it did not move in time. */
  async function waitMoved(workspace: string, from: string): Promise<string | null> {
    const start = deps.now();
    for (;;) {
      const focused = (await deps.panels.read(workspace))?.focused ?? null;
      if (focused !== null && focused !== from) return focused;
      if (deps.now() - start >= probeMs) return null;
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
    const press = async (step: 1 | -1): Promise<boolean> => {
      if (!(await deps.automation.isKiroFrontmost())) return false;
      const def = step === 1 ? next : prev;
      await deps.automation.pressShortcut({ key: def.candidate.key, modifiers: [...def.candidate.modifiers] });
      return true;
    };
    let at = from;
    const startId = tabs[from]!;
    {
      // Probe: one tab key, without the chat focus key.
      const forward = (target - from + n) % n;
      const step = forward <= n - forward ? 1 : -1;
      if (!(await press(step))) return fallback("not-frontmost");
      const landed = await waitMoved(state.workspace, startId);
      if (landed === null) {
        // The key did not reach the chat. Undo it (it was a next/previous editor tab), then focus the chat.
        if (!(await press(step === 1 ? -1 : 1))) return fallback("not-frontmost");
        await deps.focus.ensure();
      } else {
        const idx = tabs.indexOf(landed);
        if (idx < 0) return fallback("mismatch");
        if (idx === target) return { status: "jumped" };
        at = idx;
      }
    }
    // Round 0 presses toward the target. Round 1 is the one correction from wherever the focus landed.
    for (let round = 0; round < 2; round++) {
      const forward = (target - at + n) % n;
      // Tie: Next Tab, because only its wrap was checked on the deck.
      const step = forward <= n - forward ? 1 : -1;
      const count = Math.min(step === 1 ? forward : n - forward, n);
      for (let i = 0; i < count; i++) {
        if (!(await press(step))) return fallback("not-frontmost");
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
