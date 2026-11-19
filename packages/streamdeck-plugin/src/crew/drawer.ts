/**
 * The Crew_Drawer contribution (crew-sessions-drawer Requirements 1.3, 1.4,
 * 3.1 to 3.5; design "CrewDrawer contribution", "Approval pulse", "Offline rendering").
 *
 * - Page: BACK at index 0, `crew.slot-1` to `crew.slot-14` at 1 to 14.
 * - Cards are drawn with the cli-drawer card renderer from the poller
 *   snapshot. Each poll redraws only the slots whose card changed.
 * - A press (key-up, not a consumed hold) runs `kirocrew open <slot_key>`.
 *   The drawer stays open.
 * - A hold of `HOLD_MS` on a `working` or `waiting` card sends one
 *   `POST .../stop` through the StopGate (3 s per slot). A hold on an idle
 *   card is not consumed and acts as a press.
 * - Offline: one `offline` card in slot 1, the opener shows the dimmed art
 *   with `offline`, and every press and hold returns `ignored` with no
 *   Gateway call and no `kirocrew` run.
 * - There is no approve, reject, steer or prompt path.
 *
 * Card names may be session titles, so nothing here logs them.
 */
import {
  back,
  custom,
  emptyTileSvg,
  normalTileSvg,
  valueLine,
  type DrawerContribution,
  type FlowResult,
  type KeySurface,
  type Logger,
  type OpenerSurface,
  type Page,
} from "@phantomdeck/core";
import { HOLD_MS, type ApprovalPulse, type CardRenderer, type CardSpec } from "@phantomdeck/cli-drawer";
import type { CrewCommands } from "./commands";
import type { GatewayClient } from "./gateway-client";
import { CREW_CARD_COUNT, DAY_PALETTE, createStopGate, dateBadge, dayColorIndexes, type CrewCard, type StopGate } from "./model";
import type { CrewPoller } from "./poller";

export const CREW_DRAWER = "crew" as const;

export const crewSlotKeyId = (n: number): string => `crew.slot-${n}`;
export const CREW_SLOT_IDS: readonly string[] = Array.from({ length: CREW_CARD_COUNT }, (_, i) => crewSlotKeyId(i + 1));

/** BACK at (0,0), then 14 card slots row by row. Every key ships in phase 2. */
export const CREW_DRAWER_PAGE: Page = [
  { ...back(CREW_DRAWER), availableFrom: 2 },
  ...CREW_SLOT_IDS.map((id, i) => custom(id, `Crew ${i + 1}`, { phase: 2 })),
];

/** Card animation tick, the same as the CLI cards (`CARD_TICK_MS`). */
export const CREW_CARD_TICK_MS = 100;
/** The one card shown while offline: dimmed like a past CLI card, `offline` on the status line. */
export const OFFLINE_CARD: CardSpec = Object.freeze({ name: "Crew", state: "past", badge: "offline" });
export const OFFLINE_LABEL = "offline";
/** Interval of the one-frame offline opener image; one frame, so it is written once. */
const OFFLINE_FRAME_MS = 1000;
/** The CLI card `PAST_DIM` layer and status line (card-renderer), repeated here for the opener. */
const DIM = { fill: "#000000", opacity: 0.45 } as const;
const STATUS_Y = 114;
const STATUS_FONT_SIZE = 22;

const IGNORED: FlowResult = { feedback: "ignored" };
const OK: FlowResult = { feedback: "ok" };
const ALERT: FlowResult = { feedback: "alert" };

const svgUri = (svg: string): string => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
const EMPTY_IMAGE = svgUri(emptyTileSvg());

