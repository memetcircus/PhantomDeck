import { homedir } from "node:os";
import { join } from "node:path";
import { normalTileSvg, valueLine } from "@phantomdeck/core";
import type { CliDrawerDeps, CliDrawerHandle, CliWatchPorts } from "./index";
import { CLI_DRAWER } from "./drawer/layout";
import { createCliDrawer, createFreshLive, createSendPipeline, type SendPipeline } from "./drawer/cli-drawer";
import { createCardPressFlow } from "./drawer/card-press";
import { createApprovalPulse } from "./drawer/approval-pulse";
import { createCardRenderer, pulseFrames, tangentFrames, voicePendingSvg, voiceRecSvg } from "./drawer/card-renderer";
import { createTangentKey, type TangentKey } from "./drawer/tangent-key";
import type { TangentKeyView } from "./model/tangent";
import { createVoiceKey, type VoiceKey } from "./drawer/voice-key";
import { type CliLog, createCliLog } from "./drawer/logging";
import { createNewSessionFlow } from "./drawer/new-session";
import { createSlotView } from "./drawer/slot-view";
import { type CliWatcher, createCliWatcher } from "./drawer/watcher";
import { createLeaseReader, type LeaseReader, processIsAlive } from "./io/lease-reader";
import { createLogTracker, type LogTracker } from "./io/log-tracker";
import { createProcessResolver } from "./io/process-resolver";
import { createSessionJsonReader } from "./io/session-json";
import { createSessionLocator, type SessionLocator } from "./io/session-locator";
import { createPastScanner } from "./io/past-scanner";
import { createPastResumeFlow } from "./drawer/past-resume";
import type { SettingsStore } from "./io/settings";
import { createHoldStopFlow, type HoldStopDeps } from "./drawer/hold-stop";
import { EMPTY_LOG_STATE } from "./model/log-records";
import { createModelDrawer, type ModelDrawer, peekSendTarget } from "./drawer/model-drawer";
import { createHiddenModelsReader } from "./io/hidden-models";
import { createCatalogueLoader } from "./io/model-catalogue";

/** Build the `CliWatcher` over the watch ports. */
export function createWatcherFromPorts(
  watch: CliWatchPorts,
  deps: Pick<CliDrawerDeps, "timer" | "now">,
  home: string,
  log: CliLog,
  leases: LeaseReader = createLeaseReader({
    fs: watch.fs,
    home,
    log,
    ...(watch.isAlive === undefined ? {} : { isAlive: watch.isAlive }),
  }),
  shared: { locator?: SessionLocator; logs?: LogTracker; settings?: Pick<SettingsStore, "load"> } = {},
): CliWatcher {
  const settings = shared.settings;
  const { fs } = watch;
  return createCliWatcher({
    timer: deps.timer,
    now: deps.now,
    leases,
    locator: shared.locator ?? createSessionLocator({ fs, home }),
    sessionJson: createSessionJsonReader({ fs, log }),
    processes: createProcessResolver({ now: deps.now, exec: watch.exec, log }),
    logs: shared.logs ?? createLogTracker({ fs: watch.logFs, log }),
    fs,
    ...(watch.listTabs === undefined ? {} : { listTabs: watch.listTabs }),
    past: createPastScanner({ fs, home, log }),
    ...(settings === undefined ? {} : { pastFilter: async () => (await settings.load()).pastSessionsFolder }),
    log,
  });
}

const svgUri = (svg: string): string => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

/**
 * The Voice key images, each built once: `REC` over the `voice` art, and the
 * normal image the key gets back while the drawer is shown (the art, else a
 * `Voice` tile with the bone frame).
 */
export function voiceImages(
  artUri: () => string | undefined,
  frameUri: () => string | undefined,
): { recImage: () => string; pendingImage: () => string; normalImage: () => string } {
  let rec: string | undefined;
  let pending: string | undefined;
  let normal: string | undefined;
  return {
    recImage: () => (rec ??= svgUri(voiceRecSvg(artUri(), frameUri()))),
    pendingImage: () => (pending ??= svgUri(voicePendingSvg(artUri(), frameUri()))),
    normalImage: () => (normal ??= artUri() ?? svgUri(normalTileSvg(valueLine("Voice", 24, 72, 80), frameUri()))),
  };
}

/**
 * The Tangent key frames per view as data URIs, each set built once: the
 * `tanjent` art when off with no activity, else the generated tiles.
 */
