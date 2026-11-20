import type { ContributionHost, DrawerRegistry, Logger, PollTimer } from "@phantomdeck/core";
import type { SettingsStore } from "./io/settings";
import type { FolderPort } from "./mac/folder-port";
import type { KeystrokePort } from "./mac/keystroke-port";
import type { TerminalPort } from "./mac/terminal-port";
import type { CliWatcher, ListTabs } from "./drawer/watcher";
import type { CliFs, CliLogFs } from "./io/cli-fs";
import type { ExecPort } from "./io/exec";
import type { PidLiveness } from "./io/lease-reader";

/**
 * Result of a named tool lookup. Structural copy of the plugin resolver's
 * `ToolResolution`, because this package imports only `@phantomdeck/core`.
 */
export type CliToolResolution =
  | { readonly status: "found"; readonly path: string; readonly source: "process-path" | "extra-dir" | "homebrew-default" | "known-dir" }
  | { readonly status: "missing"; readonly name: string }
  | { readonly status: "invalid"; readonly name: string };

/** The plugin's `resolveTool(name, { extraDirs })`. */
export type CliResolveTool = (
  name: string,
  options?: {
    readonly extraDirs?: readonly string[];
    readonly knownDirs?: readonly string[];
    readonly rejectWritable?: boolean;
    readonly onRejected?: () => void;
  },
) => CliToolResolution;

/** What the plugin hands the CLI drawer at start-up (design: `installCliDrawer`). */
export interface CliDrawerDeps {
  registry: DrawerRegistry;
  host: ContributionHost;
  /** Core `AutomationPort.notify`. */
  notify: (title: string, message: string) => Promise<void>;
  /** Core `AutomationPort.hasAudioInput`. Absent means a microphone is assumed. */
  hasAudioInput?: () => Promise<boolean>;
  resolveTool: CliResolveTool;
  logger: Logger;
  /** Core injected timer. */
  timer: PollTimer;
  now: () => number;
  /** Default: `os.homedir()`. */
  home?: string;
  /**
   * Bone frame data URI of the session cards: the plugin's Stats loader
   * (core `createStatsFrameLoader`). Default: none, so cards draw the neon outline.
   */
  frameUri?: () => string | undefined;
  /**
   * The built `voice` key art (144x144 PNG) as a data URI, read once by the
   * plugin. The Voice `REC` image draws over it. Default: none, so `REC` is
   * a red tile with the bone frame.
   */
  voiceArtUri?: () => string | undefined;
  /**
   * The built `tanjent` key art (144x144 PNG) as a data URI, read once by the
   * plugin. The Tangent key shows it in the off state with no activity.
   * Default: none, so the off state is a `Tangent` tile with the bone frame.
   */
  tangentArtUri?: () => string | undefined;
  /**
   * The built `kiro_cli` opener art (144x144 PNG) as a data URI, read once by
   * the plugin. The Approval_Pulse draws over it. Default: none, so the pulse
   * is a `Kiro CLI` tile with the bone frame.
   */
  kiroCliArtUri?: () => string | undefined;
  /**
   * The macOS ports and the settings store. Without them (asset build,
   * check-layout) the keys that need them ignore presses.
   */
  ports?: CliDrawerPorts;
}

/** Ports the plugin builds with `createExec`, `createTerminalPort`, `createFolderPort` and `createSettingsStore`. */
export interface CliDrawerPorts {
  terminal: TerminalPort;
  folder: FolderPort;
  settings: SettingsStore;
  /** The only typing port (R17.1). Without it no Fixed_Command is sent. */
  keystroke?: KeystrokePort;
  /** Default: `fs.stat(path).isDirectory()`. */
  isDirectory?: (path: string) => Promise<boolean>;
  /** Ports of the `CliWatcher`. Without them `start()` and `stop()` do nothing. */
  watch?: CliWatchPorts;
}

