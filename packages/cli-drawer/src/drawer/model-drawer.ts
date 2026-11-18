/**
 * The Model_Drawer, sub-page `model` of the Kiro_CLI_Drawer (R19, R20;
 * design "Model drawer and catalogue").
 *
 * - The Model key press resets the drawer to its loading state and calls
 *   `nav.openSub('model')` (R19.1). The core draws the sub-page through
 *   `imageFor` (dark loading tiles, dimmed Up and Down), then calls `show`.
 * - `show` starts one load per open: the catalogue (cached by the loader for
 *   10 minutes, R20.5) and the current model, the `session.json` `modelId` of
 *   the Send_Target read fresh (R19.6). While loading, the cards are plain
 *   dark tiles that ignore presses (R20.6). A failed load leaves no card
 *   (R20.4; the loader notified).
 * - The opening page holds the current model and its card gets the outline;
 *   an id not in the list opens page 0 with no outline (R19.6, R19.7).
 * - Up and Down move one page and are dimmed and inert at the first and last
 *   page (R19.3, R19.4). A wide name scrolls (R19.5).
 * - Models hidden in the CLI picker (`/model edit`) are dropped from the
 *   cards, except the Send_Target's current model. The hidden list is read
 *   again on every open (`hiddenModels`), apart from the catalogue cache.
 * - A card press sends `/model <id>` through the send pipeline, only for an id
 *   of the loaded catalogue (`toModelId`, R17.4). On `sent` the sub-page stays
 *   open and the outline moves to the chosen card (owner decision 2026-11-18,
 *   R19.8); BACK returns to the Kiro_CLI_Drawer. A refusal also stays (R19.9). While dictated text waits in the Send_Target's input the
 *   pipeline refuses, like Compact.
 * - `hide` stops every card animation and drops the surface.
 *
 * Model names come from the user's own CLI, not from a session, and are
 * never logged here; the pipeline logs only the command name (R28.4).
 */
import type { DrawerNav, FlowResult, KeySurface } from "@phantomdeck/core";
import type { CatalogueLoader } from "../io/model-catalogue";
import type { TerminalPort } from "../mac/terminal-port";
import { type CatalogueItem, dropHidden, formatRate, modelShortName } from "../model/catalogue";
import { toModelId } from "../model/commands";
import { chooseSendTarget, type FrontTab } from "../model/guard";
import { canStep, clampPage, pageOfModel, pageSlots, stepPage } from "../model/paging";
import { buildModelCardFrames, modelFamily, pagerSvg } from "./card-renderer";
import { type SendOptions, type SendPipeline, sendFeedback } from "./cli-drawer";
import { MODEL_CARD_KEY_IDS, MODEL_KEY, MODEL_SUB } from "./layout";
import { CARD_TICK_MS, EMPTY_SLOT_IMAGE } from "./slot-view";
import type { CliSnapshot } from "./watcher";

const IGNORED: FlowResult = { feedback: "ignored" };
const svgUri = (svg: string): string => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
/** Most cached model card frame sets; the oldest is dropped beyond it. */
const MODEL_CARD_CACHE_LIMIT = 64;

/** Load phase of the open Model_Drawer. */
export type ModelDrawerPhase = "loading" | "ready" | "failed";

export interface ModelDrawerState {
  readonly phase: ModelDrawerPhase;
  readonly items: readonly CatalogueItem[];
  readonly page: number;
  /** The Send_Target's `modelId` read when the load started, or null. */
  readonly current: string | null;
}

export interface ModelDrawerDeps {
  loader: CatalogueLoader;
  send: SendPipeline;
  /** The Session_Id the next send would target, or null (no focus, no keystroke). */
  target: () => Promise<string | null>;
  /** The `modelId` of that session's `session.json`, read now. */
  readModelId: (sessionId: string) => Promise<string | null>;
  /** Ids hidden in the CLI picker, re-read on every open. Absent: nothing is hidden. */
  hiddenModels?: () => Promise<ReadonlySet<string>>;
  frameUri: () => string | undefined;
  intervalMs?: number;
}

