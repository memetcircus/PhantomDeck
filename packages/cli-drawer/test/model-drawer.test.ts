/**
 * Model_Drawer (task 7.2): the sub-page layout, the catalogue loader over a
 * fake ExecPort, model card images, and the drawer flows over the real send
 * pipeline with fake ports. Nothing is typed and no process starts.
 */
import { describe, expect, it, vi } from "vitest";
import {
  DrawerRegistry,
  LAYOUT,
  PAGE_SIZE,
  posIndex,
  type DrawerNav,
  type KeyDef,
  type KeySurface,
  type Pos,
} from "@phantomdeck/core";
import {
  buildModelCardFrames,
  CURRENT_OUTLINE,
  NAME_FONT_SIZE,
  pagerSvg,
  modelFamily,
  MODEL_FAMILY_BG,
  PAGER_BG,
  RATE_FONT_SIZE,
  RATE_Y,
  NAME_Y,
} from "../src/drawer/card-renderer";
import { createCliDrawer, createSendPipeline } from "../src/drawer/cli-drawer";
import { CLI_KEY, MODEL_CARD_KEY_IDS, MODEL_KEY, MODEL_SUB, MODEL_SUB_PAGE } from "../src/drawer/layout";
import { createCliLog } from "../src/drawer/logging";
import { createModelDrawer, peekSendTarget } from "../src/drawer/model-drawer";
import { CLI_MESSAGES } from "../src/drawer/notifications";
import { EMPTY_SLOT_IMAGE } from "../src/drawer/slot-view";
import { createVoiceKey } from "../src/drawer/voice-key";
import type { CliSnapshot, LiveSession } from "../src/drawer/watcher";
import { ExecError, type ExecPort } from "../src/io/exec";
import {
  CATALOGUE_TTL_MS,
  createCatalogueLoader,
  LIST_MODELS_MAX_BUFFER,
  LIST_MODELS_TIMEOUT_MS,
} from "../src/io/model-catalogue";
import type { KeystrokePort } from "../src/mac/keystroke-port";
import { TERMINAL_BUNDLE_IDS } from "../src/mac/scripts";
import type { FrontTabResult } from "../src/mac/terminal-port";
import type { CatalogueItem } from "../src/model/catalogue";
import type { GuardFailure } from "../src/model/guard";
import { createSilentLogger } from "@phantomdeck/core";
import { REGISTRY_OPTIONS } from "./helpers/deps";

const FRAME_URI = "data:image/png;base64,AAAA";
const HOME = "/Users/tester";
const KIRO = "/Users/tester/.local/bin/kiro-cli";
const A = "sess_11111111-1111-4111-8111-111111111111";
const ITERM = TERMINAL_BUNDLE_IDS.iterm2;
const log = createCliLog(createSilentLogger());

const at = (row: 0 | 1 | 2, col: 0 | 1 | 2 | 3 | 4): KeyDef => MODEL_SUB_PAGE[posIndex({ row, col } as Pos)]!;
const decode = (uri: string): string => Buffer.from(uri.replace(/^data:image\/svg\+xml;base64,/, ""), "base64").toString("utf8");
const items = (n: number): CatalogueItem[] =>
  Array.from({ length: n }, (_, i) => ({ model_id: `m-${i}`, model_name: `M${i}`, rate_multiplier: 1.3 }));
const stdoutOf = (list: CatalogueItem[]): string => JSON.stringify({ models: list, default_model: "auto" });
const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

