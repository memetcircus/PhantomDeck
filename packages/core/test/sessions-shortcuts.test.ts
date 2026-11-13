import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SESSIONS_SHORTCUTS, SESSIONS_SHORTCUT_IDS } from "../src/catalogue/shortcuts";
import { SHIPPED_PHASE } from "../src/config/defaults";
import { ActionRunner } from "../src/flows/action-runner";
import type { ActionFlow } from "../src/flows/action-runner";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, isKeyAvailable, posOfIndex } from "../src/layout/types";
import { DeckStore } from "../src/store";
import { FakeAutomation } from "./fakes/fake-automation";

/** Task 26.1: verification catalogue and inert Sessions keys. */
const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const homeIndex = (id: string): number => LAYOUT.home.findIndex((k) => k.id === id);

describe("Sessions shortcut catalogue (R25.2)", () => {
  // **Validates: Requirements 25.2**
  it("marks every Sessions shortcut verified: false", () => {
    expect(SESSIONS_SHORTCUT_IDS).toHaveLength(5);
    for (const id of SESSIONS_SHORTCUT_IDS) expect(SESSIONS_SHORTCUTS[id].verified).toBe(false);
  });

  it("lists the candidate bindings from the requirements table", () => {
    const table = Object.fromEntries(
      SESSIONS_SHORTCUT_IDS.map((id) => {
        const d = SESSIONS_SHORTCUTS[id];
        return [id, [d.candidate.modifiers.join("+"), d.candidate.key, d.command]];
      }),
    );
    expect(table).toEqual({
      "sessions.new": ["cmd", "t", "kiroAgent.newSession"],
      "sessions.previous-tab": ["cmd+opt", "left", "kiroAgent.chat.previousSessionTab"],
      "sessions.next-tab": ["cmd+opt", "right", "kiroAgent.chat.nextSessionTab"],
      "sessions.close": ["cmd", "w", "kiroAgent.chat.closeSessionTab"],
      "sessions.find-in-chat": ["cmd", "f", "kiroAgent.chat.openSearch"],
    });
  });

  // **Validates: Requirements 25.1, 25.4**
  it("the Sessions drawer keys are inert exactly when their shortcut is unverified", () => {
    const page = LAYOUT.drawers.sessions;
    expect(page.slice(1, 6).map((k) => k.id)).toEqual([
      "sessions.new",
      "sessions.previous-tab",
      "sessions.next-tab",
      "sessions.close",
      "sessions.find-in-chat",
    ]);
    for (const id of SESSIONS_SHORTCUT_IDS) {
      const key = page.find((k) => k.id === id)!;
      expect(key.inert === true).toBe(!SESSIONS_SHORTCUTS[id].verified);
      expect(isKeyAvailable(key, SHIPPED_PHASE)).toBe(SESSIONS_SHORTCUTS[id].verified);
    }
  });
});

describe("a pressed unverified Sessions key sends no keystroke (R25.4)", () => {
  // **Validates: Requirements 25.4**
  it("from home and from the working screen", async () => {
    for (const working of [false, true]) {
      const automation = new FakeAutomation();
      // Flows that would press the candidate binding if a press ever reached them.
      const flows: Record<string, ActionFlow> = Object.fromEntries(
        SESSIONS_SHORTCUT_IDS.map((id) => [
          id,
          {
            run: async () => {
              await automation.pressShortcut(SESSIONS_SHORTCUTS[id].candidate);
              return { feedback: "ok" as const };
            },
          },
        ]),
      );
      const runner = new ActionRunner({ flows });
      const pending: Promise<unknown>[] = [];
      const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
      const store = new DeckStore({
        registry,
        phase: SHIPPED_PHASE,
        now: () => 1000,
        onEffect: (e) => {
          if (e.type === "RUN") pending.push(runner.run(e.action));
        },
      });
      if (working) store.hookEvent({ type: "SUBMIT", id: "sess_a" });
      store.press(posOfIndex(homeIndex("home.sessions")));
      expect(store.getSnapshot().router.drawer).toBe("sessions");
      for (const id of SESSIONS_SHORTCUT_IDS) {
        const index = LAYOUT.drawers.sessions.findIndex((k) => k.id === id);
        expect(store.press(posOfIndex(index))).toBeUndefined();
      }
      await Promise.all(pending);
      expect(pending).toEqual([]);
      expect(automation.calls).toEqual([]);
      expect(store.getSnapshot().router.drawer).toBe("sessions");
    }
  });
});