export interface ModelDrawer {
  /** The Model key press: reset to loading and open the sub-page. */
  open(nav: DrawerNav): FlowResult;
  /** True for a key of the Model_Drawer this module handles (Up, Down, cards). */
  handles(keyId: string): boolean;
  press(keyId: string, nav: DrawerNav, options?: Pick<SendOptions, "dictationPending">): Promise<FlowResult> | FlowResult;
  imageFor(keyId: string): string | undefined;
  show(surface: KeySurface): void;
  hide(): void;
  state(): ModelDrawerState;
}

/**
 * The Session_Id of the Send_Target the next command send would choose
 * (`chooseSendTarget` on a fresh `frontTab`), without focusing anything. A
 * failing front tab read counts as no front tab, so the newest live session
 * with a tty stands in.
 */
export function peekSendTarget(
  terminal: Pick<TerminalPort, "frontTab">,
  snapshot: () => CliSnapshot,
): () => Promise<string | null> {
  return async () => {
    let front: FrontTab;
    try {
      front = await terminal.frontTab();
    } catch {
      front = { bundleId: null, tty: null };
    }
    const live = snapshot().live.map((s) => ({
      sessionId: s.sessionId,
      tty: s.tty,
      ambiguous: s.ambiguous,
      activityMs: s.activityMs,
      app: s.app,
    }));
    const choice = chooseSendTarget(front, live);
    return choice.kind === "none" ? null : choice.target.sessionId;
  };
}

