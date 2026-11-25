export const CORE_VERSION = "0.0.0";
export type { Logger } from "./logger";
export { createSilentLogger } from "./logger";
export { CATALOGUE, PROMPT_CATALOGUE, PROMPTS, SNIPPETS } from "./catalogue/prompts";
export type { CatalogueEntryKind, PromptActionId, PromptDef } from "./catalogue/prompts";
export { SESSIONS_SHORTCUTS, SESSIONS_SHORTCUT_IDS, isShortcutVerified } from "./catalogue/shortcuts";
export type { SessionsActionId, ShortcutDef } from "./catalogue/shortcuts";
export * from "./layout/types";
export { LAYOUT } from "./layout/deck-layout";
export { validateLayout, assertValidLayout } from "./layout/validate";
export { DrawerRegistry, DrawerContributionError } from "./layout/drawer-registry";
export type { AutoClosePredicate, AutoCloseSnapshot, DrawerContribution, HoldReleaseInfo } from "./layout/drawer-registry";
export { ContributionHost, MAX_HOLD_MS } from "./contrib/host";
export type {
  ContributionHostOptions,
  ContributionHostStore,
  DrawerNav,
  HoldTimer,
  KeyEffect,
  KeyFeedback,
  KeySurface,
  OpenerSurface,
} from "./contrib/host";
export { createKeyAnimator } from "./contrib/key-animator";
export type { KeyAnimation, KeyAnimator, KeyAnimatorOptions } from "./contrib/key-animator";
export type { LayoutProblem, ValidateOptions } from "./layout/validate";
export { route } from "./router/router";
export * from "./router/types";
export { isValidSessionId, candidateDirNames } from "./work/session-id";
export {
  createWorkState,
  reduceWork,
  workActive,
  healthSession,
  DEFAULT_INACTIVITY_TIMEOUT_MS,
  STOP_SUPPRESSION_MS,
} from "./work/work-tracker";
export type { WorkState, WorkEvent, WorkTrackerOptions, SessionId } from "./work/work-tracker";
export { PromptGuard, PROMPT_GUARD_WINDOW_MS } from "./work/prompt-guard";
export {
  createTurnWatcher,
  parseTurnLine,
  parsePermissionLine,
  DEFAULT_PERMISSION_MAX_AGE_MS,
  DEFAULT_TURN_ACTIVE_WINDOW_MS,
  DEFAULT_TURN_POLL_INTERVAL_MS,
  DEFAULT_TURN_TAIL_BYTES,
} from "./work/turn-watcher";
export type { TurnWatcher, TurnWatcherFs, TurnWatcherOptions } from "./work/turn-watcher";
export type { PromptGuardOptions } from "./work/prompt-guard";
export { createHookServer, HOOK_BODY_LIMIT_BYTES } from "./hooks/server";
export { createOriginGate } from "./hooks/origin-gate";
export { createSessionOriginClassifier, LEASE_MAX_BYTES } from "./work/session-origin";
export type { LeaseFs, SessionOrigin, SessionOriginClassifier } from "./work/session-origin";
export type { HookServer, HookServerOptions } from "./hooks/server";
export { DeckStore } from "./store";
export type { DeckStoreOptions, HookEvent, Mood, PressEffect, RunEffect, StoreSnapshot } from "./store";
export { resolveView } from "./router/view";
export type { Cell } from "./router/view";
export { createKeyImageResolver } from "./images/key-image";
export { keyTileFileName, tileSvg } from "./images/placeholder";
export type { TileKind } from "./images/placeholder";
export { contextGaugeSteps, gaugeColor, gaugeSvg, mediaGaugeSteps } from "./images/gauge";
export type { GaugeSteps } from "./images/gauge";
export { createSceneLibrary, sceneFrame, tilePath, MOODS } from "./scene/library";
export type { SceneLibrary, SceneReader } from "./scene/library";
export type { DeckPort } from "./deck-port";
export {
  SCENE_FRAME_INTERVAL_MS,
  SCENE_INBETWEEN_FRAMES_FALLBACK,
  SCENE_PAUSE_MS,
  PX_PER_FRAME,
  FOREGROUND_THRESHOLD,
  SCENE_SCALE,
  SOFT_SEAM_ENABLED,
  EDGE_BAND_PX,
  FAINT_FLOOR,
  holdFrames,
} from "./scene/constants";
export { buildLoopLayout, isValidEntry, storedFrame } from "./scene/loop-layout";
export type { HoldLayout, LoopLayout, SceneEntry } from "./scene/loop-layout";
export { createSceneScheduler, DEFAULT_SCENE_INTERVAL_MS } from "./scene/scheduler";
export type {
  SceneScheduler,
  SceneSchedulerOptions,
  SchedulerClock,
  SchedulerView,
} from "./scene/scheduler";
export { KeyRegistry } from "./key-registry";
export type { RegisteredKey } from "./key-registry";
export { Renderer } from "./renderer";
export type { RendererOptions } from "./renderer";
export type { KeyImage, KeyImageResolverOptions } from "./images/key-image";
export { mood, moodFromHealth } from "./health/mood";
export { createHealthPoller, DEFAULT_POLL_INTERVAL_MS } from "./health/poller";
export type { HealthPoller, HealthPollerOptions, PollTimer, PollerStore } from "./health/poller";
export { createSessionLocator } from "./health/locator";
export type { LocatorFs, NewestSession, SessionLocator } from "./health/locator";
export { createHealthReader, sessionJsonPathFor } from "./health/reader";
export { CREDIT_UNIT, parseChunk, parseModelId, parseModelLabel } from "./health/parser";
export {
  createStatsController,
  createStatsFlows,
  formatContext,
  formatCredits,
  isStatsActionId,
  statsImageFor,
  statsKeySvg,
  statsSessionId,
  STATS_ACTION_IDS,
  UNKNOWN_STATS,
  createStatsFrameLoader,
  STATS_FRAME_FILE,
  STATS_FRAME_ICON,
  STATS_MODEL_TITLE,
} from "./stats/stats";
export { createFocusSignal, createSessionPanelsReader, isValidDbPath, parseFocusedSession } from "./stats/focus-signal";
export type { FocusExec, FocusFs, FocusSignal, PanelState, SessionPanelsReader } from "./stats/focus-signal";
export { createSessionJump, KIRO_JUMP_KEYBINDINGS, SESSION_JUMP_KEYS } from "./flows/session-jump";
export type { JumpFallbackReason, JumpResult, SessionJumpDeps, WorkspaceWindows } from "./flows/session-jump";
export {
  buildModelFrames,
  createModelFrameCache,
  createModelMarquee,
  marqueeLayers,
  MARQUEE_GAP_PX,
  MARQUEE_HOLD_FRAMES,
  MARQUEE_STEP_PX,
  WINDOW_LEFT as MARQUEE_WINDOW_LEFT,
  WINDOW_RIGHT as MARQUEE_WINDOW_RIGHT,
} from "./stats/marquee";
export { valueLine } from "./images/gauge";
export { estimateWidth } from "./images/text-wrap";
export { emptyTileSvg, escapeXml, normalTileSvg, TILE_SIZE } from "./images/placeholder";
export type { MarqueeFrames, ModelMarquee } from "./stats/marquee";
export type { StatsImageOptions, StatsActionId, StatsController, StatsControllerOptions, StatsSessionSource, StatsValues } from "./stats/stats";
export type { FileStat, HealthFs, HealthReader, SessionHealth } from "./health/reader";
export { loadConfig, defaultConfigPath, ensureDictationShortcut } from "./config/config";
export { SHIPPED_PHASE, DEFAULT_THRESHOLDS } from "./config/defaults";
export type { Thresholds } from "./config/defaults";
export type { LoadedConfig } from "./config/config";
export type { AutomationPort, Pasteboard, PasteboardSnapshot, ScreenCapturePort, ScreenRecordChoice, TempDir } from "./automation/port";
export type {
  ExecutableResolver,
  ExecutableResolution,
  MediaExecutableName,
  ResolvedMediaExecutables,
} from "./automation/executable-resolver";
export { ChatFocusStrategy, createChatFocusStrategy, createMediaChatFocusStrategy } from "./automation/chat-focus";
export type { ChatFocusAutomation, ChatFocusConfig } from "./automation/chat-focus";
export { parseShortcut, formatShortcut, MODIFIERS, NAMED_KEYS } from "./automation/shortcut";
export type { Shortcut, Modifier, ShortcutParseResult } from "./automation/shortcut";
export { classifyOsaError, PermissionError, KiroNotRunning, MissingToolError, Unknown } from "./automation/osa-error";
export type { MissingToolReason } from "./automation/osa-error";
export type { OsaError, PermissionKind } from "./automation/osa-error";
export { ActionRunner, missingToolNotification, PHONE_REC_TOOL_GUIDANCE } from "./flows/action-runner";
export {
  createOpsFilePromptFlow,
  createPromptSendFlow,
  createPromptSendFlows,
  createPromptFlows,
  fileContextReference,
  OPS_NO_FILE_MESSAGE,
  OPS_NO_FILE_TITLE,
} from "./flows/send-prompt";
export type {
  ActiveFileReader,
  PromptSendActionId,
  PromptSendAutomation,
  PromptSendFocus,
} from "./flows/send-prompt";
export { buildStructInstruction, createStructFlow, STRUCT_REWRITE_INSTRUCTION } from "./flows/struct";
export type { StructAutomation, StructFocus } from "./flows/struct";
export {
  createSnippetPasteFlow,
  createSnippetPasteFlows,
} from "./flows/paste-snippet";
export type {
  SnippetPasteActionId,
  SnippetPasteAutomation,
  SnippetPasteFocus,
  SnippetPasteOptions,
} from "./flows/paste-snippet";
export { createStopFlow, createStopHandlers } from "./flows/stop";
export {
  createVoiceFlow,
  VOICE_SETUP_NOTIFICATION_TITLE,
  VOICE_SETUP_NOTIFICATION_MESSAGE,
  VOICE_NO_MICROPHONE_NOTIFICATION_TITLE,
  VOICE_NO_MICROPHONE_NOTIFICATION_MESSAGE,
} from "./flows/voice";
export type { VoiceAutomation, VoiceFlowOptions } from "./flows/voice";
export { createTermToChatFlow, TERM_TO_CHAT_SHORTCUT } from "./flows/term-to-chat";
export { createSessionShortcutFlow, createSessionShortcutFlows } from "./flows/session-shortcut";
export type { SessionShortcutAutomation } from "./flows/session-shortcut";
export type { TermToChatAutomation } from "./flows/term-to-chat";
export { createScreenshotFlow, SCREENSHOT_CLEANUP_DELAY_MS } from "./flows/screenshot";
export {
  createScreenRecordFlow,
  SCREEN_RECORD_CLEANUP_DELAY_MS,
  SCREEN_RECORD_MODES,
  SCREEN_RECORD_PASTE_DELAY_MS,
} from "./flows/screen-rec";
export type {
  ScreenshotAutomation,
  ScreenshotFlowOptions,
  ScreenshotFocus,
} from "./flows/screenshot";
export type {
  ScreenRecordAutomation,
  ScreenRecordFlowOptions,
  ScreenRecordFocus,
} from "./flows/screen-rec";
export {
  createPhoneRecFlow,
  lanIpv4Addresses,
  phoneRecNotification,
  selectEvenlySpreadFrames,
  PHONE_REC_PASTE_DELAY_MS,
  PHONE_REC_STARTUP_TIMEOUT_MS,
} from "./flows/phone-rec";
export type { PhoneRecAutomation, PhoneRecEnvironment, PhoneRecFlowOptions, PhoneRecFocus } from "./flows/phone-rec";
export { PhoneRecProcessingError } from "./flows/phone-rec-error";
export type { PhoneRecFailureStage } from "./flows/phone-rec-error";
export {
  BasketFlow,
  createBasketFlow,
  decide,
} from "./flows/basket";
export type {
  BasketAutomation,
  BasketDecision,
  BasketFlowOptions,
  BasketFocus,
  BasketOutcome,
} from "./flows/basket";
export type {
  StopAnimationCallback,
  StopFlowOptions,
  StopHandler,
  StopHandlers,
  StopSource,
  StopStore,
} from "./flows/stop";
export type {
  ActionFlow,
  ActionNotificationPort,
  ActionRunnerOptions,
  FlowCatalogue,
  FlowFeedback,
  FlowResult,
} from "./flows/action-runner";
export { BusyError, withClipboard } from "./automation/clipboard-session";
export { createTempDir, withTempDir, sweepTempDirs, TEMP_DIR_PREFIX, SWEEP_MAX_AGE_MS } from "./automation/temp-dir";
export type { TempDirOptions } from "./automation/temp-dir";
export {
  serializeSnapshot,
  deserializeSnapshot,
  PASTEBOARD_SNAPSHOT_VERSION,
} from "./automation/pasteboard-snapshot";
export type { PasteboardItems, PasteboardType } from "./automation/pasteboard-snapshot";
export {
  createPhoneReceiver,
  PhoneReceiver,
  DEFAULT_RECEIVER_PORT,
  RECEIVER_TIMEOUT_MS,
  RECEIVER_MAX_SIZE_BYTES,
  RECEIVER_BIND_HOST,
  RECEIVER_UPLOAD_PREFIX,
  isValidReceiverToken,
  loadOrCreateReceiverToken,
} from "./receiver/phone-receiver";
export type { PhoneReceiverOptions, ReceiverResult, ReceiverResultStatus } from "./receiver/phone-receiver";
export {
  isValidReceiverPort,
  isUsableLanIpv4,
  normalizeLocalHostName,
  resolveReceiverUrl,
  selectStableLanIpv4,
  NetworkIdentityUnavailable,
} from "./qr/receiver-url";
export type { ReceiverUrl, ReceiverUrlInput, ReceiverUrlSource } from "./qr/receiver-url";
export {
  createNodeQrCodeGenerator,
  createPhoneSetupFlow,
  createQrArtifactStore,
  sweepQrArtifacts,
  PHONE_SETUP_LONG_PRESS_MS,
  QR_ARTIFACT_PREFIX,
  QR_CLEANUP_DELAY_MS,
  QR_OPTIONS,
  QR_PNG_NAME,
  QrPresentationError,
} from "./qr/qr-setup";
export type {
  PhoneSetupFlowOptions,
  PhoneSetupReceiverConfig,
  QrArtifactStore,
  QrArtifactStoreOptions,
  QrCodeGenerator,
  QrIdentity,
  QrPresentationPort,
  QrSweepOptions,
} from "./qr/qr-setup";
