import { homedir, networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import streamDeck from "@elgato/streamdeck";
import {
  ContributionHost,
  DeckStore,
  KeyRegistry,
  Renderer,
  createHookServer,
  createOriginGate,
  createTurnWatcher,
  DEFAULT_TURN_POLL_INTERVAL_MS,
  createSessionOriginClassifier,
  createPhoneReceiver,
  createPhoneSetupFlow,
  defaultConfigPath,
  ensureDictationShortcut,
  lanIpv4Addresses,
  sweepQrArtifacts,
  createKeyImageResolver,
  createSceneLibrary,
  createSceneScheduler,
  createTermToChatFlow,
  createSessionShortcutFlows,
  createChatFocusStrategy,
  createSessionJump,
  LAYOUT,
  posOfIndex,
  createStatsController,
  createStatsFlows,
  statsImageFor,
  createStatsFrameLoader,
  createModelFrameCache,
  createModelMarquee,
  STATS_FRAME_FILE,
  STATS_MODEL_TITLE,
  loadConfig,
  sweepTempDirs,
  SHIPPED_PHASE,
} from "@phantomdeck/core";
import type { HealthPoller, Logger, ModelMarquee, StatsController } from "@phantomdeck/core";
import { PluginDeckPort } from "./deck-port";
import { generatedKeysDir, generatedScenesDir } from "./generated-dir";
import {
  createHealthSources,
  createHealthWiring,
  createNodeHealthFs,
  createNodeTimer,
  defaultSessionsRoot,
} from "./health-wiring";
import { createCrewSessionLookup, isCrewSession } from "./crew-exclusion";
import { createNodeFocusSignal, createNodeLeaseFs, createNodeSessionPanelsReader } from "./focus-wiring";
import { ensureHooksOnStart, shippedTemplatePath } from "./hook-ensure";
import { ensureJumpKeybindings } from "./kiro-keybindings";
import { MacAutomation, titleShowsFolder } from "./mac-automation";
import { ProfileManager } from "./profile-manager";
import { SlotAction, applyFlowFeedback } from "./slot-action";
import { PhoneRecGesture } from "./phone-rec-gesture";
import { createAskKiroComposition } from "./ask-kiro-composition";
import { createStopComposition } from "./stop-composition";
import { createLayoutRenderer } from "./layout-wiring";
import { createCliPorts, createPluginDrawers, installPluginCliDrawer, lateStore } from "./cli-wiring";
import { DefaultExecutableResolver } from "./executable-resolver";
import { installPluginCrewDrawer } from "./crew-wiring";
import { createSessionsApproval, installSessionsPulse } from "./sessions-pulse";
import { createExec, pulseFrames } from "@phantomdeck/cli-drawer";

/** Interval of the work-state clock tick (R7.6). */
const TICK_INTERVAL_MS = 5000;

/** bin/plugin.js sits in `<name>.sdPlugin/bin`, so the plugin folder is one level up. */
const pluginDir = dirname(dirname(fileURLToPath(import.meta.url)));

// All logging goes through the Stream Deck logger (no console, no /tmp files).
const logger: Logger = streamDeck.logger;

void sweepTempDirs().then((removed) => {
  if (removed.length > 0) logger.info(`Removed ${removed.length} stale PhantomDeck temporary ${removed.length === 1 ? "directory" : "directories"}`);
}).catch(() => logger.warn("Could not sweep stale PhantomDeck temporary directories"));
void sweepQrArtifacts().then((removed) => {
  if (removed.length > 0) logger.info(`Removed ${removed.length} stale PhantomDeck QR artifact ${removed.length === 1 ? "directory" : "directories"}`);
}).catch(() => logger.warn("Could not sweep stale PhantomDeck QR artifacts"));

const configPath = defaultConfigPath();
const { config, fellBack } = loadConfig(configPath);
try {
  ensureDictationShortcut(configPath);
} catch {
  logger.warn("Could not persist the default Voice shortcut");
}
if (fellBack.length > 0) logger.warn(`Invalid config fields fell back to defaults: ${fellBack.join(", ")}`);

// Owned here for the flows of later tasks; the stub is documented in mac-automation.ts.
export const automation = new MacAutomation({ scriptsDir: join(pluginDir, "scripts", "jxa") });

const keyRegistry = new KeyRegistry();
const deck = new PluginDeckPort(keyRegistry);
const drawers = createPluginDrawers(generatedKeysDir(pluginDir));
const nodeTimer = createNodeTimer();
// Hands `KEY` effects of contributed drawers to their handlers (X1). It exists before the
// store because the contribution needs it; presses reach it only once the store routes them.
let storeRef: DeckStore | undefined;
const contributions = new ContributionHost({
  registry: drawers,
  store: lateStore(() => storeRef),
  logger,
  timer: nodeTimer,
  now: () => Date.now(),
});
// Bone frame behind the Stats keys and the CLI session cards, read once.
const statsFrameUri = createStatsFrameLoader((path) => readFileSync(path), join(generatedKeysDir(pluginDir), STATS_FRAME_FILE));
// The Kiro CLI drawer replaces the core stub before the store exists (R1.1), so the
// frozen layout the store routes on and the Renderer draws holds it.
const toolResolver = new DefaultExecutableResolver();
const cliDrawer = installPluginCliDrawer({
  ports: createCliPorts(logger),
  registry: drawers,
  host: contributions,
  notify: (title, message) => automation.notify(title, message),
  hasAudioInput: () => automation.hasAudioInput(),
  resolveTool: (name, options) => toolResolver.resolveTool(name, options),
  logger,
  timer: nodeTimer,
  now: () => Date.now(),
  frameUri: statsFrameUri,
  // The `voice` art under the CLI Voice key's REC image, read once.
  voiceArtUri: createStatsFrameLoader((path) => readFileSync(path), join(generatedKeysDir(pluginDir), "voice.png")),
  // The `tanjent` art of the CLI Tangent key's off state, read once.
  tangentArtUri: createStatsFrameLoader((path) => readFileSync(path), join(generatedKeysDir(pluginDir), "tanjent.png")),
  // The `kiro_cli` opener art under the Approval_Pulse frames, read once.
  kiroCliArtUri: createStatsFrameLoader((path) => readFileSync(path), join(generatedKeysDir(pluginDir), "kiro_cli.png")),
});
// The home Sessions key pulses while any Kiro IDE session waits for a tool approval (the turn watcher feeds it).
const sessionsApproval = createSessionsApproval();
// The jump presses its own tab keys, which the plugin keeps in Kiro's keybindings.json (no chat focus key, so no chip).
const jumpKeys = ensureJumpKeybindings({ home: homedir(), logger });
const jumpKeysReady = jumpKeys === "installed" || jumpKeys === "updated" || jumpKeys === "unchanged";
const sessionsArtUri = createStatsFrameLoader((path) => readFileSync(path), join(generatedKeysDir(pluginDir), "sessions.png"));
let sessionsPulseUris: readonly string[] | undefined;
installSessionsPulse({
  registry: drawers,
  source: sessionsApproval,
  jump: createSessionJump({
    panels: createNodeSessionPanelsReader(),
    windows: {
      raise: (folder) => automation.raiseKiroWorkspace(folder),
      frontShows: async (folder) => (await automation.isKiroFrontmost()) && titleShowsFolder(await automation.kiroFrontWindowTitle(), folder),
    },
    keysInstalled: () => jumpKeysReady,
    automation,
    now: () => Date.now(),
    delay: (ms) => automation.delay(ms),
  }),
  openDrawer: () => {
    // Only from a view where the Sessions opener is on the deck; never over another open drawer.
    if (store.getSnapshot().router.drawer === null) store.press(posOfIndex(LAYOUT.home.findIndex((k) => k.id === "home.sessions")));
  },
  alert: () => void deck.showAlert(posOfIndex(LAYOUT.home.findIndex((k) => k.id === "home.sessions"))),
  logger,
  frames: () =>
    (sessionsPulseUris ??= pulseFrames(sessionsArtUri(), statsFrameUri()).map(
      (svg) => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`,
    )),
});
// The Crew_Drawer replaces its core stub before the store exists too. Its poller starts after the store.
const crewDrawer = installPluginCrewDrawer({
  registry: drawers,
  host: contributions,
  logger,
  timer: nodeTimer,
  now: () => Date.now(),
  resolveTool: (name, options) => toolResolver.resolveTool(name, options),
  exec: createExec(),
  frameUri: statsFrameUri,
  // The `kiro_crew` opener art under the approval pulse and the offline image, read once.
  crewArtUri: createStatsFrameLoader((path) => readFileSync(path), join(generatedKeysDir(pluginDir), "kiro_crew.png")),
  // The `new_session` art of the Crew New Session key, dimmed while offline.
  newSessionArtUri: createStatsFrameLoader((path) => readFileSync(path), join(generatedKeysDir(pluginDir), "new_session.png")),
});

const readScene = (path: string): Uint8Array => readFileSync(join(generatedScenesDir(pluginDir), path));
const library = createSceneLibrary(
  {
    read: (relativePath) => {
      try {
        return readScene(relativePath);
      } catch {
        return undefined;
      }
    },
  },
  logger,
);

// Kiro hooks also fire for Kiro CLI sessions. The session lease says which client owns a session.
// Kiro Crew sessions are excluded through an injected predicate (owner decision 2026-11-20).
const sessionOrigins = createSessionOriginClassifier({
  fs: createNodeLeaseFs(),
  now: () => Date.now(),
  isExcluded: createCrewSessionLookup(defaultSessionsRoot()),
});
let lastEpoch = 0;
let lastWorkActive = false;
let renderer: Renderer | undefined;
let healthPoller: HealthPoller | undefined;
let stats: StatsController | undefined;
let modelMarquee: ModelMarquee | undefined;

const store: DeckStore = new DeckStore({
  registry: drawers,
  phase: SHIPPED_PHASE,
  now: () => Date.now(),
  work: { inactivityTimeoutMs: config.workTimeoutMs },
  onEffect: (effect) => logger.debug(`Action effect: ${effect.action}`),
  onChange: (snapshot) => {
    if (snapshot.workActive && !lastWorkActive) library.preload(snapshot.mood);
    lastWorkActive = snapshot.workActive;
    // Before the view is applied, so an opening Stats drawer draws fresh values, not stale ones.
    // A close (BACK, KEYS_LOST or a WORK_START force-close) stops its polling (R26.6).
    stats?.onSnapshot(snapshot);
    if (snapshot.epoch !== lastEpoch) {
      lastEpoch = snapshot.epoch;
      renderer?.applyView(snapshot.router);
    }
    // Starts and stops health polling with the work state (R11.7) and sets the mood (R12.7).
    healthPoller?.onSnapshot(snapshot);
    // After the view: the marquee runs only on an open Stats drawer and stops on BACK, a lost key or work start.
    modelMarquee?.sync();
  },
});
storeRef = store;

// Session health polling over ~/.kiro/sessions. The thresholds come from the loaded config (R12.6).
const healthFs = createNodeHealthFs();
const healthSources = createHealthSources({ fs: healthFs, root: defaultSessionsRoot(), now: () => Date.now(), logger });
healthPoller = createHealthWiring({
  store,
  fs: healthFs,
  root: defaultSessionsRoot(),
  timer: nodeTimer,
  now: () => Date.now(),
  thresholds: config.thresholds,
  logger,
  sources: healthSources,
});
// Stats drawer (R26): polls its session at the health interval only while the drawer is open.
stats = createStatsController({
  source: store,
  locator: healthSources.locator,
  reader: healthSources.reader,
  timer: nodeTimer,
  focus: createNodeFocusSignal(logger),
  origins: sessionOrigins,
  onValues: () => {
    renderer?.redrawStats();
    modelMarquee?.sync();
  },
  logger,
});
const statsController = stats;

// Model frames are cached per label.
const modelFrames = createModelFrameCache(STATS_MODEL_TITLE, statsFrameUri);
// Drawn from the frozen registry layout the store routes on, so contributed pages are drawn too (X9).
renderer = createLayoutRenderer(drawers, {
  deck,
  registry: keyRegistry,
  phase: SHIPPED_PHASE,
  library,
  getMood: () => store.getSnapshot().mood,
  logger,
  imageFor: createKeyImageResolver({
    keysDir: generatedKeysDir(pluginDir),
    readFile: (path) => readFileSync(path),
    statImage: statsImageFor(() => statsController.values(), config.thresholds, {
      frameUri: statsFrameUri,
      modelFrames: (label) => modelFrames.get(label),
    }),
  }),
});
// One timer for the scrolling model name. It draws only while the Stats drawer is open, idle and the key is visible.
modelMarquee = createModelMarquee({
  timer: nodeTimer,
  target: () => {
    const { router } = store.getSnapshot();
    return router.mode === "idle" && router.drawer === "stats" ? renderer?.statsModelPos() : undefined;
  },
  frames: () => modelFrames.get(statsController.values().model),
  draw: (pos, svg) => {
    const uri = `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
    deck.setImage(pos, uri).catch(() => undefined);
  },
});
renderer.attachScheduler(
  createSceneScheduler({
    clock: { setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (h) => clearInterval(h as NodeJS.Timeout) },
    library,
    deck,
    getView: () => (renderer as Renderer).getView(),
    getMood: () => store.getSnapshot().mood,
    logger,
    intervalMs: config.sceneFrameIntervalMs,
  }),
);

const stopFlow = createStopComposition({
  store,
  cancelAnimation: () => renderer?.cancelAnimation(),
});
const phoneReceiver = createPhoneReceiver({
  receiverPort: config.receiverPort,
  receiverToken: config.receiverToken,
});
const phoneSetupFlow = createPhoneSetupFlow({
  receiverPort: config.receiverPort,
  receiverToken: config.receiverToken,
  configPath,
  getIdentity: async () => ({
    localHostName: await automation.localHostName(),
    lanIpv4Addresses: lanIpv4Addresses(networkInterfaces()),
  }),
  presentation: automation,
});
const askKiroComposition = createAskKiroComposition({
  automation,
  activeFile: () => automation.activeKiroFilePath(),
  config,
  logger,
  phoneReceiver,
  phoneRecEnvironment: {
    localHostName: () => automation.localHostName(),
    networkInterfaces,
    executableResolver: automation.executableResolver,
  },
  phoneSetupFlow,
  additionalFlows: new Map([
    ["stop", stopFlow],
    ["term-to-chat", createTermToChatFlow(automation)],
    // A Stats key press refreshes the values at once (R26.8).
    ...createStatsFlows(statsController),
    // Verified Sessions shortcuts only (R25.4); activation-only focus, no Cmd+L.
    ...createSessionShortcutFlows(automation, createChatFocusStrategy(automation, config), undefined, () => store.markNewSession()),
  ]),
});
const actionRunner = askKiroComposition.runner;
const phoneGesture = new PhoneRecGesture({
  capture: () => actionRunner.run("rec.phone"),
  setup: () => actionRunner.run("rec.phone-setup"),
  onResult: (result, pos) => void applyFlowFeedback(deck, pos, result),
});

streamDeck.actions.registerAction(
  new SlotAction({
    store,
    registry: keyRegistry,
    deck,
    runner: actionRunner,
    contributions,
    phoneGesture,
    onKeyVisible: (pos) => {
      renderer?.renderPosition(pos);
      modelMarquee?.sync();
    },
  }),
);

library.preload(store.getSnapshot().mood);
/** One info line per work start or stop, so a stuck working screen can be traced. Id prefix only, no prompt text. */
function logWork(kind: "start" | "stop", source: "hook" | "watcher", id: string): void {
  logger.info(`work ${kind} source=${source} session=${id.replace(/^sess_/, "").slice(0, 8)}`);
}
// CLI and Kiro Crew sessions never drive the working screen, mood or Stats (IDE and unknown origins pass through).
const hookGate = createOriginGate({
  classifier: sessionOrigins,
  logger,
  onSubmit: (id, cwd) => {
    store.hookEvent(cwd === undefined ? { type: "SUBMIT", id } : { type: "SUBMIT", id, cwd });
  },
  onStop: (id) => {
    store.hookEvent({ type: "STOP_HOOK", id });
  },
});
// Spec sessions send no UserPromptSubmit hook, so open turns in messages.jsonl are a fallback signal.
// It runs through the same origin gate; a duplicate of a hook event only refreshes the same session.
const turnWatcher = createTurnWatcher({
  fs: healthFs,
  root: defaultSessionsRoot(),
  now: () => Date.now(),
  isExcludedSession: isCrewSession,
  permissionKind: "tool_approval",
  onPermissions: (ids) => sessionsApproval.set(ids),
  onStart: (id) => {
    logWork("start", "watcher", id);
    void hookGate.onSubmit(id);
  },
  onEnd: (id) => {
    logWork("stop", "watcher", id);
    void hookGate.onStop(id);
  },
});
setInterval(() => turnWatcher.poll(), DEFAULT_TURN_POLL_INTERVAL_MS).unref();
ensureHooksOnStart({ home: homedir(), port: config.httpPort, templatePath: shippedTemplatePath(pluginDir), logger });
const hookServer = createHookServer({
  port: config.httpPort,
  logger,
  // Events from every workspace count (Open Question 17); cwd is session metadata only.
  onSubmit: (id, cwd) => {
    logWork("start", "hook", id);
    return cwd === undefined ? hookGate.onSubmit(id) : hookGate.onSubmit(id, cwd);
  },
  onStop: (id, cwd) => {
    logWork("stop", "hook", id);
    return cwd === undefined ? hookGate.onStop(id) : hookGate.onStop(id, cwd);
  },
});
void hookServer.start().then((listening) => {
  if (listening) logger.info(`Hook server listening on 127.0.0.1:${hookServer.port() ?? config.httpPort}`);
  else logger.error(`Hook server could not bind port ${config.httpPort}`);
});

// Launch of the monitored app (manifest ApplicationsToMonitor) switches classic decks (R28.2).
const profileManager = new ProfileManager({
  getDevices: () => Array.from(streamDeck.devices),
  switchToProfile: (deviceId, profile) => streamDeck.profiles.switchToProfile(deviceId, profile),
  logger,
});
streamDeck.system.onApplicationDidLaunch(() => void profileManager.onApplicationLaunch());

setInterval(() => store.tick(), TICK_INTERVAL_MS).unref();

// The CLI watcher starts after the store and the renderer exist and stops when the process exits.
cliDrawer.start();
process.once("exit", () => cliDrawer.stop());
// The Crew poller runs while the plugin runs, also with the drawer closed (Requirement 2.4).
crewDrawer.start();
process.once("exit", () => crewDrawer.stop());

void streamDeck.connect();
