import { describe, expect, it } from "vitest";
import { BusyError } from "../src/automation/clipboard-session";
import { KiroNotRunning, MissingToolError, PermissionError, Unknown } from "../src/automation/osa-error";
import { ActionRunner } from "../src/flows/action-runner";
import { PromptGuard } from "../src/work/prompt-guard";
import type { Logger } from "../src/logger";

function setup(flow: { submitsPrompt?: boolean; run: () => Promise<{ feedback: "ok" | "alert" | "ignored" }> }) {
  let now = 1_000;
  const notifications: Array<{ title: string; message: string }> = [];
  const errors: string[] = [];
  const logger: Logger = {
    debug() {},
    info() {},
    warn() {},
    error: (message) => errors.push(message),
  };
  const guard = new PromptGuard({ now: () => now, logger });
  const runner = new ActionRunner({
    flows: { test: flow },
    promptGuard: guard,
    notify: async (title, message) => {
      notifications.push({ title, message });
    },
    logger,
  });
  return { runner, notifications, errors, advance: (ms: number) => (now += ms) };
}

describe("ActionRunner", () => {
  it("returns a flow result and arms PromptGuard after a successful prompt flow", async () => {
    const { runner, advance } = setup({ submitsPrompt: true, run: async () => ({ feedback: "ok" }) });

    await expect(runner.run("test")).resolves.toEqual({ feedback: "ok" });
    await expect(runner.run("test")).resolves.toEqual({ feedback: "ignored" });
    advance(4_000);
    await expect(runner.run("test")).resolves.toEqual({ feedback: "ok" });
  });

  it("contains a throwing flow and returns alert feedback", async () => {
    const { runner, errors } = setup({
      run: async () => {
        throw new Error("flow failed");
      },
    });

    await expect(runner.run("test")).resolves.toEqual({ feedback: "alert" });
    expect(errors).toEqual(["Action test failed"]);
  });

  it.each([
    [new PermissionError("accessibility"), "Permission required", "accessibility"],
    [new MissingToolError("ffmpeg"), "Tool required", "ffmpeg"],
    [new KiroNotRunning(), "Kiro unavailable", "Kiro is not running"],
  ])("maps %s to alert feedback and names the cause", async (error, title, cause) => {
    const { runner, notifications } = setup({
      run: async () => {
        throw error;
      },
    });

    await expect(runner.run("test")).resolves.toEqual({ feedback: "alert" });
    expect(notifications).toHaveLength(1);
    expect(notifications[0]?.title).toBe(title);
    expect(notifications[0]?.message).toContain(cause);
  });

  it("silently ignores a clipboard action that overlaps the first flow", async () => {
    const { runner, notifications } = setup({
      run: async () => {
        throw new BusyError();
      },
    });

    await expect(runner.run("test")).resolves.toEqual({ feedback: "ignored" });
    expect(notifications).toHaveLength(0);
  });
  it("gives the fixed install guidance for a missing Phone Rec executable", async () => {
    const { runner, notifications } = setup({
      run: async () => {
        throw new MissingToolError("ffprobe");
      },
    });

    await expect(runner.run("test")).resolves.toEqual({ feedback: "alert" });
    expect(notifications[0]?.message).toBe(
      "Missing required tool: ffprobe. ffprobe and ffmpeg are both supplied by the ffmpeg package. Install with brew install ffmpeg, then restart or reload Stream Deck so the plugin can see the installation.",
    );
  });

  it("distinguishes a Homebrew executable outside the Stream Deck GUI PATH", async () => {
    const { runner, notifications } = setup({
      run: async () => {
        throw new MissingToolError("ffmpeg", "gui-path-mismatch");
      },
    });

    await expect(runner.run("test")).resolves.toEqual({ feedback: "alert" });
    expect(notifications[0]?.message).toContain("inherited GUI PATH");
    expect(notifications[0]?.message).toContain("brew install ffmpeg");
    expect(notifications[0]?.message).not.toContain("/opt/homebrew");
  });

  it("maps an unknown error to alert without exposing its message", async () => {
    const { runner, notifications } = setup({
      run: async () => {
        throw new Unknown(9);
      },
    });

    await expect(runner.run("test")).resolves.toEqual({ feedback: "alert" });
    expect(notifications).toHaveLength(0);
  });

  it("contains a rejected promise without an unhandled rejection", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => void unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      const { runner } = setup({
        run: () => Promise.reject(new PermissionError("automation")),
      });
      await expect(runner.run("test")).resolves.toEqual({ feedback: "alert" });
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(unhandled).toHaveLength(0);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
