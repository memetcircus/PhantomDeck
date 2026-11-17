// Feature: phantomdeck-cli, Property 24: Contributed animations never outlive their view
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ContributionHost } from "../src/contrib/host";
import type { DrawerNav, KeySurface, OpenerSurface } from "../src/contrib/host";
import { KeyRegistry } from "../src/key-registry";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, back, custom, empty, posIndex, posOfIndex } from "../src/layout/types";
import type { KeyDef, Pos } from "../src/layout/types";
import { createSilentLogger } from "../src/logger";
import { Renderer } from "../src/renderer";
import { createSceneScheduler } from "../src/scene/scheduler";
import type { SceneLibrary } from "../src/scene/library";
import { DeckStore } from "../src/store";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const PHASE = 2;
const DRAWER = "kiro-cli" as const;
/** Contributed custom keys at page indices 1 to 4. */
const CUSTOM_KEYS = ["kiro-cli.p1", "kiro-cli.p2", "kiro-cli.p3", "kiro-cli.p4"] as const;
const SUB = "sub";
/** Custom keys of the sub-page `SUB` at indices 1 and 2 (X6). */
const SUB_KEYS = ["kiro-cli.s1", "kiro-cli.s2"] as const;
const OPENER_ID = "home.kiro-cli";
/** Ids the contributor may name: its own keys, a non-custom key of its page, a home key and its opener. */
const NAMED_KEYS = [...CUSTOM_KEYS, ...SUB_KEYS, `${DRAWER}.back`, `${DRAWER}.empty-7`, "home.stop", OPENER_ID] as const;
const INTERVALS = [100, 200] as const;
const OPENER_INDEX = LAYOUT.home.findIndex((k) => k.id === OPENER_ID);
const OPENER: Pos = posOfIndex(OPENER_INDEX);
const BACK: Pos = { row: 0, col: 0 };
const library: SceneLibrary = { frameCount: () => 3, tile: (_m, r, c, f) => `tile:${r}:${c}:${f}`, preload: () => {} };

function page(): KeyDef[] {
  const p: KeyDef[] = [back(DRAWER), ...CUSTOM_KEYS.map((id) => custom(id, id, { phase: 2 }))];
  while (p.length < 15) p.push(empty(`${DRAWER}.empty-${p.length}`));
  return p;
}

function subPage(): KeyDef[] {
  const p: KeyDef[] = [{ ...back(DRAWER), id: `${DRAWER}.${SUB}.back` }, ...SUB_KEYS.map((id) => custom(id, id, { phase: 2 }))];
  while (p.length < 15) p.push(empty(`${DRAWER}.${SUB}.empty-${p.length}`));
  return p;
}

/** Page position of each contributed custom key, with the page (null = drawer page) it is on. */
const CUSTOM_POS = new Map<string, { index: number; sub: string | null }>([
  ...CUSTOM_KEYS.map((id, i): [string, { index: number; sub: string | null }] => [id, { index: i + 1, sub: null }]),
  ...SUB_KEYS.map((id, i): [string, { index: number; sub: string | null }] => [id, { index: i + 1, sub: SUB }]),
]);