describe("Model_Drawer sub-page layout (R19.1)", () => {
  it("every position matches the R19.1 table", () => {
    expect(MODEL_SUB_PAGE).toHaveLength(PAGE_SIZE);
    expect(at(0, 0).kind).toBe("back");
    expect(at(0, 0).id).toBe(MODEL_KEY.back);
    expect(at(1, 0).id).toBe(MODEL_KEY.up);
    expect(at(2, 0).id).toBe(MODEL_KEY.down);
    const cardPositions: Array<[0 | 1 | 2, 1 | 2 | 3 | 4]> = [];
    for (const r of [0, 1, 2] as const) for (const c of [1, 2, 3, 4] as const) cardPositions.push([r, c]);
    expect(cardPositions.map(([r, c]) => at(r, c).id)).toEqual(MODEL_CARD_KEY_IDS);
    for (const key of MODEL_SUB_PAGE) expect(key.availableFrom).toBe(2);
    for (const key of MODEL_SUB_PAGE.slice(1)) expect(key.kind).toBe("custom");
    expect([at(1, 0).label, at(2, 0).label]).toEqual(["Up", "Down"]);
  });
  it("passes core validation as the `model` sub-page of the contributed drawer, BACK at index 0", () => {
    const registry = new DrawerRegistry(LAYOUT, REGISTRY_OPTIONS);
    expect(() => registry.contributeDrawer(createCliDrawer())).not.toThrow();
    const layout = registry.freeze();
    expect(layout.subPages?.["kiro-cli"]?.[MODEL_SUB]?.map((k) => k.id)).toEqual(MODEL_SUB_PAGE.map((k) => k.id));
  });
});

function fakeExec(answers: Array<string | ExecError>) {
  const calls: { file: string; args: readonly string[]; options: unknown }[] = [];
  const exec: ExecPort = async (file, args, options) => {
    calls.push({ file, args, options });
    const a = answers.shift() ?? new ExecError("exit", 1, "");
    if (a instanceof ExecError) throw a;
    return { stdout: a, stderr: "" };
  };
  return { exec, calls };
}

function loaderWith(answers: Array<string | ExecError>, found = true) {
  let clock = 1_000_000;
  const { exec, calls } = fakeExec(answers);
  const notify = vi.fn(async (_t: string, _m: string) => {});
  const loader = createCatalogueLoader({
    exec,
    resolveTool: (name) => (found ? { status: "found", path: KIRO, source: "extra-dir" } : { status: "missing", name }),
    home: HOME,
    now: () => clock,
    notify,
    log,
  });
  return { loader, calls, notify, advance: (ms: number) => void (clock += ms) };
}

describe("catalogue loader (R20.1, R20.4, R20.5)", () => {
  it("runs the resolved kiro-cli with exactly chat --list-models -f json, cwd home, 8000 ms, 1 MiB", async () => {
    const { loader, calls } = loaderWith([stdoutOf(items(2))]);
    expect(await loader.load()).toEqual(items(2));
    expect(calls).toEqual([
      { file: KIRO, args: ["chat", "--list-models", "-f", "json"], options: { cwd: HOME, timeoutMs: 8000, maxBuffer: 1024 * 1024 } },
    ]);
    expect([LIST_MODELS_TIMEOUT_MS, LIST_MODELS_MAX_BUFFER]).toEqual([8000, 1048576]);
  });
  it("caches for 10 minutes and shares a run in flight", async () => {
    const { loader, calls, advance } = loaderWith([stdoutOf(items(1)), stdoutOf(items(3))]);
    const [a, b] = await Promise.all([loader.load(), loader.load()]);
    expect(a).toBe(b);
    expect(calls).toHaveLength(1);
    advance(CATALOGUE_TTL_MS - 1);
    expect(await loader.load()).toEqual(items(1));
    expect(calls).toHaveLength(1);
    advance(1);
    expect(await loader.load()).toEqual(items(3));
    expect(calls).toHaveLength(2);
  });
  it.each([
    ["timeout", new ExecError("timeout", null, "")],
    ["non-zero exit", new ExecError("exit", 2, "boom")],
    ["bad JSON", "not json"],
  ])("%s notifies once, caches nothing", async (_name, answer) => {
    const { loader, calls, notify } = loaderWith([answer, stdoutOf(items(1))]);
    expect(await loader.load()).toBeNull();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith("Kiro CLI", CLI_MESSAGES.modelsFailed);
    expect(loader.cached()).toBeNull();
    expect(await loader.load()).toEqual(items(1));
    expect(calls).toHaveLength(2);
  });
  it("a missing kiro-cli runs nothing and notifies", async () => {
    const { loader, calls, notify } = loaderWith([], false);
    expect(await loader.load()).toBeNull();
    expect(calls).toHaveLength(0);
    expect(notify).toHaveBeenCalledWith("Kiro CLI", CLI_MESSAGES.kiroCliMissing);
  });
});