export function tangentImages(
  artUri: () => string | undefined,
  frameUri: () => string | undefined,
): (view: TangentKeyView) => readonly string[] {
  const cache = new Map<string, readonly string[]>();
  return (view) => {
    const key = `${view.on ? "on" : "off"}:${view.activity}`;
    let hit = cache.get(key);
    if (hit === undefined) {
      const art = artUri();
      const svgs = tangentFrames(view, art, frameUri());
      const byFrame = new Map<string, string>();
      hit = svgs.map((svg) => {
        let u = byFrame.get(svg);
        if (u === undefined) {
          u = svgUri(svg);
          byFrame.set(svg, u);
        }
        return u;
      });
      // Off with no activity is the plain art PNG itself.
      if (!view.on && view.activity === "none" && art !== undefined) hit = [art];
      cache.set(key, hit);
    }
    return hit;
  };
}

/** The Approval_Pulse frames as data URIs, built once on first use. */
export function pulseImages(artUri: () => string | undefined, frameUri: () => string | undefined): () => readonly string[] {
  let frames: readonly string[] | undefined;
  return () => (frames ??= pulseFrames(artUri(), frameUri()).map(svgUri));
}

/**
 * Contribute the Kiro_CLI_Drawer synchronously (R1.1), before the plugin
 * creates the DeckStore. The returned handle starts and stops the
 * `CliWatcher`. Without `ports.watch` (asset build, check-layout, tests)
 * there is no watcher and both do nothing.
 */