const artSvg = (artUri: string, overlay: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="144" height="144" viewBox="0 0 144 144">` +
  `<image x="0" y="0" width="144" height="144" href="${artUri}" xlink:href="${artUri}"/>` +
  overlay +
  `</svg>`;

/** The generated Crew opener tile, used when the `kiro_crew` art is missing. */
export function crewFallbackArt(frameUri: string | undefined): string {
  return svgUri(normalTileSvg(valueLine("Crew", 24, 72, 80), frameUri));
}

/** The offline opener image (Requirement 1.4): the Crew art under the dim layer with `offline`. */
export function offlineOpenerSvg(artUri: string): string {
  return artSvg(
    artUri,
    `<rect x="0" y="0" width="144" height="144" fill="${DIM.fill}" fill-opacity="${DIM.opacity}"/>` +
      valueLine(OFFLINE_LABEL, STATUS_FONT_SIZE, 72, STATUS_Y),
  );
}

type PollerView = Pick<CrewPoller, "snapshot" | "subscribe">;

/** What each slot shows: the card, the offline card in slot 1, or nothing. */
export function slotSpecs(snapshot: ReturnType<CrewPoller["snapshot"]>): (CardSpec | null)[] {
  const colors = dayColorIndexes(snapshot.cards.map((c) => c.activityMs));
  return CREW_SLOT_IDS.map((_, i) => {
    if (!snapshot.online) return i === 0 ? OFFLINE_CARD : null;
    const card = snapshot.cards[i];
    if (card === undefined) return null;
    const badge = dateBadge(card.activityMs);
    const color = colors[i];
    return {
      name: card.name,
      state: card.state,
      ...(badge === "" ? {} : { dateBadge: badge }),
      ...(color == null ? {} : { bg: DAY_PALETTE[color]! }),
    };
  });
}

const specKey = (spec: CardSpec | null): string => (spec === null ? "" : `${spec.state}\u0000${spec.name}\u0000${spec.badge ?? ""}\u0000${spec.dateBadge ?? ""}\u0000${spec.bg?.join(",") ?? ""}`);

export interface CrewSlotView {
  show(surface: KeySurface): void;
  hide(): void;
  /** The Stopped_Flash on a shown slot, then its card again. */
  flash(keyId: string): void;
  imageFor(keyId: string): string | undefined;
}

export function createCrewSlotView(opts: { poller: PollerView; renderer: CardRenderer; intervalMs?: number }): CrewSlotView {
  const { poller, renderer } = opts;
  const intervalMs = opts.intervalMs ?? CREW_CARD_TICK_MS;
  const index = new Map(CREW_SLOT_IDS.map((id, i) => [id, i]));
  const uris = new Map<string, readonly string[]>();
  let surface: KeySurface | null = null;
  let unsubscribe: (() => void) | null = null;
  let drawn: string[] = [];
  let current: (readonly string[] | null)[] = [];
  let flashes: (object | undefined)[] = [];
  const stopped: (string | undefined)[] = [];
  const stoppedUri = (phase: number): string => (stopped[phase] ??= svgUri(renderer.stoppedFrame(phase)));

  const framesOf = (spec: CardSpec): readonly string[] => {
    const key = specKey(spec);
    let hit = uris.get(key);
    if (hit === undefined) {
      const bySvg = new Map<string, string>();
      hit = renderer.frames(spec).frames.map((svg) => {
        let u = bySvg.get(svg);
        if (u === undefined) {
          u = svgUri(svg);
          bySvg.set(svg, u);
        }
        return u;
      });
      if (uris.size >= 64) {
        const oldest = uris.keys().next().value;
        if (oldest !== undefined) uris.delete(oldest);
      }
      uris.set(key, hit);
    }
    return hit;
  };

  const at = (frames: readonly string[], tick: number): string =>
    frames[Number.isFinite(tick) && tick > 0 ? Math.floor(tick) % frames.length : 0]!;

  function draw(target: KeySurface): void {
    slotSpecs(poller.snapshot()).forEach((spec, i) => {
      const keyId = CREW_SLOT_IDS[i]!;
      const key = specKey(spec);
      if (drawn[i] === key) return;
      drawn[i] = key;
      if (spec === null) {
        current[i] = null;
        flashes[i] = undefined;
        target.stop(keyId);
        target.setImage(keyId, EMPTY_IMAGE);
        return;
      }
      const frames = framesOf(spec);
      current[i] = frames;
      if (flashes[i] !== undefined) return;
      target.play(keyId, { intervalMs, frame: (tick) => at(frames, tick) });
    });
  }

  function hide(): void {
    unsubscribe?.();
    unsubscribe = null;
    const target = surface;
    surface = null;
    drawn = [];
    current = [];
    flashes = [];
    target?.stop();
  }

  return {
    show(next) {
      if (surface !== null) hide();
      surface = next;
      drawn = CREW_SLOT_IDS.map(() => "\u0001");
      current = CREW_SLOT_IDS.map(() => null);
      flashes = CREW_SLOT_IDS.map(() => undefined);
      draw(next);
      unsubscribe = poller.subscribe(() => {
        if (surface !== null && surface.isLive()) draw(surface);
      });
    },
    hide,
    flash(keyId) {
      const i = index.get(keyId);
      const target = surface;
      if (i === undefined || target === null || !target.isLive() || current[i] == null) return;
      const token = {};
      flashes[i] = token;
      // Two phases of 2 ticks each, 10 ticks in all (the CLI Stopped_Flash timing).
      target.play(keyId, {
        intervalMs,
        frame: (tick) => {
          const t = Number.isFinite(tick) && tick > 0 ? Math.floor(tick) : 0;
          if (t < 10) return stoppedUri(Math.floor(t / 2) % 2);
          if (flashes[i] === token) flashes[i] = undefined;
          const frames = current[i];
          return frames == null || frames.length === 0 ? EMPTY_IMAGE : frames[(t - 10) % frames.length]!;
        },
      });
    },
    imageFor(keyId) {
      const i = index.get(keyId);
      if (i === undefined) return undefined;
      const spec = slotSpecs(poller.snapshot())[i];
      return spec == null ? EMPTY_IMAGE : framesOf(spec)[0];
    },
  };
}

/**
 * The opener at (2,0): the Approval_Pulse while a visible row waits, the
 * offline image while offline, else the normal art. An online change
 * restarts the opener so neither image outlives its state.
 */
export interface CrewOpener {
  onOpenerShow(surface: OpenerSurface): void;
  onOpenerHide(): void;
  dispose(): void;
}

export function createCrewOpener(opts: {
  poller: PollerView;
  pulse: Pick<ApprovalPulse, "onOpenerShow" | "onOpenerHide">;
  offlineImage: () => string;
}): CrewOpener {
  const { poller, pulse } = opts;
  let surface: OpenerSurface | undefined;

  const showOn = (s: OpenerSurface): void => {
    pulse.onOpenerShow(s);
    if (!poller.snapshot().online && s.isLive()) {
      const image = opts.offlineImage();
      s.play({ intervalMs: OFFLINE_FRAME_MS, frame: () => image });
    }
  };

  const unsubscribe = poller.subscribe((change) => {
    if (!change.onlineChanged || surface === undefined || !surface.isLive()) return;
    surface.stop();
    showOn(surface);
  });

  return {
    onOpenerShow(s) {
      surface = s;
      showOn(s);
    },
    onOpenerHide() {
      surface = undefined;
      pulse.onOpenerHide();
    },
    dispose: unsubscribe,
  };
}

export interface CrewDrawerHandlers {
  readonly poller: PollerView;
  readonly slots: CrewSlotView;
  readonly opener?: Pick<CrewOpener, "onOpenerShow" | "onOpenerHide">;
  /** Absent: presses are ignored (asset build, check-layout). */
  readonly client?: Pick<GatewayClient, "stop">;
  readonly commands?: CrewCommands;
  readonly now: () => number;
  readonly logger: Logger;
  /** Default: a fresh StopGate. */
  readonly gate?: StopGate;
}

/** The card of a slot key while online, else undefined. */
function cardAt(poller: PollerView, index: Map<string, number>, keyId: string): CrewCard | undefined {
  const i = index.get(keyId);
  const snap = poller.snapshot();
  if (i === undefined || !snap.online) return undefined;
  return snap.cards[i];
}

export function createCrewDrawer(h: CrewDrawerHandlers): DrawerContribution {
  const index = new Map(CREW_SLOT_IDS.map((id, i) => [id, i]));
  const gate = h.gate ?? createStopGate();
  /** Per slot: whether the `onHold` of the current key-down consumed the hold. */
  const consumed = new Map<string, boolean>();

  const press = async (keyId: string): Promise<FlowResult> => {
    const card = cardAt(h.poller, index, keyId);
    if (card === undefined || h.commands === undefined) return IGNORED;
    return (await h.commands.open(card.slotKey)) ? OK : ALERT;
  };

  return {
    drawer: CREW_DRAWER,
    page: CREW_DRAWER_PAGE,
    // BACK is handled by the core; slots have a hold threshold, so the core never calls onPress for them.
    onPress: () => IGNORED,
    holdMsFor: (keyId) => (index.has(keyId) ? HOLD_MS : undefined),
    async onHold(keyId) {
      consumed.set(keyId, false);
      const card = cardAt(h.poller, index, keyId);
      if (card === undefined || h.client === undefined) return IGNORED;
      const decision = gate.decide(card.slotKey, card.state, h.now());
      if (decision === "not-active") return IGNORED;
      consumed.set(keyId, true);
      if (decision === "cooldown") {
        h.logger.info("crew stop refused (cooldown)");
        return ALERT;
      }
      const result = await h.client.stop(card.slotKey);
      if (!result.ok) {
        h.logger.info(`crew stop failed (${result.reason})`);
        return ALERT;
      }
      h.logger.info("crew stop sent");
      h.logger.debug("crew stop", { slotKey: card.slotKey });
      h.slots.flash(keyId);
      return IGNORED;
    },
    async onRelease(keyId, _nav, info) {
      if (!index.has(keyId)) return IGNORED;
      const wasConsumed = info.held && consumed.get(keyId) === true;
      consumed.delete(keyId);
      if (wasConsumed) return IGNORED;
      return press(keyId);
    },
    imageFor: (keyId) => h.slots.imageFor(keyId),
    onShow(_view, surface) {
      // No scene or ghost frame may overwrite the drawer.
      surface.stop();
      h.slots.show(surface);
    },
    onHide() {
      h.slots.hide();
    },
    ...(h.opener === undefined
      ? {}
      : {
          onOpenerShow: (surface: OpenerSurface) => h.opener!.onOpenerShow(surface),
          onOpenerHide: () => h.opener!.onOpenerHide(),
        }),
  };
}