/** Read-only ports the watcher polls through. */
export interface CliWatchPorts {
  fs: CliFs;
  /** Ranged reads of `messages.jsonl` for the `LogTracker`; `createNodeCliFs()` provides both ports. */
  logFs: CliLogFs;
  /** Default: `processIsAlive`. */
  isAlive?: PidLiveness;
  /** Runs `/bin/ps` for the `ProcessResolver`. */
  exec: ExecPort;
  /** Terminal tab list, built with `createListTabs(terminal)`. Without it the watcher keeps no tab list. */
  listTabs?: ListTabs;
}

export interface CliDrawerHandle {
  start(): void;
  stop(): void;
  /** Present when the watch ports were given. */
  readonly watcher?: CliWatcher;
}

export { installCliDrawer } from "./install";
export {
  CLI_DRAWER,
  CLI_DRAWER_PAGE,
  CLI_KEY,
  MODEL_CARD_COUNT,
  MODEL_CARD_KEY_IDS,
  MODEL_KEY,
  MODEL_SUB,
  MODEL_SUB_PAGE,
  SESSION_SLOT_COUNT,
  SLOT_KEY_IDS,
  modelCardKeyId,
  slotKeyId,
} from "./drawer/layout";
export { createModelDrawer, peekSendTarget } from "./drawer/model-drawer";
export type { ModelDrawer, ModelDrawerDeps, ModelDrawerPhase, ModelDrawerState } from "./drawer/model-drawer";
export {
  CATALOGUE_TTL_MS,
  LIST_MODELS_ARGS,
  LIST_MODELS_MAX_BUFFER,
  LIST_MODELS_TIMEOUT_MS,
  createCatalogueLoader,
} from "./io/model-catalogue";
export type { CatalogueLoader, CatalogueLoaderDeps } from "./io/model-catalogue";
export { formatCatalogue, formatRate, modelShortName, parseCatalogue } from "./model/catalogue";
export type { CatalogueItem } from "./model/catalogue";
export { MODEL_PAGE_SIZE, canStep, clampPage, modelPages, pageOfModel, pageSlots, stepPage } from "./model/paging";
export { FOCUS_SETTLE_MS, createCliDrawer, createFreshLive, createSendPipeline, sendFeedback } from "./drawer/cli-drawer";
export type { FreshLive, SendOptions, SendOutcome, SendPipeline, SendPipelineDeps, SendRefusal } from "./drawer/cli-drawer";
export { createCliLog } from "./drawer/logging";
export { createNewSessionFlow } from "./drawer/new-session";
export { createVoiceKey } from "./drawer/voice-key";
export { createTangentKey } from "./drawer/tangent-key";
export { createApprovalPulse } from "./drawer/approval-pulse";
export type { ApprovalPulse, ApprovalPulseDeps, PulseWatcher } from "./drawer/approval-pulse";
export type { TangentKey, TangentKeyOptions, TangentWatcher } from "./drawer/tangent-key";
export {
  EMPTY_TANGENT_FLAGS,
  applyTurnStarts,
  displayTarget,
  tangentKeyView,
  tangentStep,
  turnStartEvents,
} from "./model/tangent";
export type { TangentEvent, TangentFlag, TangentFlags, TangentKeyView } from "./model/tangent";
export { createHoldStopFlow, slotHoldMs } from "./drawer/hold-stop";
export type { HoldStopDeps, HoldStopFlow, HoldStopOutcome } from "./drawer/hold-stop";
export { HOLD_MS, STOP_COOLDOWN_MS, hasOpenTurn, inCooldown, stopDecision } from "./model/stop";
export type { StopDecisionInput, StopRefusal } from "./model/stop";
export type { VoiceKey, VoiceKeyOptions, VoiceWatcher } from "./drawer/voice-key";
export { VOICE_NORMAL, VOICE_REC_RESET_MS, voicePressCommand, voiceStep } from "./model/voice";
export type { VoiceEvent, VoiceState } from "./model/voice";
export { EMPTY_SNAPSHOT, PAST_SCAN_INTERVAL_MS, TAB_LIST_INTERVAL_MS, WATCH_INTERVAL_MS, createCliWatcher } from "./drawer/watcher";
export type {
  CliSnapshot,
  CliWatcher,
  CliWatcherChange,
  CliWatcherDeps,
  ListTabs,
  LiveCardState,
  LiveSession,
  PastSession,
} from "./drawer/watcher";
export { SESSION_DIR_PREFIX, createPastScanner } from "./io/past-scanner";
export type { PastScanner, PastScannerDeps } from "./io/past-scanner";
export { classifySessionJson, comparePast, passesPastFilter } from "./model/past";
export type { PastEntry, PastFacts } from "./model/past";
export { BADGE_NOW, timeBadge } from "./model/badge";
export { createPastResumeFlow } from "./drawer/past-resume";
export type { PastResumeDeps, PastResumeFlow } from "./drawer/past-resume";
export { createExec } from "./io/exec";
export type { ExecPort } from "./io/exec";
export { createNodeCliFs } from "./io/cli-fs";
export type { CliDirent, CliFs, CliStat } from "./io/cli-fs";
export { createLeaseReader, leaseDir, processIsAlive } from "./io/lease-reader";
export type { LeaseReader, LeaseReaderDeps, PidLiveness } from "./io/lease-reader";
export { createSessionLocator, isWorkspaceDirName, sessionsRoot } from "./io/session-locator";
export type { SessionLocator, SessionLocatorDeps } from "./io/session-locator";
export { SESSION_JSON_MAX_BYTES, createSessionJsonReader, parseSessionJson } from "./io/session-json";
export type { SessionJsonFacts, SessionJsonReader, SessionJsonReaderDeps } from "./io/session-json";
export { createIgnoredTangentReporter, isTangentDir, linkGroups, toLeaseFacts } from "./model/groups";
export type { LeaseFacts, LinkedGroups } from "./model/groups";
export { fillSlots, orderCards } from "./model/order";
export type { CardInput, CardState } from "./model/order";
export { parseLease } from "./model/lease";
export type { LiveLease } from "./model/lease";
export { createSettingsStore } from "./io/settings";
export type { SettingsStore } from "./io/settings";
export { createFolderPort } from "./mac/folder-port";
export type { FolderPort } from "./mac/folder-port";
export { AUTOMATION_PAUSE_MS, createListTabs, createTerminalPort } from "./mac/terminal-port";
export type { FrontTabResult, TerminalPort } from "./mac/terminal-port";
export { createKeystrokePort } from "./mac/keystroke-port";
export type { KeystrokePort, SendExpectation } from "./mac/keystroke-port";
export {
  DEFAULT_RESUME_ID_FORM,
  buildKeystrokes,
  buildResumeCommand,
  isFixedCommand,
  isResumeIdForm,
  toModelId,
  toResumeId,
} from "./model/commands";
export type { FixedCommand, Keystrokes, ModelId, ResumeIdForm } from "./model/commands";
export { chooseSendTarget, forcedSendTarget, guardDecision } from "./model/guard";
export type { GuardFailure, LiveView } from "./model/guard";
export {
  CARD_NAME_FALLBACK,
  IDLE_LABEL,
  REC_LABEL,
  STOPPED_FLASH_TICKS,
  STOPPED_LABEL,
  PULSE_DIM_FILL,
  PULSE_DIM_OPACITIES,
  PULSE_FRAME_MS,
  PULSE_GLOW_FILL,
  PULSE_GLOW_OPACITIES,
  buildCardFrames,
  cardName,
  createCardRenderer,
  nameFits,
  pulseFrames,
  stoppedSvg,
  voicePendingSvg,
  voiceRecSvg,
  tangentFrames,
} from "./drawer/card-renderer";
export type { CardFrames, CardRenderer, CardRendererOptions, CardSpec, Gradient } from "./drawer/card-renderer";
export { CARD_TICK_MS, EMPTY_SLOT_IMAGE, createSlotView } from "./drawer/slot-view";
export type { SlotView, SlotViewOptions, SlotWatcher } from "./drawer/slot-view";