/** Every `<text>` element with its x, anchor, size and content. */
function texts(svg: string): { x: number; anchor: string; size: number; body: string }[] {
  return [...svg.matchAll(/<text x="([\d.-]+)" y="[\d.]+"[^>]*text-anchor="(\w+)" font-size="(\d+)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({
    x: Number(m[1]),
    anchor: m[2]!,
    size: Number(m[3]),
    body: m[4]!,
  }));
}
function expectStatsRules(svg: string): void {
  expect(svg.startsWith("<svg ")).toBe(true);
  expect(svg).toContain('width="144" height="144" viewBox="0 0 144 144"');
  expect(svg).not.toContain("<tspan");
  expect(svg).not.toContain("clip-path");
  expect(svg.indexOf(`href="${FRAME_URI}"`)).toBeGreaterThan(Math.max(svg.lastIndexOf("</text>"), svg.lastIndexOf("<rect"), svg.lastIndexOf("<path")));
  expect(svg.endsWith("</svg>")).toBe(true);
}

describe("model card images (R19.5, R19.6)", () => {
  it("draws the short name and the rate, white, frame last", () => {
    const f = buildModelCardFrames({ name: "auto", rate: "1.3x", current: false }, FRAME_URI);
    expect(f.animated).toBe(false);
    expectStatsRules(f.frames[0]!);
    expect(texts(f.frames[0]!).map((t) => t.body)).toEqual(["auto", "1.3x"]);
    expect(f.frames[0]).toContain('fill="#ffffff"');
  });
  it("the outline only on the current model", () => {
    const on = buildModelCardFrames({ name: "auto", rate: "1x", current: true }, FRAME_URI).frames[0]!;
    const off = buildModelCardFrames({ name: "auto", rate: "1x", current: false }, FRAME_URI).frames[0]!;
    expect(on).toContain(`stroke="${CURRENT_OUTLINE.stroke}"`);
    expect(off).not.toContain(CURRENT_OUTLINE.stroke);
    expectStatsRules(on);
  });
  it("only a wide name scrolls, inside x 24..120", () => {
    expect(buildModelCardFrames({ name: "glm-5", rate: "", current: false }, FRAME_URI).animated).toBe(false);
    const f = buildModelCardFrames({ name: "claude-sonnet-5.5", rate: "1.3x", current: false }, FRAME_URI);
    expect(f.animated).toBe(true);
    const charW = 0.58 * NAME_FONT_SIZE;
    for (const svg of f.frames) {
      expectStatsRules(svg);
      for (const t of texts(svg).filter((t) => t.size === NAME_FONT_SIZE)) {
        expect(t.x).toBeGreaterThanOrEqual(24);
        expect(t.x + t.body.length * charW).toBeLessThanOrEqual(120 + 1e-6);
      }
      expect(texts(svg).at(-1)!.body).toBe("1.3x");
    }
  });
  it("escapes labels; an empty rate draws no rate line", () => {
    const svg = buildModelCardFrames({ name: `<a&>`, rate: "", current: false }, FRAME_URI).frames[0]!;
    expect(svg).toContain("&lt;a&amp;&gt;");
    expect(texts(svg)).toHaveLength(1);
  });
  it("Up and Down: dimmed adds the overlay under the frame", () => {
    const up = pagerSvg("up", false, FRAME_URI);
    const dim = pagerSvg("up", true, FRAME_URI);
    expectStatsRules(up);
    expectStatsRules(dim);
    expect(texts(up).map((t) => t.body)).toEqual(["Up"]);
    expect(texts(pagerSvg("down", false, FRAME_URI)).map((t) => t.body)).toEqual(["Down"]);
    expect(dim).toContain('fill-opacity="0.6"');
    expect(up).not.toContain('fill-opacity="0.6"');
  });
});

/** A fake surface recording the last image per key and the played keys. */
function fakeSurface() {
  const images = new Map<string, string>();
  const playing = new Set<string>();
  let live = true;
  const surface: KeySurface = {
    isLive: () => live,
    setImage: (k, i) => void images.set(k, i),
    play: (k, a) => {
      playing.add(k);
      images.set(k, a.frame(0));
    },
    stop: (k) => (k === undefined ? playing.clear() : void playing.delete(k)),
  };
  return { surface, images, playing, end: () => void (live = false) };
}

