import { frameIntervalMs, SCENE_INBETWEEN_FRAMES, SCENE_SOURCE_STEP_MS } from "../scene/constants";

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
 * A constant, not a config-file field. The release that ships Phase 2 raises it.
 */
export const SHIPPED_PHASE = 1;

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
  chatFocus: "cmdL" as ChatFocusStrategyName,
  sceneFrameIntervalMs: frameIntervalMs(SCENE_SOURCE_STEP_MS, SCENE_INBETWEEN_FRAMES),
  workTimeoutMs: 600000,
});

export const CHAT_FOCUS_VALUES: readonly ChatFocusStrategyName[] = ["cmdL", "assumeFocused", "cmdShiftL"];
