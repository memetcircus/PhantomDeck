import { SCENE_FRAME_INTERVAL_MS } from "../scene/constants";

export type ChatFocusStrategyName = "cmdL" | "assumeFocused" | "cmdShiftL";

export interface Thresholds {
  ctxWorried: number;
  ctxOnfire: number;
  mediaWorried: number;
  mediaOnfire: number;
}

export interface PhantomDeckConfig {
  httpPort: number;
  /** Reserved, unused in the core spec. */
  wsPort: number;
  receiverPort: number;
  /** Absent until the first Phone Rec generates one. */
  receiverToken?: string;
  /** No default. Absent means the Voice key shows the setup notification. */
  dictationShortcut?: string;
  chatFocus: ChatFocusStrategyName;
  sceneFrameIntervalMs: number;
  workTimeoutMs: number;
  thresholds: Thresholds;
}

/**
 * Highest key phase shipped. `isAvailable(key) = key.availableFrom <= SHIPPED_PHASE`.
 * A constant, not a config-file field. Phase 2 raised it to 2 (task 24.1). Inert keys stay unavailable in every phase.
 */
export const SHIPPED_PHASE = 2;

export const DEFAULT_THRESHOLDS: Readonly<Thresholds> = Object.freeze({
  ctxWorried: 60,
  ctxOnfire: 75,
  mediaWorried: 50,
  mediaOnfire: 70,
});

export const DEFAULTS = Object.freeze({
  httpPort: 9958,
  wsPort: 9957,
  receiverPort: 9959,
  dictationShortcut: "ctrl+opt+d",
  chatFocus: "cmdL" as ChatFocusStrategyName,
  sceneFrameIntervalMs: SCENE_FRAME_INTERVAL_MS,
  workTimeoutMs: 600000,
});

export const CHAT_FOCUS_VALUES: readonly ChatFocusStrategyName[] = ["cmdL", "assumeFocused", "cmdShiftL"];