function setup(opts: { catalogue?: CatalogueItem[] | "fail"; modelId?: string | null; hidden?: () => ReadonlySet<string> } = {}) {
  const world = {
    sessions: [
      {
        sessionId: A,
        pid: 4242,
        tty: "ttys003",
        ambiguous: false,
        app: "iterm2",
        state: "idle",
        activityMs: 10,
        title: null,
        folder: null,
        modelId: null,
        children: [],
      } as LiveSession,
    ],
    front: { bundleId: ITERM, tty: "ttys003" } as FrontTabResult,
    send: "sent" as "sent" | GuardFailure,
    /** The lease is gone at the fresh check, so the Send_Guard fails `lease-gone`. */
    gone: false,
    modelId: opts.modelId === undefined ? "m-14" : opts.modelId,
  };
  const snapshot = (): CliSnapshot => ({ live: world.sessions, past: [], waiting: false });
  const sendFixed = vi.fn<KeystrokePort["sendFixed"]>(async () => world.send);
  const notify = vi.fn(async (_t: string, _m: string) => {});
  const terminal = {
    frontTab: async () => world.front,
    running: async () => new Set(["iterm2" as const]),
    focusTty: async () => "not-found" as const,
  };
  const send = createSendPipeline({
    snapshot,
    terminal,
    keystroke: { sendFixed },
    liveNow: async () => (world.gone ? [] : world.sessions).map((s) => ({ sessionId: s.sessionId, tty: s.tty })),
    delay: async () => {},
    notify,
    log,
  });
  const cat = opts.catalogue ?? items(23);
  const { exec, calls } = fakeExec(cat === "fail" ? [new ExecError("timeout", null, "")] : [stdoutOf(cat)]);
  const readModelId = vi.fn(async (_id: string) => world.modelId);
  const model = createModelDrawer({
    loader: createCatalogueLoader({
      exec,
      resolveTool: () => ({ status: "found", path: KIRO, source: "extra-dir" }),
      home: HOME,
      now: () => 0,
      notify,
      log,
    }),
    send,
    target: peekSendTarget(terminal, snapshot),
    readModelId,
    ...(opts.hidden === undefined ? {} : { hiddenModels: async () => opts.hidden!() }),
    frameUri: () => FRAME_URI,
  });
  const voice = createVoiceKey({
    send,
    now: () => 1_000_000,
    recImage: () => "REC",
    pendingImage: () => "SEND",
    normalImage: () => "VOICE",
  });
  const drawer = createCliDrawer({ send, voice, model });
  const nav = { close: vi.fn(), openSub: vi.fn(), closeSub: vi.fn() } satisfies DrawerNav;
  /** Model press, then the core draws the sub-page and calls onShow. */
  const open = async () => {
    await drawer.onPress(CLI_KEY.model, nav);
    const s = fakeSurface();
    drawer.onShow!({ sub: MODEL_SUB }, s.surface);
    await flush();
    return s;
  };
  return { world, drawer, model, nav, open, sendFixed, notify, calls, readModelId };
}

const card = (n: number) => MODEL_CARD_KEY_IDS[n - 1]!;

