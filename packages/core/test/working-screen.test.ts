import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, posIndex, posOfIndex } from "../src/layout/types";
import type { Pos } from "../src/layout/types";
import { resolveView } from "../src/router/view";
import { DeckStore } from "../src/store";
import type { RunEffect } from "../src/store";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const PHASE = 1;

const homePos = (id: string): Pos => {
  const i = LAYOUT.home.findIndex((k) => k.id === id);
  if (i < 0) throw new Error(`no home key ${id}`);
  return posOfIndex(i);
};
const gitPos = (id: string): Pos => {
  const i = LAYOUT.drawers.git.findIndex((k) => k.id === id);
  if (i < 0) throw new Error(`no git key ${id}`);
  return posOfIndex(i);
};

describe("working screen scenario (Phase 1)", () => {
  /** **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.6, 9.9** */
  it("Review Changes -> SUBMIT -> scene with only Stop live -> STOP_HOOK -> home", () => {
    const effects: RunEffect[] = [];
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    // Fake flow marked `submitsPrompt`: the flow runs on RUN, then Kiro's hook reports SUBMIT.
    const submitsPrompt = new Set<string>(["git.review-changes"]);
    const store = new DeckStore({
      registry,
      phase: PHASE,
      now: () => 1000,
      onEffect: (e) => {
        effects.push(e);
        if (submitsPrompt.has(e.action)) store.hookEvent({ type: "SUBMIT", id: "sess_a" });
      },
    });
    const view = () => resolveView(store.getSnapshot().router, LAYOUT, PHASE);
    const stopIndex = posIndex(homePos("home.stop"));
    const sessionsIndex = posIndex(homePos("home.sessions"));

    // Open Git: drawer cells only, no scene.
    store.press(homePos("home.git"));
    expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: "git" });
    expect(view().every((c) => c.kind === "key" && c.page === "git")).toBe(true);

    // Press Review Changes: RUN effect, then SUBMIT closes the drawer and starts work.
    store.press(gitPos("git.review-changes"));
    expect(effects).toEqual([{ type: "RUN", action: "git.review-changes" }]);
    expect(store.getSnapshot().router).toEqual({ mode: "working", drawer: null });

    // Every position is a scene tile except Stop; Sessions is a scene tile in Phase 1.
    const cells = view();
    expect(cells).toHaveLength(15);
    cells.forEach((c, i) => {
      if (i === stopIndex) {
        expect(c.kind).toBe("key");
        if (c.kind === "key") expect(c.key.id).toBe("home.stop");
      } else {
        expect(c.kind).toBe("scene");
      }
    });
    expect(cells[sessionsIndex]?.kind).toBe("scene");

    // Presses on every other position do nothing.
    for (let i = 0; i < 15; i++) {
      if (i === stopIndex) continue;
      store.press(posOfIndex(i));
    }
    expect(effects).toHaveLength(1);
    expect(store.getSnapshot().router).toEqual({ mode: "working", drawer: null });

    // STOP_HOOK returns home with all 15 home keys restored.
    store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
    expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: null });
    const restored = view();
    expect(restored).toHaveLength(15);
    restored.forEach((c, i) => {
      expect(c.kind).toBe("key");
      if (c.kind === "key") {
        expect(c.page).toBe("home");
        expect(c.key.id).toBe(LAYOUT.home[i]?.id);
      }
    });
  });
});