export function installCliDrawer(deps: CliDrawerDeps): CliDrawerHandle {
  const ports = deps.ports;
  const log = createCliLog(deps.logger);
  const home = deps.home ?? homedir();
  const newSession =
    ports === undefined
      ? undefined
      : createNewSessionFlow({
          folder: ports.folder,
          terminal: ports.terminal,
          settings: ports.settings,
          resolveTool: deps.resolveTool,
          notify: deps.notify,
          log,
          home,
          ...(ports.isDirectory === undefined ? {} : { isDirectory: ports.isDirectory }),
        });
  const watch = ports?.watch;
  // One lease reader for the watcher and the send pipeline's fresh check.
  const leases =
    watch === undefined
      ? undefined
      : createLeaseReader({ fs: watch.fs, home, log, ...(watch.isAlive === undefined ? {} : { isAlive: watch.isAlive }) });
  // One locator and one LogTracker for the watcher and the Fresh_Log_Read (R32.6).
  const locator = watch === undefined ? undefined : createSessionLocator({ fs: watch.fs, home });
  const logs = watch === undefined ? undefined : createLogTracker({ fs: watch.logFs, log });
  const watcher =
    watch === undefined || leases === undefined
      ? undefined
      : createWatcherFromPorts(watch, deps, home, log, leases, {
          ...(locator === undefined ? {} : { locator }),
          ...(logs === undefined ? {} : { logs }),
          ...(ports === undefined ? {} : { settings: ports.settings }),
        });
  const frameUri = deps.frameUri ?? (() => undefined);
  const slots = watcher === undefined ? undefined : createSlotView({ watcher, renderer: createCardRenderer({ frameUri }) });
  const cardPress =
    ports === undefined || watcher === undefined
      ? undefined
      : createCardPressFlow({
          snapshot: () => watcher.snapshot(),
          terminal: ports.terminal,
          notify: deps.notify,
          log,
          resume: createPastResumeFlow({
            terminal: ports.terminal,
            settings: ports.settings,
            resolveTool: deps.resolveTool,
            notify: deps.notify,
            log,
            home,
            ...(ports.isDirectory === undefined ? {} : { isDirectory: ports.isDirectory }),
          }),
        });
  const delay = (ms: number): Promise<void> =>
    new Promise<void>((resolve) => {
      deps.timer.setTimeout(resolve, ms);
    });
  const send: SendPipeline | undefined =
    ports?.keystroke === undefined || watcher === undefined || leases === undefined
      ? undefined
      : createSendPipeline({
          snapshot: () => watcher.snapshot(),
          terminal: ports.terminal,
          keystroke: ports.keystroke,
          liveNow: createFreshLive(leases, () => watcher.snapshot(), watch?.isAlive ?? processIsAlive),
          delay,
          notify: deps.notify,
          log,
        });
  // Fresh_Log_Read: the parent's and each Tangent_Child's messages.jsonl, read now (R32.6).
  const freshLogs: HoldStopDeps["freshLogs"] | undefined =
    locator === undefined || logs === undefined
      ? undefined
      : async (session) => {
          const ids = [session.sessionId, ...session.children.map((c) => c.sessionId)];
          const dirs = await Promise.all(ids.map((id) => locator.locate(id)));
          const paths = dirs.map((dir) => (dir === null ? null : join(dir, "messages.jsonl")));
          const states = await logs.refresh(paths.filter((p): p is string => p !== null));
          let k = 0;
          return paths.map((p) => (p === null ? EMPTY_LOG_STATE : states[k++]!));
        };
  const holdStop =
    ports?.keystroke === undefined ||
    watcher === undefined ||
    leases === undefined ||
    cardPress === undefined ||
    slots === undefined ||
    freshLogs === undefined
      ? undefined
      : createHoldStopFlow({
          snapshot: () => watcher.snapshot(),
          terminal: ports.terminal,
          keystroke: ports.keystroke,
          liveNow: createFreshLive(leases, () => watcher.snapshot(), watch?.isAlive ?? processIsAlive),
          freshLogs,
          shortPress: cardPress,
          flash: (keyId) => slots.flash(keyId),
          delay,
          now: deps.now,
          notify: deps.notify,
          log,
        });
  const voice: VoiceKey | undefined =
    send === undefined || watcher === undefined
      ? undefined
      : createVoiceKey({ send, now: deps.now, watcher, notify: deps.notify, ...(deps.hasAudioInput === undefined ? {} : { hasAudioInput: deps.hasAudioInput }), ...voiceImages(deps.voiceArtUri ?? (() => undefined), frameUri) });
  const tangent: TangentKey | undefined =
    send === undefined || watcher === undefined
      ? undefined
      : createTangentKey({ send, now: deps.now, watcher, frames: tangentImages(deps.tangentArtUri ?? (() => undefined), frameUri) });
  // Model_Drawer (R19, R20): the catalogue through the watch exec port, the current model read fresh.
  const modelJson = watch === undefined ? undefined : createSessionJsonReader({ fs: watch.fs, log });
  const model: ModelDrawer | undefined =
    ports === undefined ||
    send === undefined ||
    watcher === undefined ||
    watch === undefined ||
    locator === undefined ||
    modelJson === undefined
      ? undefined
      : createModelDrawer({
          loader: createCatalogueLoader({ exec: watch.exec, resolveTool: deps.resolveTool, home, now: deps.now, notify: deps.notify, log }),
          send,
          hiddenModels: createHiddenModelsReader({ fs: watch.fs, home, log }),
          target: peekSendTarget(ports.terminal, () => watcher.snapshot()),
          readModelId: async (sessionId) => {
            const dir = await locator.locate(sessionId);
            return dir === null ? null : ((await modelJson.readSessionJson(dir))?.modelId ?? null);
          },
          frameUri,
        });
  // Approval_Pulse (R23): the watcher's waiting flag drives the core alert and the opener pulse.
  const pulse =
    watcher === undefined
      ? undefined
      : createApprovalPulse({
          watcher,
          frames: pulseImages(deps.kiroCliArtUri ?? (() => undefined), frameUri),
          // The opener is always live on the Working_Screen (see `start`), so a waiting change only plays or stops the pulse.
          alert: () => deps.host.setAlert(CLI_DRAWER, true),
        });
  deps.registry.contributeDrawer(
    createCliDrawer({
      ...(newSession === undefined ? {} : { newSession }),
      ...(watcher === undefined ? {} : { onDrawerOpen: (open: boolean) => watcher.setDrawerOpen(open) }),
      ...(slots === undefined ? {} : { slots }),
      ...(cardPress === undefined ? {} : { cardPress }),
      ...(holdStop === undefined ? {} : { holdStop }),
      ...(send === undefined ? {} : { send }),
      ...(voice === undefined ? {} : { voice }),
      ...(tangent === undefined ? {} : { tangent }),
      ...(model === undefined ? {} : { model }),
      ...(pulse === undefined ? {} : { pulse }),
    }),
  );
  return {
    start(): void {
      // The Kiro CLI opener stays live on the IDE Working_Screen at all times (owner decision 2026-11-18), so the
      // CLI drawer can be used while the IDE works. The Approval_Pulse still plays only while a CLI approval waits.
      deps.host.setAlert(CLI_DRAWER, true);
      watcher?.start();
    },
    stop(): void {
      watcher?.stop();
    },
    ...(watcher === undefined ? {} : { watcher }),
  };
}
