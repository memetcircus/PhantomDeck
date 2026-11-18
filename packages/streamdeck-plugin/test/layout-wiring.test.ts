import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ACTION_IDS,
  DeckStore,
  DrawerRegistry,
  KeyRegistry,
  LAYOUT,
  SHIPPED_PHASE,
  action,
  back,
  empty,
  posIndex,
  posOfIndex,
} from "@phantomdeck/core";
import type { KeyDef, Page, Pos, SceneLibrary } from "@phantomdeck/core";
import { createLayoutRenderer } from "../src/layout-wiring";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const OPENER: Pos = { row: 0, col: 0 };
const CONTRIBUTED: Pos = { row: 0, col: 1 };
const CONTRIBUTED_ID = "kiro-cli.test-contributed";

const library: SceneLibrary = { frameCount: () => 1, tile: () => "tile", preload: () => {} };

/** A test contribution: BACK, one live key at (0,1), empties elsewhere. */
function testPage(): Page {
  const page: KeyDef[] = [back("kiro-cli"), action(CONTRIBUTED_ID, "Contributed", "go")];
  while (page.length < 15) page.push(empty(`kiro-cli.test-empty-${page.length}`));
  return page;
}

/** Wires registry, store and renderer the way plugin.ts does, with all 15 keys visible. */
function wire(contribute?: (drawers: DrawerRegistry) => void) {
  const drawers = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
  contribute?.(drawers);
  const drawn = new Map<number, string>();
  const keys = new KeyRegistry();
  for (let i = 0; i < 15; i += 1) keys.register(`key-${i}`, posOfIndex(i));
  let lastEpoch = 0;
  let renderer: ReturnType<typeof createLayoutRenderer> | undefined;
  const store = new DeckStore({
    registry: drawers,
    phase: SHIPPED_PHASE,
    now: () => 1000,
    onEffect: () => {},
    onChange: (snapshot) => {
      if (snapshot.epoch !== lastEpoch) {
        lastEpoch = snapshot.epoch;
        renderer?.applyView(snapshot.router);
      }
    },
  });
  renderer = createLayoutRenderer(drawers, {
    deck: {
      setImage: (pos, image) => {
        drawn.set(posIndex(pos), image);
        return Promise.resolve();
      },
      setTitle: () => Promise.resolve(),
    },
    registry: keys,
    phase: SHIPPED_PHASE,
    library,
    getMood: () => "normal",
    imageFor: (key, available) => ({ image: `img:${key.id}:${available}`, title: "" }),
  });
  return { drawers, store, drawn };
}

describe("plugin layout wiring (phantomdeck-cli X9, R1.1, R31.9)", () => {
  /** **Validates: Requirements 1.1** */
  it("a contributed page is both routed and drawn", () => {
    const { store, drawn } = wire((d) => d.contribute("kiro-cli", testPage()));
    store.press(OPENER);
    expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: "kiro-cli" });
    expect(drawn.get(posIndex(CONTRIBUTED))).toBe(`img:${CONTRIBUTED_ID}:true`);
    expect(store.press(CONTRIBUTED)).toEqual({ type: "RUN", action: "go" });
  });

  /** **Validates: Requirements 31.9** */
  it("without a contribution the frozen layout equals LAYOUT and the stub is drawn", () => {
    const { drawers, store, drawn } = wire();
    expect(drawers.freeze()).toEqual(LAYOUT);
    store.press(OPENER);
    expect(drawn.get(posIndex(CONTRIBUTED))).toMatch(/^img:kiro-cli\.stub:/);
  });
});
