/**
 * Crew_Drawer wiring (crew-sessions-drawer design "Package placement").
 *
 * The plugin contributes the Crew_Drawer through `DrawerRegistry.contributeDrawer`
 * before `freeze()`, like the Kiro CLI drawer. The handle starts the
 * CrewPoller after the store exists; it polls while the plugin runs, also
 * with the drawer closed (Requirement 2.4).
 *
 * Without `exec` (asset build, check-layout) there is no Gateway client and
 * no poller: the drawer is Offline and every press is ignored.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import type { ContributionHost, DrawerRegistry, Logger, PollTimer } from "@phantomdeck/core";
import { createApprovalPulse, createCardRenderer, pulseFrames } from "@phantomdeck/cli-drawer";
import type { CliResolveTool, ExecPort } from "@phantomdeck/cli-drawer";
import { createCrewCommands } from "./crew/commands";
import {
  CREW_DRAWER,
  createCrewDrawer,
  createCrewOpener,
  createCrewSlotView,
  crewFallbackArt,
  offlineOpenerSvg,
} from "./crew/drawer";
import { createCrewLauncher } from "./crew/launch";
import { createNewSessionFlow } from "./crew/new-session";
import { createGatewayClient, type FetchFn } from "./crew/gateway-client";
import { createCrewPoller, createOfflinePoller, type CrewPoller } from "./crew/poller";

export { CREW_DRAWER } from "./crew/drawer";

export interface CrewDrawerDeps {
  readonly registry: DrawerRegistry;
  readonly host: Pick<ContributionHost, "setAlert">;
  readonly logger: Logger;
  readonly timer: Pick<PollTimer, "setTimeout" | "clearTimeout">;
  readonly now: () => number;
  /** Finds `kirocrew` (absolute path, no shell). */
  readonly resolveTool: CliResolveTool;
  /** The cli-drawer exec wrapper (`shell: false`). Absent: no Gateway calls and no `kirocrew` runs. */
  readonly exec?: ExecPort;
  /** Default: global `fetch`. */
  readonly fetch?: FetchFn;
  /** Bone frame data URI of the cards. */
  readonly frameUri?: () => string | undefined;
  /** The built `kiro_crew` opener art (144x144 PNG) as a data URI. */
  readonly crewArtUri?: () => string | undefined;
  /** The built `new_session` art (144x144 PNG) as a data URI, dimmed on the Crew New Session key while offline. */
  readonly newSessionArtUri?: () => string | undefined;
  /** Default: `os.homedir()`; `~/.local/bin` is searched first for `kirocrew`. */
  readonly home?: string;
}

export interface CrewDrawerHandle {
  start(): void;
  stop(): void;
  readonly poller: CrewPoller;
}

const svgUri = (svg: string): string => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

/**
 * `kirocrew` from `~/.local/bin` (where the Crew app links it), `/opt/homebrew/bin`, `/usr/local/bin`,
 * and only then PATH. A file or parent directory that is group- or world-writable is refused;
 * one fixed info line records that (no path). Undefined when missing.
 */
export function resolveKirocrew(resolveTool: CliResolveTool, home: string, logger?: Logger): string | undefined {
  const found = resolveTool("kirocrew", {
    knownDirs: [join(home, ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin"],
    rejectWritable: true,
    onRejected: () => logger?.info("crew: kirocrew candidate refused (writable location)"),
  });
  return found.status === "found" ? found.path : undefined;
}

/** Contribute the Crew_Drawer synchronously, before the store exists. */
export function installCrewDrawer(deps: CrewDrawerDeps): CrewDrawerHandle {
  const frameUri = deps.frameUri ?? (() => undefined);
  let art: string | undefined;
  const artUri = (): string => (art ??= deps.crewArtUri?.() ?? crewFallbackArt(frameUri()));

  let poller: CrewPoller;
  let client: ReturnType<typeof createGatewayClient> | undefined;
  let commands: ReturnType<typeof createCrewCommands> | undefined;
  if (deps.exec === undefined) {
    poller = createOfflinePoller();
  } else {
    const kirocrewPath = resolveKirocrew(deps.resolveTool, deps.home ?? homedir(), deps.logger);
    if (kirocrewPath === undefined) deps.logger.info("crew: kirocrew not found");
    client = createGatewayClient({
      kirocrewPath,
      exec: deps.exec,
      logger: deps.logger,
      ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }),
    });
    commands = createCrewCommands({ kirocrewPath, exec: deps.exec, logger: deps.logger });
    poller = createCrewPoller({ client, timer: deps.timer, logger: deps.logger, now: deps.now });
  }

  let pulseUris: readonly string[] | undefined;
  const pulse = createApprovalPulse({
    watcher: poller,
    frames: () => (pulseUris ??= pulseFrames(artUri(), frameUri()).map(svgUri)),
    // The opener is always live on the working screen (see `start`), so a waiting change only plays or stops the pulse.
    alert: () => deps.host.setAlert(CREW_DRAWER, true),
  });
  let offline: string | undefined;
  const opener = createCrewOpener({ poller, pulse, offlineImage: () => (offline ??= svgUri(offlineOpenerSvg(artUri()))) });
  let newArt: string | undefined;
  const newSessionArt = (): string => (newArt ??= deps.newSessionArtUri?.() ?? crewFallbackArt(frameUri(), "New"));
  const slots = createCrewSlotView({ poller, renderer: createCardRenderer({ frameUri }), newSessionArt });
  const newSession =
    client === undefined || commands === undefined
      ? undefined
      : createNewSessionFlow({ poller, client, commands, now: deps.now, logger: deps.logger });

  deps.registry.contributeDrawer(
    createCrewDrawer({
      poller,
      slots,
      opener,
      ...(client === undefined ? {} : { client }),
      ...(commands === undefined ? {} : { commands }),
      ...(newSession === undefined ? {} : { newSession }),
      ...(deps.exec === undefined ? {} : { onOpenerPress: createCrewLauncher({ poller, exec: deps.exec, now: deps.now, logger: deps.logger }) }),
      now: deps.now,
      logger: deps.logger,
    }),
  );
  return {
    start: () => {
      // Like the Kiro CLI key: (2,0) stays live on the working screen at all times (owner decision 2026-11-19).
      deps.host.setAlert(CREW_DRAWER, true);
      poller.start();
    },
    stop: () => poller.stop(),
    poller,
  };
}

/**
 * Contribute the Crew_Drawer. A refused contribution is logged and leaves
 * the core stub drawer in place, so the plugin still starts.
 */
export function installPluginCrewDrawer(deps: CrewDrawerDeps): CrewDrawerHandle {
  try {
    return installCrewDrawer(deps);
  } catch (err) {
    deps.logger.error("Kiro Crew drawer was not installed; the stub drawer stays");
    deps.logger.debug("Kiro Crew drawer install failure detail", err);
    const poller = createOfflinePoller();
    return { start: () => {}, stop: () => {}, poller };
  }
}