type Op =
  | { t: "press"; index: number }
  | { t: "openerPress" }
  | { t: "back" }
  | { t: "lose"; index: number }
  | { t: "appear"; index: number }
  | { t: "work"; start: boolean; session: number }
  | { t: "keyTick"; interval: number }
  | { t: "sceneTick" }
  | { t: "resolve"; pick: number; fail: boolean }
  | { t: "flush"; order: number[] }
  | { t: "contrib"; surface: number; call: "setImage" | "play" | "stop" | "stopAll"; key: number; interval: number }
  | { t: "lateClose"; pick: number }
  | { t: "nav"; pick: number; call: "openSub" | "closeSub" }
  | { t: "alert"; on: boolean }
  | { t: "opener"; surface: number; call: "play" | "stop" };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { arbitrary: fc.record({ t: fc.constant("press" as const), index: fc.nat(14) }), weight: 2 },
  { arbitrary: fc.constant({ t: "openerPress" as const }), weight: 6 },
  { arbitrary: fc.constant({ t: "back" as const }), weight: 4 },
  { arbitrary: fc.record({ t: fc.constant("lose" as const), index: fc.nat(14) }), weight: 1 },
  { arbitrary: fc.record({ t: fc.constant("appear" as const), index: fc.nat(14) }), weight: 2 },
  // Starts are rarer than ends, so runs leave the working screen often enough to reopen the drawer.
  {
    arbitrary: fc.record({ t: fc.constant("work" as const), start: fc.nat(2).map((n) => n === 0), session: fc.nat(1) }),
    weight: 2,
  },
  { arbitrary: fc.record({ t: fc.constant("keyTick" as const), interval: fc.nat(INTERVALS.length) }), weight: 6 },
  { arbitrary: fc.constant({ t: "sceneTick" as const }), weight: 1 },
  { arbitrary: fc.record({ t: fc.constant("resolve" as const), pick: fc.nat(), fail: fc.boolean() }), weight: 6 },
  { arbitrary: fc.record({ t: fc.constant("flush" as const), order: fc.array(fc.nat(), { minLength: 1, maxLength: 8 }) }), weight: 6 },
  {
    arbitrary: fc.record({
      t: fc.constant("contrib" as const),
      surface: fc.nat(),
      call: fc.constantFrom("setImage" as const, "play" as const, "stop" as const, "stopAll" as const),
      key: fc.nat(NAMED_KEYS.length - 1),
      interval: fc.nat(INTERVALS.length - 1),
    }),
    weight: 4,
  },
  { arbitrary: fc.record({ t: fc.constant("lateClose" as const), pick: fc.nat() }), weight: 1 },
  {
    arbitrary: fc.record({ t: fc.constant("nav" as const), pick: fc.nat(), call: fc.constantFrom("openSub" as const, "closeSub" as const) }),
    weight: 3,
  },
  { arbitrary: fc.record({ t: fc.constant("alert" as const), on: fc.boolean() }), weight: 3 },
  {
    arbitrary: fc.record({ t: fc.constant("opener" as const), surface: fc.nat(), call: fc.constantFrom("play" as const, "stop" as const) }),
    weight: 3,
  },
);

/** One write the recording deck received, with what was true at the moment it was issued. */
interface Write {
  index: number;
  image: string;
  /** Render epoch when the write was issued. */
  epoch: number;
}

