import { describe, expect, it, vi, type Mock } from "vitest";
import type { KeyEffect, Logger } from "@phantomdeck/core";
import { CLI_KEY, installCliDrawer } from "../src/index";
import { createCliLog } from "../src/drawer/logging";
import { createNewSessionFlow, defaultLocation, type NewSessionDeps } from "../src/drawer/new-session";
import { CLI_MESSAGES } from "../src/drawer/notifications";
import type { CliSettings, SettingsStore } from "../src/io/settings";
import type { FolderPort } from "../src/mac/folder-port";
import { OsaPortError } from "../src/mac/osascript";
import type { TerminalApp, TerminalPort } from "../src/mac/terminal-port";
import { buildNewSessionCommand } from "../src/model/commands";
import { cliDeps } from "./helpers/deps";

const HOME = "/Users/tester";
const KIRO = "/Users/tester/.local/bin/kiro-cli";
const CHOSEN = "/Users/tester/Projects/my 'app'";

interface Fakes {
  deps: NewSessionDeps;
  chooseFolder: ReturnType<typeof vi.fn>;
  openWindow: ReturnType<typeof vi.fn>;
  notify: Mock<(title: string, message: string) => Promise<void>>;
  saveLastFolder: ReturnType<typeof vi.fn>;
  resolveTool: ReturnType<typeof vi.fn>;
  logger: { [K in keyof Logger]: ReturnType<typeof vi.fn> };
}

function fakes(o: {
  settings?: CliSettings;
  dirs?: string[];
  choose?: FolderPort["chooseFolder"];
  installed?: Partial<Record<TerminalApp, boolean>>;
  kiroCli?: boolean;
  openWindow?: TerminalPort["openWindow"];
} = {}): Fakes {
  const dirs = new Set(o.dirs ?? [HOME, CHOSEN]);
  const settings: CliSettings = o.settings ?? { preferredTerminal: "iterm2" };
  const chooseFolder = vi.fn(o.choose ?? (async () => CHOSEN));
  const openWindow = vi.fn(o.openWindow ?? (async () => {}));
  const notify = vi.fn(async (_title: string, _message: string) => {});
  const saveLastFolder = vi.fn(async () => true);
  const installed = { iterm2: true, terminal: true, ...o.installed };
  const resolveTool = vi.fn((name: string) =>
    o.kiroCli === false
      ? ({ status: "missing", name } as const)
      : ({ status: "found", path: KIRO, source: "extra-dir" } as const),
  );
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const store: SettingsStore = {
    load: async () => settings,
    current: () => settings,
    saveLastFolder,
  };
  const terminal: TerminalPort = {
    running: async () => new Set<TerminalApp>(),
    installed: async (app) => installed[app] === true,
    // The New Session flow never lists or focuses tabs.
    listTtys: async () => {
      throw new Error("listTtys is not used by the New Session flow");
    },
    focusTty: async () => {
      throw new Error("focusTty is not used by the New Session flow");
    },
    frontTab: async () => {
      throw new Error("frontTab is not used by the New Session flow");
    },
    openWindow,
  };
  return {
    deps: {
      folder: { chooseFolder },
      terminal,
      settings: store,
      resolveTool,
      notify,
      log: createCliLog(logger),
      home: HOME,
      isDirectory: async (p) => dirs.has(p),
    },
    chooseFolder,
    openWindow,
    notify,
    saveLastFolder,
    resolveTool,
    logger,
  };
}