describe("Model key and Model_Drawer flows (R19, R20)", () => {
  it("the Model press opens the `model` sub-page; loading cards are dark tiles that ignore presses", async () => {
    const t = setup();
    expect(await t.drawer.onPress(CLI_KEY.model, t.nav)).toEqual({ feedback: "ignored" });
    expect(t.nav.openSub).toHaveBeenCalledWith(MODEL_SUB);
    expect(t.drawer.imageFor!(card(1))).toBe(EMPTY_SLOT_IMAGE);
    expect(await t.drawer.onPress(card(1), t.nav)).toEqual({ feedback: "ignored" });
    expect(t.sendFixed).not.toHaveBeenCalled();
    expect(decode(t.drawer.imageFor!(MODEL_KEY.up)!)).toContain('fill-opacity="0.6"');
  });

  it("opens on the page that holds the target's modelId and highlights that card, read fresh", async () => {
    const t = setup({ modelId: "m-14" });
    const s = await t.open();
    expect(t.readModelId).toHaveBeenCalledWith(A);
    expect(t.model.state()).toMatchObject({ phase: "ready", page: 1, current: "m-14" });
    // m-14 is card 3 of page 1.
    expect(decode(s.images.get(card(3))!)).toContain(CURRENT_OUTLINE.stroke);
    for (const n of [1, 2, 4, 5]) expect(decode(s.images.get(card(n))!)).not.toContain(CURRENT_OUTLINE.stroke);
    // 23 models: page 1 holds 11 cards, card 12 is empty.
    expect(s.images.get(card(12))).toBe(EMPTY_SLOT_IMAGE);
    expect(decode(s.images.get(MODEL_KEY.down)!)).toContain('fill-opacity="0.6"');
    expect(decode(s.images.get(MODEL_KEY.up)!)).not.toContain('fill-opacity="0.6"');
  });

  it("drops hidden models, keeps the hidden current model highlighted, pages the filtered list", async () => {
    const hidden = new Set(["m-0", "m-1", "m-2", "m-3", "m-4", "m-5", "m-6", "m-7", "m-8", "m-9", "m-14"]);
    const t = setup({ modelId: "m-14", hidden: () => hidden });
    const s = await t.open();
    // 23 models, 11 hidden, current m-14 kept: 13 remain, so 2 pages.
    const state = t.model.state();
    expect(state.items.map((i) => i.model_id)).toEqual(["m-10", "m-11", "m-12", "m-13", "m-14", "m-15", "m-16", "m-17", "m-18", "m-19", "m-20", "m-21", "m-22"]);
    expect(state.page).toBe(0);
    expect(decode(s.images.get(card(5))!)).toContain(CURRENT_OUTLINE.stroke);
    expect(decode(s.images.get(MODEL_KEY.down)!)).not.toContain('fill-opacity="0.6"');
  });
  it("re-reads the hidden list on every open", async () => {
    let hidden = new Set<string>();
    const t = setup({ modelId: null, hidden: () => hidden });
    await t.open();
    expect(t.model.state().items).toHaveLength(23);
    hidden = new Set(["m-0"]);
    await t.open();
    expect(t.model.state().items).toHaveLength(22);
  });
  it("an id not in the list opens page 0 with no highlight", async () => {
    const t = setup({ modelId: "gone" });
    const s = await t.open();
    expect(t.model.state().page).toBe(0);
    for (const id of MODEL_CARD_KEY_IDS) expect(s.images.get(id)).toBeDefined();
    for (const id of MODEL_CARD_KEY_IDS) expect(decode(s.images.get(id)!)).not.toContain(CURRENT_OUTLINE.stroke);
  });

  it("Up and Down page and are inert at the ends", async () => {
    const t = setup({ modelId: null });
    const s = await t.open();
    expect(await t.drawer.onPress(MODEL_KEY.up, t.nav)).toEqual({ feedback: "ignored" });
    expect(t.model.state().page).toBe(0);
    await t.drawer.onPress(MODEL_KEY.down, t.nav);
    expect(t.model.state().page).toBe(1);
    expect(decode(s.images.get(MODEL_KEY.down)!)).toContain('fill-opacity="0.6"');
    await t.drawer.onPress(MODEL_KEY.down, t.nav);
    expect(t.model.state().page).toBe(1);
    await t.drawer.onPress(MODEL_KEY.up, t.nav);
    expect(t.model.state().page).toBe(0);
    expect(t.calls).toHaveLength(1);
  });

  it("a card press sends `/model <id>`, stays in the sub-page and outlines the chosen card", async () => {
    const t = setup({ modelId: null });
    await t.open();
    expect(await t.drawer.onPress(card(2), t.nav)).toEqual({ feedback: "ok" });
    expect(t.sendFixed).toHaveBeenCalledTimes(1);
    expect(t.sendFixed.mock.calls[0]![0]).toEqual({ name: "model", id: "m-1" });
    expect(t.nav.closeSub).not.toHaveBeenCalled();
    expect(t.nav.close).not.toHaveBeenCalled();
    expect(t.model.state().current).toBe("m-1");
  });

  it("a guard failure sends nothing, notifies and stays in the sub-page", async () => {
    const t = setup({ modelId: null });
    await t.open();
    t.world.gone = true;
    expect(await t.drawer.onPress(card(1), t.nav)).toEqual({ feedback: "alert" });
    expect(t.sendFixed).not.toHaveBeenCalled();
    expect(t.nav.closeSub).not.toHaveBeenCalled();
    expect(t.notify).toHaveBeenCalledWith("Kiro CLI", CLI_MESSAGES.sessionEnded);
  });

  it("a failed load leaves no card, notifies once and ignores card presses", async () => {
    const t = setup({ catalogue: "fail" });
    const s = await t.open();
    expect(t.model.state().phase).toBe("failed");
    for (const id of MODEL_CARD_KEY_IDS) expect(s.images.get(id)).toBe(EMPTY_SLOT_IMAGE);
    expect(t.notify).toHaveBeenCalledTimes(1);
    expect(t.notify).toHaveBeenCalledWith("Kiro CLI", CLI_MESSAGES.modelsFailed);
    expect(await t.drawer.onPress(card(1), t.nav)).toEqual({ feedback: "ignored" });
  });

  it("one run per open; a later open within 10 minutes uses the cache", async () => {
    const t = setup();
    await t.open();
    t.drawer.onHide!();
    t.drawer.onShow!({ sub: MODEL_SUB }, fakeSurface().surface);
    await flush();
    await t.open();
    expect(t.calls).toHaveLength(1);
  });

  it("wide names play, hide stops them; the drawer page view does not touch the sub-page", async () => {
    const t = setup({ catalogue: [{ model_id: "claude-sonnet-5.5", model_name: "claude-sonnet-5.5", rate_multiplier: 1.3 }], modelId: null });
    const s = await t.open();
    expect(s.playing.has(card(1))).toBe(true);
    t.drawer.onHide!();
    expect(s.playing.size).toBe(0);
    const page = fakeSurface();
    t.drawer.onShow!({ sub: null }, page.surface);
    expect([...page.images.keys()].some((k) => k.startsWith("cli.model."))).toBe(false);
  });
});