/** Runs one op sequence against the real store, renderer, key animator and host. Returns the violations. */
async function run(
  initiallyMissing: number[],
  ops: Op[],
  holds: boolean[] = [true],
): Promise<{ violations: string[]; contributed: number; subWrites: number; openerWrites: number }> {
  const violations: string[] = [];
  let contributed = 0;
  let subWrites = 0;
  let openerWrites = 0;
  const drawers = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
  const keys = new KeyRegistry();

  /** Generation of each onShow; the frames and images a surface issues carry it. */
  const surfaces: { surface: KeySurface; gen: number }[] = [];
  const genEpoch: number[] = [];
  /** Sub-page each onShow generation showed (null = drawer page). */
  const genSub: (string | null)[] = [];
  let liveGen: number | null = null;
  /** Opener surfaces (X3), with the epoch of each onOpenerShow generation. */
  const openerSurfaces: { surface: OpenerSurface; gen: number }[] = [];
  const openerEpoch: number[] = [];
  let liveOpenerGen: number | null = null;
  const navs: DrawerNav[] = [];

  // Late binding: the renderer and store are created after the contribution.
  let renderer!: Renderer;
  let store!: DeckStore;

  const frameFor = (gen: number, keyId: string, salt: number) => (tick: number) =>
    `C:${gen}:${keyId}:${salt}:${Math.floor(tick / (1 + (salt % 2)))}`;

  drawers.contributeDrawer({
    drawer: DRAWER,
    page: page(),
    subPages: { [SUB]: subPage() },
    onPress: (_keyId, nav) => {
      navs.push(nav);
      return { feedback: "ok" };
    },
    onShow: (view, surface) => {
      const gen = genEpoch.length;
      genEpoch.push(renderer.epoch);
      genSub.push(view.sub);
      liveGen = gen;
      surfaces.push({ surface, gen });
      // Each view plays a different subset, so a track that outlived its view would sit on a key the next view leaves alone.
      const shownKeys: readonly string[] = view.sub === null ? CUSTOM_KEYS : SUB_KEYS;
      shownKeys.forEach((id, i) => {
        if ((gen + i) % 2 === 1) surface.setImage(id, `C:${gen}:${id}:static`);
        else surface.play(id, { intervalMs: INTERVALS[i % INTERVALS.length]!, frame: frameFor(gen, id, i) });
      });
    },
    onHide: () => {
      liveGen = null;
    },
    onOpenerShow: (surface) => {
      const gen = openerEpoch.length;
      openerEpoch.push(renderer.epoch);
      liveOpenerGen = gen;
      openerSurfaces.push({ surface, gen });
      if (gen % 2 === 0) surface.play({ intervalMs: INTERVALS[0], frame: (t) => `O:${gen}:${t % 3}` });
    },
    onOpenerHide: () => {
      liveOpenerGen = null;
    },
    imageFor: (id) => `S:${id}`,
  });
  const layout = drawers.freeze();

  // Recording deck: writes stay pending until a `resolve` op settles one, in random order.
  const pending: { resolve(): void; reject(e: Error): void }[] = [];
  let writes = 0;
  const record = (pos: Pos, image: string): Promise<void> => {
    const w: Write = { index: posIndex(pos), image, epoch: renderer.epoch };
    if (!keys.positions().some((p) => posIndex(p) === w.index)) {
      violations.push(`write to a key that is not visible: ${w.index} ${image}`);
    }
    if (image.startsWith("C:")) {
      contributed += 1;
      const [, genText, keyId] = image.split(":");
      const gen = Number(genText);
      const router = store.getSnapshot().router;
      if (liveGen !== gen) violations.push(`contributed write of ended view ${gen} (live ${String(liveGen)}): ${image}`);
      if (router.drawer !== DRAWER) violations.push(`contributed write while ${String(router.drawer)} / ${router.mode} is shown: ${image}`);
      if (genEpoch[gen] !== w.epoch) violations.push(`contributed write with epoch ${w.epoch}, view epoch ${genEpoch[gen]}: ${image}`);
      const at = CUSTOM_POS.get(keyId!);
      if (at?.index !== w.index) violations.push(`contributed write for ${keyId} at index ${w.index}`);
      if (at?.sub !== (router.sub ?? null) || genSub[gen] !== (router.sub ?? null)) {
        violations.push(`contributed write for ${keyId} while sub-page ${String(router.sub)} is shown: ${image}`);
      }
      if (at?.sub !== null) subWrites += 1;
    }
    const router = store.getSnapshot().router;
    const openerShown = router.drawer === null && (router.mode === "idle" || (router.alerts ?? []).includes(DRAWER));
    if (image.startsWith("O:")) {
      openerWrites += 1;
      const gen = Number(image.split(":")[1]);
      if (liveOpenerGen !== gen) violations.push(`opener write of ended view ${gen} (live ${String(liveOpenerGen)}): ${image}`);
      if (openerEpoch[gen] !== w.epoch) violations.push(`opener write with epoch ${w.epoch}, view epoch ${openerEpoch[gen]}: ${image}`);
      if (w.index !== OPENER_INDEX) violations.push(`opener write at index ${w.index}: ${image}`);
    }
    if ((image.startsWith("O:") || image.startsWith(`K:${OPENER_ID}:`)) && !openerShown) {
      violations.push(`opener write while ${String(router.drawer)} / ${router.mode} is shown: ${image}`);
    }
    // A held write waits for a `resolve` or `flush` op; the others settle on the next microtask.
    const held = holds[writes % holds.length]!;
    writes += 1;
    if (!held) return Promise.resolve();
    return new Promise<void>((resolve, reject) => pending.push({ resolve, reject }));
  };

  const keyIntervals = new Map<number, { ms: number; fn: () => void }>();
  let nextHandle = 1;
  let sceneTick: (() => void) | undefined;

  renderer = new Renderer({
    deck: { setImage: record, setTitle: () => Promise.resolve() },
    registry: keys,
    layout,
    phase: PHASE,
    library,
    getMood: () => "normal",
    imageFor: (key, available) => ({ image: `K:${key.id}:${available}`, title: "" }),
    contribution: (id) => drawers.contribution(id),
    keyClock: {
      setInterval: (fn, ms) => {
        const h = nextHandle++;
        keyIntervals.set(h, { ms, fn });
        return h;
      },
      clearInterval: (h) => {
        keyIntervals.delete(h as number);
      },
    },
    logger: createSilentLogger(),
  });
  renderer.attachScheduler(
    createSceneScheduler({
      clock: {
        setInterval: (fn) => {
          sceneTick = fn;
          return 1;
        },
        clearInterval: () => {
          sceneTick = undefined;
        },
      },
      library,
      deck: { setImage: record },
      getView: () => renderer.getView(),
      getMood: () => "normal",
      logger: createSilentLogger(),
    }),
  );
  let lastEpoch = 0;
  store = new DeckStore({
    registry: drawers,
    phase: PHASE,
    now: () => 0,
    onEffect: () => {},
    onChange: (snapshot) => {
      if (snapshot.epoch === lastEpoch) return;
      lastEpoch = snapshot.epoch;
      renderer.applyView(snapshot.router);
    },
  });
  const host = new ContributionHost({ registry: drawers, store, logger: createSilentLogger() });

  // Slot action order: register, tell the store, then draw the key (plugin onKeyVisible).
  const appear = (index: number): void => {
    if (keys.positions().some((p) => posIndex(p) === index)) return;
    const pos = posOfIndex(index);
    keys.register(`k${index}`, pos);
    store.keyAppeared(pos);
    renderer.renderPosition(pos);
  };
  const lose = (index: number): void => {
    if (!keys.positions().some((p) => posIndex(p) === index)) return;
    keys.unregister(`k${index}`);
    store.keyLost(posOfIndex(index));
  };
  const press = (pos: Pos): void => {
    const effect = store.press(pos);
    if (effect?.type === "KEY") void host.press(effect);
  };

  for (let i = 0; i < 15; i += 1) if (!initiallyMissing.includes(i)) appear(i);
  renderer.applyView(store.getSnapshot().router);

  for (const op of ops) {
    switch (op.t) {
      case "press":
        press(posOfIndex(op.index));
        break;
      case "openerPress":
        press(OPENER);
        break;
      case "back":
        press(BACK);
        break;
      case "lose":
        lose(op.index);
        break;
      case "appear":
        appear(op.index);
        break;
      case "work":
        store.hookEvent({ type: op.start ? "SUBMIT" : "STOP_HOOK", id: `sess_${op.session}` });
        break;
      case "keyTick": {
        // INTERVALS.length means "every interval"; ticks of a cleared interval never fire.
        const ms = INTERVALS[op.interval];
        for (const [h, iv] of [...keyIntervals]) if ((ms === undefined || iv.ms === ms) && keyIntervals.has(h)) iv.fn();
        break;
      }
      case "sceneTick":
        sceneTick?.();
        break;
      case "resolve": {
        if (pending.length === 0) break;
        const [w] = pending.splice(op.pick % pending.length, 1);
        if (op.fail) w!.reject(new Error("deck write failed"));
        else w!.resolve();
        break;
      }
      case "flush": {
        // Settle every pending write, in an order driven by `order`.
        let i = 0;
        while (pending.length > 0) {
          const [w] = pending.splice(op.order[i % op.order.length]! % pending.length, 1);
          w!.resolve();
          i += 1;
        }
        break;
      }
      case "contrib": {
        if (surfaces.length === 0) break;
        const { surface, gen } = surfaces[op.surface % surfaces.length]!;
        const keyId = NAMED_KEYS[op.key]!;
        if (op.call === "setImage") surface.setImage(keyId, `C:${gen}:${keyId}:set`);
        else if (op.call === "play") surface.play(keyId, { intervalMs: INTERVALS[op.interval]!, frame: frameFor(gen, keyId, op.interval) });
        else if (op.call === "stop") surface.stop(keyId);
        else surface.stop();
        break;
      }
      case "lateClose":
        if (navs.length > 0) navs[op.pick % navs.length]!.close();
        break;
      case "nav":
        if (navs.length === 0) break;
        if (op.call === "openSub") navs[op.pick % navs.length]!.openSub(SUB);
        else navs[op.pick % navs.length]!.closeSub();
        break;
      case "alert":
        host.setAlert(DRAWER, op.on);
        break;
      case "opener": {
        if (openerSurfaces.length === 0) break;
        const { surface, gen } = openerSurfaces[op.surface % openerSurfaces.length]!;
        if (op.call === "play") surface.play({ intervalMs: INTERVALS[1], frame: (t) => `O:${gen}:p${t % 2}` });
        else surface.stop();
        break;
      }
    }
    // Let settled writes run their continuations, so the animator sees them before the next op.
    await Promise.resolve();
    await Promise.resolve();
  }
  return { violations, contributed, subWrites, openerWrites };
}

