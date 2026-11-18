import { describe, expect, it, vi } from "vitest";
import {
  ACTION_IDS,
  DeckStore,
  DRAWER_IDS,
  DrawerRegistry,
  LAYOUT,
  PROMPTS,
  SNIPPETS,
  createSilentLogger,
  posOfIndex,
  type AutomationPort,
  type FlowResult,
  type PhoneReceiver,
  type Pos,
  type RunEffect,
} from "@phantomdeck/core";
import { KeyRegistry } from "@phantomdeck/core";
import { PluginDeckPort } from "../src/deck-port";
import { createAskKiroComposition } from "../src/ask-kiro-composition";
import { SlotAction } from "../src/slot-action";
import type { SlotEvent } from "../src/slot-action";

const config = { chatFocus: "assumeFocused" as const };
const logger = createSilentLogger();
const PROMPT_IDS = Object.keys(PROMPTS);
const SNIPPET_IDS = Object.keys(SNIPPETS);
const PHASE_ONE_IDS = [...PROMPT_IDS, ...SNIPPET_IDS];

function automationFixture(): AutomationPort {
  let clipboardText = "clipboard before";
  const pasteboard: AutomationPort["pasteboard"] = {
    snapshot: async () => ({ kind: "pasteboard-snapshot", data: clipboardText }),
    restore: async (snapshot) => {
      clipboardText = String(snapshot.data);
    },
    writeText: async (text) => {
      clipboardText = text;
    },
    readText: async () => clipboardText,
    writeFileRefs: async () => {},
  };
  return {
    pasteboard,
    pressShortcut: async () => {},
    activateKiro: async () => "ok",
    isKiroFrontmost: async () => true,
    hasAudioInput: async () => true,
    notify: async () => {},
    captureRegion: async (_outputPath: string) => "cancelled",
    chooseScreenRecordMode: async () => "cancelled" as const,
    captureFrame: async () => {},
    toJpeg: async () => {},
    extractFrames: async () => [],
    tempDir: async () => ({ path: "/tmp/phantomdeck-test", dispose: async () => {} }),
    delay: async () => {},
  };
}

function phoneReceiverFixture(): PhoneReceiver {
  return {
    start: async () => ({ success: false, status: "timeout" }),
    stop: async () => {},
    isListening: () => true,
    port: () => 9959,
    address: () => "0.0.0.0",
    token: () => "test-token",
    uploadPath: () => "/upload/test-token",
  };
}

function slotEvent(
  id: string,
  coordinates: { row: number; column: number },
  feedback: { ok: number; alert: number },
): SlotEvent {
  return {
    action: {
      id,
      setImage: async () => {},
      setTitle: async () => {},
      showOk: async () => {
        feedback.ok += 1;
      },
      showAlert: async () => {
        feedback.alert += 1;
      },
    },
    payload: { coordinates },
  };
}

function actionLocations(): Map<string, { drawer: (typeof DRAWER_IDS)[number] | null; pos: Pos }> {
  const locations = new Map<string, { drawer: (typeof DRAWER_IDS)[number] | null; pos: Pos }>();
  for (const [index, key] of LAYOUT.home.entries()) {
    if (key.action !== undefined) locations.set(key.action, { drawer: null, pos: posOfIndex(index) });
  }
  for (const drawer of DRAWER_IDS) {
    for (const [index, key] of LAYOUT.drawers[drawer].entries()) {
      if (key.action !== undefined) locations.set(key.action, { drawer, pos: posOfIndex(index) });
    }
  }
  return locations;
}

