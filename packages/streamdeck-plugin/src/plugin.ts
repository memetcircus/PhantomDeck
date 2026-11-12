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
  loadConfig,
  sweepTempDirs,
  SHIPPED_PHASE,
} from "@phantomdeck/core";
import type { HealthPoller, Logger } from "@phantomdeck/core";
import { PluginDeckPort } from "./deck-port";
import { generatedKeysDir, generatedScenesDir } from "./generated-dir";
import { createHealthWiring, createNodeHealthFs, createNodeTimer, defaultSessionsRoot } from "./health-wiring";
import { MacAutomation } from "./mac-automation";
import { ProfileManager } from "./profile-manager";
import { SlotAction, applyFlowFeedback } from "./slot-action";
import { PhoneRecGesture } from "./phone-rec-gesture";
import { createAskKiroComposition } from "./ask-kiro-composition";
import { createRepositoryRootProvider, createHookCwdTracker } from "./repository-roots";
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

const store: DeckStore = new DeckStore({
  registry: drawers,
  phase: SHIPPED_PHASE,
  now: () => Date.now(),
  work: { inactivityTimeoutMs: config.workTimeoutMs },
  onEffect: (effect) => logger.debug(`Action effect: ${effect.action}`),
  onChange: (snapshot) => {
    if (snapshot.workActive && !lastWorkActive) library.preload(snapshot.mood);
    lastWorkActive = snapshot.workActive;
    if (snapshot.epoch !== lastEpoch) {
      lastEpoch = snapshot.epoch;
      renderer?.applyView(snapshot.router);
    }
    // Starts and stops health polling with the work state (R11.7) and sets the mood (R12.7).
    healthPoller?.onSnapshot(snapshot);
  },
});

// Session health polling over ~/.kiro/sessions. The thresholds come from the loaded config (R12.6).
healthPoller = createHealthWiring({
  store,
  fs: createNodeHealthFs(),
  root: defaultSessionsRoot(),
  timer: createNodeTimer(),
  now: () => Date.now(),
  thresholds: config.thresholds,
  logger,
});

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
// The latest prompt hook working directory is usable only while its signal is current.
// It stays in memory and is never logged. Stop clears it because focus alone emits no hook.
const hookCwd = createHookCwdTracker();
const askKiroComposition = createAskKiroComposition({
  automation,
  repositoryRoots: createRepositoryRootProvider(hookCwd.current),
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
  onSubmit: (id, cwd) => {
    hookCwd.update(cwd);
    store.hookEvent({ type: "SUBMIT", id });
  },
  onStop: (id) => {
    hookCwd.clear();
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