/** **Validates: Requirements 10.8, 22.11, 25.4, 31.1, 31.3** */
describe("Property 24: Contributed animations never outlive their view", () => {
  it("no contributed write outside its own live view, none to a key that is not shown", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.nat(14), { maxLength: 4 }),
        fc.array(opArb, { minLength: 1, maxLength: 80, size: "max" }),
        fc.array(fc.nat(3).map((n) => n === 0), { minLength: 1, maxLength: 8 }),
        async (missing, ops, holds) => {
          const { violations } = await run(missing, ops, holds);
          expect(violations).toEqual([]);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("the harness is not vacuous: an open drawer with ticks and settled writes writes contributed frames", async () => {
    const ops: Op[] = [{ t: "openerPress" }];
    for (let i = 0; i < 6; i += 1) ops.push({ t: "resolve", pick: 0, fail: false });
    ops.push({ t: "keyTick", interval: 2 }, { t: "back" }, { t: "keyTick", interval: 2 });
    const { violations, contributed } = await run([], ops);
    expect(violations).toEqual([]);
    expect(contributed).toBeGreaterThan(3);
  });

  it("the harness is not vacuous for sub-pages, the alerting working screen and opener animations", async () => {
    const settle = (): Op[] => [{ t: "flush", order: [0] }];
    const ops: Op[] = [
      ...settle(),
      { t: "keyTick", interval: 2 },
      ...settle(),
      { t: "work", start: true, session: 0 },
      { t: "alert", on: true },
      { t: "opener", surface: 1, call: "play" },
      ...settle(),
      { t: "keyTick", interval: 2 },
      ...settle(),
      { t: "openerPress" },
      { t: "press", index: 1 },
      { t: "nav", pick: 0, call: "openSub" },
      ...settle(),
      { t: "keyTick", interval: 2 },
      ...settle(),
      { t: "back" },
      { t: "back" },
      { t: "alert", on: false },
      { t: "keyTick", interval: 2 },
    ];
    const { violations, subWrites, openerWrites } = await run([], ops);
    expect(violations).toEqual([]);
    expect(subWrites).toBeGreaterThan(0);
    expect(openerWrites).toBeGreaterThan(2);
  });
});
