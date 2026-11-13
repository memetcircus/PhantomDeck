/**
 * Kiro IDE shortcuts behind the Sessions drawer keys (R25).
 *
 * Every candidate is a binding declared in the kiro-agent extension's
 * `package.json` (1.1.873 on Kiro 1.4.154). A declared binding is not a tested
 * one, so every entry starts `verified: false` (R25.2). Verified so far:
 * Previous Tab (task 26.2), Next Tab (task 26.3), Find in Chat (task 26.4),
 * New Session (task 26.5) and Close Session (task 26.6, single press).
 * A key whose entry is not verified renders its placeholder and ignores
 * presses (R25.4): the layout derives the key's `inert` flag from this
 * catalogue.
 *
 * Results of the manual checks live in `docs/kiro-shortcut-verification.md`
 * (R25.3). A verification task flips `verified` only after it recorded the
 * result and the Kiro version there.
 *
 * Cmd+L and Cmd+Shift+L never appear here as shortcuts: only the
 * ChatFocusStrategy module sends them (R15.6, R16.7). The owner chose Cmd+T
 * for New Session (task 26.5); the Cmd+Shift+L alternative is recorded as a
 * note only.
 */
import type { Shortcut } from "../automation/shortcut";
import type { ActionId } from "../layout/types";

export type SessionsActionId =
  | "sessions.new"
  | "sessions.previous-tab"
  | "sessions.next-tab"
  | "sessions.close"
  | "sessions.find-in-chat";

export interface ShortcutDef {
  readonly id: SessionsActionId & ActionId;
  readonly label: string;
  /** Candidate binding, not a tested one. */
  readonly candidate: Shortcut;
  /** Command id declared in the kiro-agent `package.json`. */
  readonly command: string;
  /** Declared `when` condition. */
  readonly when: string;
  /** True only after a manual check is recorded in docs/kiro-shortcut-verification.md. */
  readonly verified: boolean;
  readonly note?: string;
}

const CHAT_TAB_WHEN = "kiroAgent.chatFocus && !kiroAgent.attachedSessionWindow";

export const SESSIONS_SHORTCUTS: Readonly<Record<SessionsActionId, ShortcutDef>> = {
  "sessions.new": {
    id: "sessions.new",
    label: "New Session",
    candidate: { key: "t", modifiers: ["cmd"] },
    command: "kiroAgent.newSession",
    when: CHAT_TAB_WHEN,
    verified: true,
    note: "Verified by hand with the chat input focused on Kiro 1.4.178 (2026-11-13, task 26.5): it opens a new session with no file chip, so the active file is not attached (R25.5). The owner chose Cmd+T over Cmd+Shift+L, which opened a new session with no file chip on Kiro 1.4.86 (spike S5) and was not re-tested on 1.4.178. The unfocused case was not reported.",
  },
  "sessions.previous-tab": {
    id: "sessions.previous-tab",
    label: "Previous Tab",
    candidate: { key: "left", modifiers: ["cmd", "opt"] },
    command: "kiroAgent.chat.previousSessionTab",
    when: CHAT_TAB_WHEN,
    verified: true,
    note: "Verified by hand with the chat input focused on Kiro 1.4.178 (2026-11-13, task 26.2). The unfocused case was not reported.",
  },
  "sessions.next-tab": {
    id: "sessions.next-tab",
    label: "Next Tab",
    candidate: { key: "right", modifiers: ["cmd", "opt"] },
    command: "kiroAgent.chat.nextSessionTab",
    when: CHAT_TAB_WHEN,
    verified: true,
    note: "Verified by hand with the chat input focused on Kiro 1.4.178 (2026-11-13, task 26.3). The unfocused case was not reported.",
  },
  "sessions.close": {
    id: "sessions.close",
    label: "Close Session",
    candidate: { key: "w", modifiers: ["cmd"] },
    command: "kiroAgent.chat.closeSessionTab",
    when: CHAT_TAB_WHEN,
    verified: true,
    note: "Verified by hand with the chat input focused on Kiro 1.4.178 (2026-11-13, task 26.6): it closes the session tab. The unfocused case was not reported; outside chat focus, Cmd+W may close an editor tab or a window. Open Question 9: the owner chose a single press, no double-press confirmation.",
  },
  "sessions.find-in-chat": {
    id: "sessions.find-in-chat",
    label: "Find in Chat",
    candidate: { key: "f", modifiers: ["cmd"] },
    command: "kiroAgent.chat.openSearch",
    when: "kiroAgent.chatFocus",
    verified: true,
    note: "Verified by hand with the chat input focused on Kiro 1.4.178 (2026-11-13, task 26.4): it opens search in the chat. The unfocused case was not reported.",
  },
};

export const SESSIONS_SHORTCUT_IDS = Object.keys(SESSIONS_SHORTCUTS) as SessionsActionId[];

/** A Sessions key is live only when its shortcut is verified (R25.4). */
export const isShortcutVerified = (id: SessionsActionId): boolean => SESSIONS_SHORTCUTS[id].verified;