export function createModelDrawer(deps: ModelDrawerDeps): ModelDrawer {
  const intervalMs = deps.intervalMs ?? CARD_TICK_MS;
  const cardIndex = new Map(MODEL_CARD_KEY_IDS.map((id, i) => [id, i]));
  let phase: ModelDrawerPhase = "loading";
  let items: readonly CatalogueItem[] = [];
  let page = 0;
  let current: string | null = null;
  /** False until `show` started this open's load (R20.5: at most one run per open). */
  let loadStarted = false;
  /** Bumped on every open, so a load of an earlier open changes nothing. */
  let openGen = 0;
  let surface: KeySurface | null = null;
  const frameCache = new Map<string, readonly string[]>();
  const pagerCache = new Map<string, string>();

  function cardFrames(item: CatalogueItem): readonly string[] {
    const spec = { name: modelShortName(item), rate: formatRate(item.rate_multiplier), current: item.model_id === current, modelId: item.model_id };
    const key = `${modelFamily(item.model_id)}\u0000${spec.current ? 1 : 0}\u0000${spec.rate}\u0000${spec.name}`;
    let hit = frameCache.get(key);
    if (hit === undefined) {
      const bySvg = new Map<string, string>();
      hit = buildModelCardFrames(spec, deps.frameUri()).frames.map((svg) => {
        let u = bySvg.get(svg);
        if (u === undefined) {
          u = svgUri(svg);
          bySvg.set(svg, u);
        }
        return u;
      });
      if (frameCache.size >= MODEL_CARD_CACHE_LIMIT) {
        const oldest = frameCache.keys().next().value;
        if (oldest !== undefined) frameCache.delete(oldest);
      }
      frameCache.set(key, hit);
    }
    return hit;
  }

  /** The 12 cards of the shown page; all null unless the catalogue is ready. */
  const slots = (): (CatalogueItem | null)[] => pageSlots(phase === "ready" ? items : [], page);

  const pagerActive = (dir: -1 | 1): boolean => phase === "ready" && canStep(page, items.length, dir);

  function pagerImage(dir: -1 | 1): string {
    const dimmed = !pagerActive(dir);
    const key = `${dir}:${dimmed ? 1 : 0}`;
    let hit = pagerCache.get(key);
    if (hit === undefined) {
      hit = svgUri(pagerSvg(dir === -1 ? "up" : "down", dimmed, deps.frameUri()));
      pagerCache.set(key, hit);
    }
    return hit;
  }

  function draw(): void {
    const target = surface;
    if (target === null || !target.isLive()) return;
    target.setImage(MODEL_KEY.up, pagerImage(-1));
    target.setImage(MODEL_KEY.down, pagerImage(1));
    slots().forEach((item, i) => {
      const keyId = MODEL_CARD_KEY_IDS[i]!;
      if (item === null) {
        target.stop(keyId);
        target.setImage(keyId, EMPTY_SLOT_IMAGE);
        return;
      }
      const frames = cardFrames(item);
      if (frames.length === 1) {
        target.stop(keyId);
        target.setImage(keyId, frames[0]!);
        return;
      }
      target.play(keyId, {
        intervalMs,
        frame: (tick) => frames[Number.isFinite(tick) && tick > 0 ? Math.floor(tick) % frames.length : 0]!,
      });
    });
  }

  async function readCurrent(): Promise<string | null> {
    try {
      const sessionId = await deps.target();
      return sessionId === null ? null : await deps.readModelId(sessionId);
    } catch {
      return null;
    }
  }

  async function load(gen: number): Promise<void> {
    const [loaded, modelId, hidden] = await Promise.all([
      deps.loader.load().catch(() => null),
      readCurrent(),
      (deps.hiddenModels?.() ?? Promise.resolve(new Set<string>())).catch(() => new Set<string>()),
    ]);
    if (gen !== openGen) return;
    current = modelId;
    if (loaded === null) {
      phase = "failed";
      items = [];
      page = 0;
    } else {
      phase = "ready";
      items = dropHidden(loaded, hidden, modelId);
      page = pageOfModel(items, current);
    }
    draw();
  }

  async function pressCard(index: number, nav: DrawerNav, options: Pick<SendOptions, "dictationPending">): Promise<FlowResult> {
    const item = slots()[index] ?? null;
    if (item === null) return IGNORED;
    const id = toModelId(item.model_id, items);
    if (id === null) return IGNORED;
    const outcome = await deps.send.send({ name: "model", id }, options);
    if (outcome.kind === "sent") {
      // The sub-page stays open; the outline follows the model just sent.
      current = item.model_id;
      draw();
    }
    return sendFeedback(outcome);
  }

  return {
    open(nav) {
      openGen += 1;
      phase = "loading";
      items = [];
      page = 0;
      current = null;
      loadStarted = false;
      nav.openSub(MODEL_SUB);
      return IGNORED;
    },
    handles(keyId) {
      return keyId === MODEL_KEY.up || keyId === MODEL_KEY.down || cardIndex.has(keyId);
    },
    press(keyId, nav, options = {}) {
      if (keyId === MODEL_KEY.up || keyId === MODEL_KEY.down) {
        const dir = keyId === MODEL_KEY.up ? -1 : 1;
        if (!pagerActive(dir)) return IGNORED;
        page = stepPage(page, items.length, dir);
        draw();
        return IGNORED;
      }
      const index = cardIndex.get(keyId);
      if (index === undefined || phase !== "ready") return IGNORED;
      return pressCard(index, nav, options);
    },
    imageFor(keyId) {
      if (keyId === MODEL_KEY.up) return pagerImage(-1);
      if (keyId === MODEL_KEY.down) return pagerImage(1);
      const index = cardIndex.get(keyId);
      if (index === undefined) return undefined;
      const item = slots()[index] ?? null;
      return item === null ? EMPTY_SLOT_IMAGE : cardFrames(item)[0];
    },
    show(next) {
      surface = next;
      if (!loadStarted) {
        loadStarted = true;
        void load(openGen);
      }
      // The core drew `imageFor`; a loaded page only needs its marquees started.
      if (phase !== "loading") draw();
    },
    hide() {
      const target = surface;
      surface = null;
      target?.stop();
    },
    state: () => ({ phase, items, page: clampPage(page, items.length), current }),
  };
}