async function settleAction(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

describe("live prompt and snippet integration", () => {
  it("registers every phase-1 prompt and snippet without duplicate action IDs", () => {
    const composition = createAskKiroComposition({
      automation: automationFixture(),
      config,
      logger,
    });
    const liveIds = [...composition.catalogue.keys()];

    expect([...liveIds].sort()).toEqual(
      ["ask-kiro", "screenshot", "rec.screen", "rec.phone", "voice", "struct", ...PHASE_ONE_IDS].sort(),
    );
    expect(liveIds).toHaveLength(6 + PHASE_ONE_IDS.length);
    expect(new Set(liveIds).size).toBe(liveIds.length);
    for (const id of PHASE_ONE_IDS) expect(composition.catalogue.get(id)).toBeDefined();
    expect(composition.catalogue.get("ask-kiro")).toBe(composition.basket);
    expect(composition.catalogue.get("screenshot")).toBeDefined();
    expect(composition.catalogue.get("rec.screen")).toBeDefined();
    expect(composition.catalogue.get("rec.phone")).toBeDefined();
  });

  it("runs registered snippets with activation-only focus and pastes the snippet", async () => {
    const automation = automationFixture();
    const calls: Array<{ method: string; args?: unknown[] }> = [];
    automation.activateKiro = async () => {
      calls.push({ method: "activateKiro" });
      return "ok";
    };
    automation.pressShortcut = async (shortcut) => {
      calls.push({ method: "pressShortcut", args: [shortcut] });
    };
    automation.pasteboard.writeText = async (text) => {
      calls.push({ method: "pasteboard.writeText", args: [text] });
    };
    const composition = createAskKiroComposition({
      automation,
      config: { chatFocus: "cmdL" },
      logger,
    });

    await expect(composition.runner.run("snippet.be-honest")).resolves.toEqual({ feedback: "ok" });

    expect(calls).toEqual([
      { method: "activateKiro" },
      { method: "pasteboard.writeText", args: [` ${SNIPPETS["snippet.be-honest"]!.text}`] },
      { method: "pressShortcut", args: [{ key: "v", modifiers: ["cmd"] }] },
    ]);
  });

  it("runs Go! with activation-only focus and restores the clipboard", async () => {
    const automation = automationFixture();
    const calls: Array<{ method: string; args?: unknown[] }> = [];
    const snapshot = { kind: "pasteboard-snapshot", data: "clipboard before" } as const;
    automation.activateKiro = async () => {
      calls.push({ method: "activateKiro" });
      return "ok";
    };
    automation.pasteboard.snapshot = async () => {
      calls.push({ method: "pasteboard.snapshot" });
      return snapshot;
    };
    automation.pasteboard.restore = async (value) => {
      calls.push({ method: "pasteboard.restore", args: [value] });
    };
    automation.pasteboard.writeText = async (text) => {
      calls.push({ method: "pasteboard.writeText", args: [text] });
    };
    automation.pressShortcut = async (shortcut) => {
      calls.push({ method: "pressShortcut", args: [shortcut] });
    };
    const composition = createAskKiroComposition({
      automation,
      config: { chatFocus: "cmdL" },
      logger,
    });

    await expect(composition.runner.run("go")).resolves.toEqual({ feedback: "ok" });

    expect(calls).toEqual([
      { method: "pasteboard.snapshot" },
      { method: "activateKiro" },
      { method: "pasteboard.writeText", args: ["Go!"] },
      { method: "pressShortcut", args: [{ key: "v", modifiers: ["cmd"] }] },
      { method: "pressShortcut", args: [{ key: "return", modifiers: [] }] },
      { method: "pasteboard.restore", args: [snapshot] },
    ]);
  });

  it("runs Git prompts with activation-only focus and restores the clipboard", async () => {
    const automation = automationFixture();
    const calls: Array<{ method: string; args?: unknown[] }> = [];
    const snapshot = { kind: "pasteboard-snapshot", data: "clipboard before" } as const;
    automation.activateKiro = async () => {
      calls.push({ method: "activateKiro" });
      return "ok";
    };
    automation.pasteboard.snapshot = async () => {
      calls.push({ method: "pasteboard.snapshot" });
      return snapshot;
    };
    automation.pasteboard.restore = async (value) => {
      calls.push({ method: "pasteboard.restore", args: [value] });
    };
    automation.pasteboard.writeText = async (text) => {
      calls.push({ method: "pasteboard.writeText", args: [text] });
    };
    automation.pressShortcut = async (shortcut) => {
      calls.push({ method: "pressShortcut", args: [shortcut] });
    };
    const composition = createAskKiroComposition({
      automation,
      config: { chatFocus: "cmdL" },
      logger,
    });

    for (const actionId of [
      "git.commit",
      "git.review-changes",
      "git.pr-description",
      "git.resolve-conflicts",
    ] as const) {
      calls.length = 0;
      composition.runner.onSubmit();
      await expect(composition.runner.run(actionId)).resolves.toEqual({ feedback: "ok" });

      expect(calls).toEqual([
        { method: "pasteboard.snapshot" },
        { method: "activateKiro" },
        { method: "pasteboard.writeText", args: [PROMPTS[actionId].text] },
        { method: "pressShortcut", args: [{ key: "v", modifiers: ["cmd"] }] },
        { method: "pressShortcut", args: [{ key: "return", modifiers: [] }] },
        { method: "pasteboard.restore", args: [snapshot] },
      ]);
    }
  });

  it("runs the registered screenshot flow through the live composition", async () => {
    const composition = createAskKiroComposition({
      automation: automationFixture(),
      config,
      logger,
    });

    await expect(composition.runner.run("screenshot")).resolves.toEqual({ feedback: "alert" });
  });

  it("runs the registered screen-record flow through the live composition", async () => {
    const composition = createAskKiroComposition({
      automation: automationFixture(),
      config,
      logger,
    });

    await expect(composition.runner.run("rec.screen")).resolves.toEqual({ feedback: "ignored" });
  });

  it("runs the registered phone-record flow through the live composition", async () => {
    const composition = createAskKiroComposition({
      automation: automationFixture(),
      config,
      logger,
      phoneReceiver: phoneReceiverFixture(),
    });

    await expect(composition.runner.run("rec.phone")).resolves.toEqual({ feedback: "alert" });
  });

  it("reaches every phase-1 prompt and snippet through SlotAction once", async () => {
    const composition = createAskKiroComposition({
      automation: automationFixture(),
      activeFile: async () => "/Users/me/project/a.ts",
      config,
      logger,
    });
    const effects: RunEffect[] = [];
    const store = new DeckStore({
      registry: new DrawerRegistry(LAYOUT, { iconsDir: ".", flowIds: ACTION_IDS }),
      phase: 1,
      now: () => 0,
      onEffect: (effect) => effects.push(effect),
    });
    const registry = new KeyRegistry();
    const feedback = { ok: 0, alert: 0 };
    const runner = {
      run: vi.fn((actionId: string): Promise<FlowResult> => composition.runner.run(actionId)),
    };
    const slot = new SlotAction({
      store,
      registry,
      deck: new PluginDeckPort(registry),
      runner,
    });
    const locations = actionLocations();
    const openerPositions = new Map(
      LAYOUT.home.flatMap((key, index) => (key.opens === undefined ? [] : [[key.opens, posOfIndex(index)] as const])),
    );

    for (const actionId of PHASE_ONE_IDS) {
      const location = locations.get(actionId);
      expect(location).toBeDefined();
      if (location!.drawer !== null) {
        const opener = openerPositions.get(location!.drawer);
        expect(opener).toBeDefined();
        store.press(opener!);
      }

      if (PROMPT_IDS.includes(actionId)) composition.runner.onSubmit();
      const keyId = `integration.${actionId}`;
      slot.onWillAppear(slotEvent(keyId, { row: location!.pos.row, column: location!.pos.col }, feedback) as never);
      slot.onKeyDown(slotEvent(keyId, { row: location!.pos.row, column: location!.pos.col }, feedback) as never);
      await settleAction();
      if (location!.drawer !== null) store.press({ row: 0, col: 0 });
    }

    expect(runner.run).toHaveBeenCalledTimes(PHASE_ONE_IDS.length);
    expect(runner.run.mock.calls.map(([actionId]) => actionId)).toEqual(PHASE_ONE_IDS);
    expect(effects).toEqual(PHASE_ONE_IDS.map((action) => ({ type: "RUN", action })));
    expect(feedback).toEqual({ ok: PHASE_ONE_IDS.length, alert: 0 });
  });
});
describe("live Git drawer expansion", () => {
  const GIT_IDS = ["git.status", "git.diff", "git.log"] as const;
  it("registers each Git action exactly once", () => {
    const composition = createAskKiroComposition({ automation: automationFixture(), config, logger });
    const ids = [...composition.catalogue.keys()];
    for (const id of ["git.commit", "git.review-changes", "git.pr-description", "git.resolve-conflicts", ...GIT_IDS]) {
      expect(ids.filter((x) => x === id)).toHaveLength(1);
    }
    expect(ids.filter((id) => id.startsWith("git."))).toHaveLength(7);
  });
  it("every Git key in the layout has a live flow", () => {
    const composition = createAskKiroComposition({ automation: automationFixture(), config, logger });
    for (const key of LAYOUT.drawers.git) {
      if (key.action !== undefined) expect(composition.catalogue.has(key.action)).toBe(true);
    }
  });
  it("sends no Cmd+L for new Git prompts even when the configured strategy is cmdL", async () => {
    const automation = automationFixture();
    const shortcuts: unknown[] = [];
    automation.pressShortcut = async (s) => void shortcuts.push(s);
    const composition = createAskKiroComposition({ automation, config: { chatFocus: "cmdL" }, logger });
    for (const id of GIT_IDS) {
      shortcuts.length = 0;
      composition.runner.onSubmit();
      await expect(composition.runner.run(id)).resolves.toEqual({ feedback: "ok" });
      expect(shortcuts).toEqual([{ key: "v", modifiers: ["cmd"] }, { key: "return", modifiers: [] }]);
    }
  });
});

describe("live Specs drawer: Check Done, Bugfix Spec, Generate Spec", () => {
  const NEW_SPEC_IDS = ["specs.check-done", "specs.bugfix", "specs.generate"] as const;

  function recordingAutomation(): { automation: AutomationPort; calls: Array<{ method: string; args?: unknown[] }> } {
    const automation = automationFixture();
    const calls: Array<{ method: string; args?: unknown[] }> = [];
    const snapshot = { kind: "pasteboard-snapshot", data: "clipboard before" } as const;
    automation.activateKiro = async () => {
      calls.push({ method: "activateKiro" });
      return "ok";
    };
    automation.pasteboard.snapshot = async () => {
      calls.push({ method: "pasteboard.snapshot" });
      return snapshot;
    };
    automation.pasteboard.restore = async (value) => {
      calls.push({ method: "pasteboard.restore", args: [value] });
    };
    automation.pasteboard.writeText = async (text) => {
      calls.push({ method: "pasteboard.writeText", args: [text] });
    };
    automation.pressShortcut = async (shortcut) => {
      calls.push({ method: "pressShortcut", args: [shortcut] });
    };
    return { automation, calls };
  }

  it("registers each new Specs action exactly once and every Specs key has a live flow", () => {
    const composition = createAskKiroComposition({ automation: automationFixture(), config, logger });
    const ids = [...composition.catalogue.keys()];
    for (const id of NEW_SPEC_IDS) expect(ids.filter((x) => x === id)).toHaveLength(1);
    for (const key of LAYOUT.drawers.specs) {
      if (key.action !== undefined) expect(composition.catalogue.has(key.action)).toBe(true);
    }
  });

  it.each(["specs.check-done", "specs.generate"] as const)(
    "%s sends with activation-only focus under cmdL and restores the clipboard",
    async (id) => {
      const { automation, calls } = recordingAutomation();
      const composition = createAskKiroComposition({ automation, config: { chatFocus: "cmdL" }, logger });
      composition.runner.onSubmit();
      await expect(composition.runner.run(id)).resolves.toEqual({ feedback: "ok" });
      expect(calls).toEqual([
        { method: "pasteboard.snapshot" },
        { method: "activateKiro" },
        { method: "pasteboard.writeText", args: [PROMPTS[id].text] },
        { method: "pressShortcut", args: [{ key: "v", modifiers: ["cmd"] }] },
        { method: "pressShortcut", args: [{ key: "return", modifiers: [] }] },
        { method: "pasteboard.restore", args: [{ kind: "pasteboard-snapshot", data: "clipboard before" }] },
      ]);
    },
  );

  it("specs.bugfix pastes the exact template with no leading space and no Return under cmdL", async () => {
    const { automation, calls } = recordingAutomation();
    const composition = createAskKiroComposition({ automation, config: { chatFocus: "cmdL" }, logger });
    await expect(composition.runner.run("specs.bugfix")).resolves.toEqual({ feedback: "ok" });
    expect(calls).toEqual([
      { method: "pasteboard.snapshot" },
      { method: "activateKiro" },
      { method: "pasteboard.writeText", args: [PROMPTS["specs.bugfix"].text] },
      { method: "pressShortcut", args: [{ key: "v", modifiers: ["cmd"] }] },
      { method: "pasteboard.restore", args: [{ kind: "pasteboard-snapshot", data: "clipboard before" }] },
    ]);
    expect(PROMPTS["specs.bugfix"].text.startsWith("Start a bugfix spec")).toBe(true);
  });

  it("keeps the configured focus strategy for the four existing Specs keys", async () => {
    const { automation, calls } = recordingAutomation();
    const composition = createAskKiroComposition({ automation, config: { chatFocus: "cmdL" }, logger });
    composition.runner.onSubmit();
    await expect(composition.runner.run("specs.start")).resolves.toEqual({ feedback: "ok" });
    expect(calls).toContainEqual({ method: "pressShortcut", args: [{ key: "l", modifiers: ["cmd"] }] });
  });
});