describe("model card sizes and family colours", () => {
  it("maps model_id to a family", () => {
    expect(modelFamily("claude-sonnet-4.5")).toBe("claude");
    expect(modelFamily("gpt-5")).toBe("gpt");
    expect(modelFamily("grok-code-fast-1")).toBe("grok");
    expect(modelFamily("auto")).toBe("auto");
    for (const id of ["deepseek-3.2", "minimax-m2", "glm-5", "kimi-k2", "qwen3-coder", undefined]) expect(modelFamily(id)).toBe("other");
  });
  it("each family has its own background, and the cards use it", () => {
    const tops = Object.values(MODEL_FAMILY_BG).map((g) => g[0]);
    expect(new Set(tops).size).toBe(tops.length);
    for (const [id, fam] of [["claude-x", "claude"], ["gpt-5", "gpt"], ["grok-1", "grok"], ["auto", "auto"], ["glm-5", "other"]] as const) {
      const svg = buildModelCardFrames({ name: "m", rate: "1x", current: false, modelId: id }, FRAME_URI).frames[0]!;
      expect(svg).toContain(`stop-color="${MODEL_FAMILY_BG[fam][0]}"`);
    }
  });
  it("name is 28 px and the rate is bigger and lower, inside y 21..125", () => {
    const svg = buildModelCardFrames({ name: "auto", rate: "1.3x", current: false, modelId: "auto" }, FRAME_URI).frames[0]!;
    expect(NAME_FONT_SIZE).toBe(28);
    expect(RATE_FONT_SIZE).toBeGreaterThanOrEqual(22);
    expect(texts(svg).map((t) => t.size)).toEqual([28, RATE_FONT_SIZE]);
    expect(RATE_Y).toBeLessThanOrEqual(125);
    expect(NAME_Y).toBeGreaterThan(21 + 28 * 0.75);
  });
  it("Up and Down share one colour that differs from every family; dimmed is still darker", () => {
    const up = pagerSvg("up", false, FRAME_URI);
    expect(pagerSvg("down", false, FRAME_URI).match(/stop-color="(#\w+)"/g)![0]).toBe(up.match(/stop-color="(#\w+)"/g)![0]);
    for (const g of Object.values(MODEL_FAMILY_BG)) expect(g).not.toEqual(PAGER_BG);
    expect(pagerSvg("up", true, FRAME_URI)).toContain('fill="#000000" fill-opacity="0.6"');
  });
});
