import { homedir } from "node:os";
import { normalTileSvg, valueLine } from "@phantomdeck/core";
import type { CliDrawerDeps, CliDrawerHandle, CliWatchPorts } from "./index";
import { createCliDrawer, createFreshLive, createSendPipeline, type SendPipeline } from "./drawer/cli-drawer";
import { createCardPressFlow } from "./drawer/card-press";
import { createCardRenderer, voiceRecSvg } from "./drawer/card-renderer";
import { createVoiceKey, type VoiceKey } from "./drawer/voice-key";
import { type CliLog, createCliLog } from "./drawer/logging";
import { createNewSessionFlow } from "./drawer/new-session";
import { createSlotView } from "./drawer/slot-view";
import { type CliWatcher, createCliWatcher } from "./drawer/watcher";
import { createLeaseReader, type LeaseReader, processIsAlive } from "./io/lease-reader";
import { createLogTracker } from "./io/log-tracker";
import { createProcessResolver } from "./io/process-resolver";
import { createSessionJsonReader } from "./io/session-json";
import { createSessionLocator } from "./io/session-locator";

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
): CliWatcher {
  const { fs } = watch;
  return createCliWatcher({
    timer: deps.timer,
    now: deps.now,
    leases,
    locator: createSessionLocator({ fs, home }),
    sessionJson: createSessionJsonReader({ fs, log }),
    processes: createProcessResolver({ now: deps.now, exec: watch.exec, log }),
    logs: createLogTracker({ fs: watch.logFs, log }),
    fs,
    ...(watch.listTabs === undefined ? {} : { listTabs: watch.listTabs }),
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
): { recImage: () => string; normalImage: () => string } {
  let rec: string | undefined;
  let normal: string | undefined;
  return {
    recImage: () => (rec ??= svgUri(voiceRecSvg(artUri(), frameUri()))),
    normalImage: () => (normal ??= artUri() ?? svgUri(normalTileSvg(valueLine("Voice", 24, 72, 80), frameUri()))),
  };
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
  const watcher =
    watch === undefined || leases === undefined ? undefined : createWatcherFromPorts(watch, deps, home, log, leases);
  const frameUri = deps.frameUri ?? (() => undefined);
  const slots = watcher === undefined ? undefined : createSlotView({ watcher, renderer: createCardRenderer({ frameUri }) });
  const cardPress =
    ports === undefined || watcher === undefined
      ? undefined
      : createCardPressFlow({ snapshot: () => watcher.snapshot(), terminal: ports.terminal, notify: deps.notify, log });
  const send: SendPipeline | undefined =
    ports?.keystroke === undefined || watcher === undefined || leases === undefined
      ? undefined
      : createSendPipeline({
          snapshot: () => watcher.snapshot(),
          terminal: ports.terminal,
          keystroke: ports.keystroke,
          liveNow: createFreshLive(leases, () => watcher.snapshot(), watch?.isAlive ?? processIsAlive),
          delay: (ms) =>
            new Promise<void>((resolve) => {
              deps.timer.setTimeout(resolve, ms);
            }),
          notify: deps.notify,
          log,
        });
  const voice: VoiceKey | undefined =
    send === undefined || watcher === undefined
      ? undefined
      : createVoiceKey({ send, now: deps.now, watcher, ...voiceImages(deps.voiceArtUri ?? (() => undefined), frameUri) });
  deps.registry.contributeDrawer(
    createCliDrawer({
      ...(newSession === undefined ? {} : { newSession }),
      ...(watcher === undefined ? {} : { onDrawerOpen: (open: boolean) => watcher.setDrawerOpen(open) }),
      ...(slots === undefined ? {} : { slots }),
      ...(cardPress === undefined ? {} : { cardPress }),
      ...(send === undefined ? {} : { send }),
      ...(voice === undefined ? {} : { voice }),
    }),
  );
  return {
    start(): void {
      watcher?.start();
    },
    stop(): void {
      watcher?.stop();
    },
    ...(watcher === undefined ? {} : { watcher }),
  };
}
