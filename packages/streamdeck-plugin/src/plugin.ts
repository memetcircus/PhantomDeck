import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import streamDeck from "@elgato/streamdeck";
import {
  DrawerRegistry,
  DeckStore,
  KeyRegistry,
  LAYOUT,
  ACTION_IDS,
  Renderer,
  createHookServer,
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
  createStatsController,
  createStatsFlows,
  statsImageFor,
  loadConfig,
  sweepTempDirs,
  SHIPPED_PHASE,
} from "@phantomdeck/core";
import type { HealthPoller, Logger, StatsController } from "@phantomdeck/core";
import { PluginDeckPort } from "./deck-port";
import { generatedKeysDir, generatedScenesDir } from "./generated-dir";
import {
  createHealthSources,
  createHealthWiring,
  createNodeHealthFs,
  createNodeTimer,
  defaultSessionsRoot,
} from "./health-wiring";
import { MacAutomation } from "./mac-automation";
import { ProfileManager } from "./profile-manager";
import { SlotAction, applyFlowFeedback } from "./slot-action";
import { PhoneRecGesture } from "./phone-rec-gesture";
import { createAskKiroComposition } from "./ask-kiro-composition";
import { createStopComposition } from "./stop-composition";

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
const drawers = new DrawerRegistry(LAYOUT, {
  iconsDir: generatedKeysDir(pluginDir),
  flowIds: ACTION_IDS,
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

let lastEpoch = 0;
let lastWorkActive = false;
let renderer: Renderer | undefined;
let healthPoller: HealthPoller | undefined;
let stats: StatsController | undefined;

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
  },
});

// Session health polling over ~/.kiro/sessions. The thresholds come from the loaded config (R12.6).
const healthFs = createNodeHealthFs();
const nodeTimer = createNodeTimer();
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
  onValues: () => renderer?.redrawStats(),
  logger,
});
const statsController = stats;

renderer = new Renderer({
  deck,
  registry: keyRegistry,
  layout: LAYOUT,
  phase: SHIPPED_PHASE,
  library,
  getMood: () => store.getSnapshot().mood,
  imageFor: createKeyImageResolver({
    keysDir: generatedKeysDir(pluginDir),
    readFile: (path) => readFileSync(path),
    statImage: statsImageFor(() => statsController.values(), config.thresholds),
  }),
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
    ...createSessionShortcutFlows(automation, createChatFocusStrategy(automation, config)),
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
    phoneGesture,
    onKeyVisible: (pos) => renderer?.renderPosition(pos),
  }),
);

library.preload(store.getSnapshot().mood);
const hookServer = createHookServer({
  port: config.httpPort,
  logger,
  // Events from every workspace count (Open Question 17); cwd is session metadata only.
  onSubmit: (id, cwd) => {
    store.hookEvent(cwd === undefined ? { type: "SUBMIT", id } : { type: "SUBMIT", id, cwd });
  },
  onStop: (id) => {
    store.hookEvent({ type: "STOP_HOOK", id });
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

void streamDeck.connect();