describe("New Session key (R15, R14, R27.9)", () => {
  it("cancel opens no window, shows no notification and saves nothing", async () => {
    const f = fakes({ choose: async () => "cancelled" });
    expect(await createNewSessionFlow(f.deps).press()).toEqual({ feedback: "ignored" });
    expect(f.openWindow).not.toHaveBeenCalled();
    expect(f.notify).not.toHaveBeenCalled();
    expect(f.saveLastFolder).not.toHaveBeenCalled();
  });

  it("a chosen folder opens one new iTerm2 window with buildNewSessionCommand and saves lastFolder", async () => {
    const f = fakes();
    expect(await createNewSessionFlow(f.deps).press()).toEqual({ feedback: "ok" });
    expect(f.resolveTool).toHaveBeenCalledWith("kiro-cli", { extraDirs: ["/Users/tester/.local/bin"] });
    expect(f.openWindow).toHaveBeenCalledTimes(1);
    expect(f.openWindow).toHaveBeenCalledWith("iterm2", buildNewSessionCommand(CHOSEN, KIRO));
    expect(f.saveLastFolder).toHaveBeenCalledWith(CHOSEN);
    expect(f.notify).not.toHaveBeenCalled();
  });

  it("iTerm2 missing falls back to Terminal.app; preferredTerminal terminal uses Terminal.app", async () => {
    const a = fakes({ installed: { iterm2: false } });
    await createNewSessionFlow(a.deps).press();
    expect(a.openWindow.mock.calls[0]?.[0]).toBe("terminal");
    const b = fakes({ settings: { preferredTerminal: "terminal" } });
    await createNewSessionFlow(b.deps).press();
    expect(b.openWindow.mock.calls[0]?.[0]).toBe("terminal");
  });

  it("missing kiro-cli notifies and opens nothing", async () => {
    const f = fakes({ kiroCli: false });
    expect(await createNewSessionFlow(f.deps).press()).toEqual({ feedback: "alert" });
    expect(f.notify).toHaveBeenCalledWith("Kiro CLI", CLI_MESSAGES.kiroCliMissing);
    expect(f.openWindow).not.toHaveBeenCalled();
  });

  it("no installed terminal notifies and opens nothing", async () => {
    const f = fakes({ installed: { iterm2: false, terminal: false } });
    expect(await createNewSessionFlow(f.deps).press()).toEqual({ feedback: "alert" });
    expect(f.notify).toHaveBeenCalledWith("Kiro CLI", CLI_MESSAGES.noTerminal);
    expect(f.openWindow).not.toHaveBeenCalled();
  });

  it("an invalid or missing folder is refused with the fixed notification", async () => {
    for (const path of ["relative/dir", "/Users/tester/gone", "/Users/tester/a\nb"]) {
      const f = fakes({ choose: async () => path });
      expect(await createNewSessionFlow(f.deps).press()).toEqual({ feedback: "alert" });
      expect(f.notify).toHaveBeenCalledWith("Kiro CLI", CLI_MESSAGES.folderInvalid);
      expect(f.openWindow).not.toHaveBeenCalled();
      expect(f.saveLastFolder).not.toHaveBeenCalled();
    }
  });

  it("permission errors from the chooser and from openWindow show the fixed permission text", async () => {
    const a = fakes({
      choose: async () => {
        throw new OsaPortError({ kind: "permission", permission: "automation", app: "System Events" });
      },
    });
    expect(await createNewSessionFlow(a.deps).press()).toEqual({ feedback: "alert" });
    expect(a.notify).toHaveBeenCalledWith("Kiro CLI", "PhantomDeck needs Automation permission for System Events.");
    const b = fakes({
      openWindow: async () => {
        throw new OsaPortError({ kind: "permission", permission: "automation", app: "iTerm2" });
      },
    });
    expect(await createNewSessionFlow(b.deps).press()).toEqual({ feedback: "alert" });
    expect(b.notify).toHaveBeenCalledWith("Kiro CLI", "PhantomDeck needs Automation permission for iTerm2.");
    expect(b.saveLastFolder).not.toHaveBeenCalled();
  });

  it("default location: lastFolder if it exists, else ~/Projects, else home", async () => {
    const last = "/Users/tester/work";
    const projects = "/Users/tester/Projects";
    const dirsOf = (d: string[]) => async (p: string) => d.includes(p);
    expect(await defaultLocation(last, HOME, dirsOf([last, projects, HOME]))).toBe(last);
    expect(await defaultLocation(last, HOME, dirsOf([projects, HOME]))).toBe(projects);
    expect(await defaultLocation(last, HOME, dirsOf([HOME]))).toBe(HOME);
    expect(await defaultLocation(undefined, HOME, dirsOf([HOME]))).toBe(HOME);
    const f = fakes({ settings: { preferredTerminal: "iterm2", lastFolder: "/Users/tester/deleted" } });
    await createNewSessionFlow(f.deps).press();
    expect(f.chooseFolder).toHaveBeenCalledWith(HOME);
  });

  it("a second press while the chooser is open is ignored", async () => {
    let release: (v: string) => void = () => {};
    const f = fakes({ choose: () => new Promise<string>((r) => (release = r)) });
    const flow = createNewSessionFlow(f.deps);
    const first = flow.press();
    await vi.waitFor(() => expect(f.chooseFolder).toHaveBeenCalledTimes(1));
    expect(await flow.press()).toEqual({ feedback: "ignored" });
    expect(f.chooseFolder).toHaveBeenCalledTimes(1);
    release(CHOSEN);
    expect(await first).toEqual({ feedback: "ok" });
    expect(f.openWindow).toHaveBeenCalledTimes(1);
    // The flow is free again afterwards.
    void flow.press();
    await vi.waitFor(() => expect(f.chooseFolder).toHaveBeenCalledTimes(2));
  });

  it("nothing logs the folder above debug", async () => {
    const runs = [
      fakes(),
      fakes({ choose: async () => "/Users/tester/gone" }),
      fakes({ kiroCli: false }),
      fakes({ openWindow: async () => Promise.reject(new OsaPortError({ kind: "timeout" })) }),
    ];
    for (const f of runs) {
      await createNewSessionFlow(f.deps).press();
      for (const level of ["info", "warn", "error"] as const) {
        expect(JSON.stringify(f.logger[level].mock.calls)).not.toMatch(/\/Users\/tester/);
      }
    }
    expect(JSON.stringify(runs[0]!.logger.debug.mock.calls)).toContain("my 'app'");
  });

  it("the installed drawer routes the New Session key to the flow and keeps the drawer open", async () => {
    const f = fakes();
    const d = cliDeps();
    const closeSpy = vi.fn();
    d.home = HOME;
    d.resolveTool = f.deps.resolveTool;
    d.notify = f.notify;
    d.ports = { folder: f.deps.folder, terminal: f.deps.terminal, settings: f.deps.settings, isDirectory: f.deps.isDirectory! };
    installCliDrawer(d);
    const contribution = d.registry.contribution("kiro-cli")!;
    const effect: KeyEffect = { type: "KEY", drawer: "kiro-cli", sub: null, keyId: CLI_KEY.newSession };
    expect(await contribution.onPress(effect.keyId, { close: closeSpy } as never)).toEqual({ feedback: "ok" });
    expect(f.openWindow).toHaveBeenCalledTimes(1);
    expect(closeSpy).not.toHaveBeenCalled();
  });
});
