import { describe, expect, it } from "vitest";
import { NO_CURRENT_WORKSPACE_MESSAGE, NO_SAFE_ORIGIN_MESSAGE, createOpenRepoFlow } from "../src/flows/open-repo";
import type { Logger } from "../src/logger";
import { FakeAutomation } from "./fakes/fake-automation";
function recordingLogger(): { logger: Logger; lines: string[] } {
  const lines: string[] = [];
  const push = (...a: unknown[]): void => void lines.push(a.map(String).join(" "));
  return { logger: { debug: push, info: push, warn: push, error: push } as Logger, lines };
}
const REPO = "/Users/someone/secret-project";
function setup(path: string | undefined, git: { exitCode: number; stdout: string }, open = { exitCode: 0, stdout: "" }) {
  const automation = new FakeAutomation();
  automation.processResults.set("git", git);
  automation.processResults.set("open", open);
  const runProcess = automation.runProcess.bind(automation);
  automation.runProcess = async (file, args) => {
    if (file === "git" && args.includes("rev-parse")) {
      automation.calls.push({ method: "runProcess", args: [file, [...args]] });
      return { exitCode: 0, stdout: `${path ?? ""}\n` };
    }
    return runProcess(file, args);
  };
  const { logger, lines } = recordingLogger();
  const flow = createOpenRepoFlow({ roots: { currentRepositoryPath: async () => path }, automation, logger });
  return { automation, flow, lines };
}
const processCalls = (a: FakeAutomation) => a.calls.filter((c) => c.method === "runProcess").map((c) => c.args);
describe("OpenRepoFlow", () => {
  it("looks up origin with an argument array and opens exactly the validated URL once", async () => {
    const { automation, flow } = setup(REPO, { exitCode: 0, stdout: "https://github.com/org/repo.git\n" });
    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });
    expect(processCalls(automation)).toEqual([
      ["git", ["-C", REPO, "rev-parse", "--show-toplevel"]],
      ["git", ["-C", REPO, "remote", "get-url", "origin"]],
      ["open", ["https://github.com/org/repo"]],
    ]);
    expect(automation.methodNames).not.toContain("notify");
    expect(flow.submitsPrompt).toBeUndefined();
  });
  it.each([
    ["no repository", undefined, { exitCode: 0, stdout: "https://github.com/o/r" }],
    ["git fails", REPO, { exitCode: 128, stdout: "" }],
    ["empty output", REPO, { exitCode: 0, stdout: "\n" }],
    ["ssh remote", REPO, { exitCode: 0, stdout: "git@github.com:o/r.git\n" }],
    ["credentials", REPO, { exitCode: 0, stdout: "https://u:tok@github.com/o/r.git\n" }],
    ["http scheme", REPO, { exitCode: 0, stdout: "http://github.com/o/r\n" }],
  ])("%s: one fixed notification, alert, no open", async (_name, path, git) => {
    const { automation, flow, lines } = setup(path, git);
    await expect(flow.run()).resolves.toEqual({ feedback: "alert" });
    const expectedMessage = path === undefined ? NO_CURRENT_WORKSPACE_MESSAGE : NO_SAFE_ORIGIN_MESSAGE;
    expect(automation.calls.filter((c) => c.method === "notify").map((c) => c.args[1])).toEqual([expectedMessage]);
    expect(processCalls(automation).some((a) => a[0] === "open")).toBe(false);
    expect(lines.join("\n")).not.toMatch(/secret-project|tok|github/);
  });
  it("alerts and does not log the path when open fails", async () => {
    const { automation, flow, lines } = setup(REPO, { exitCode: 0, stdout: "https://github.com/o/r" }, { exitCode: 1, stdout: "" });
    await expect(flow.run()).resolves.toEqual({ feedback: "alert" });
    expect(automation.calls.filter((c) => c.method === "notify")).toHaveLength(1);
    expect(lines.join("\n")).not.toMatch(/secret-project|github/);
  });
  it("shows the fixed notification when repository-root lookup rejects", async () => {
    const automation = new FakeAutomation();
    const { logger } = recordingLogger();
    const flow = createOpenRepoFlow({
      roots: { currentRepositoryPath: async () => { throw new Error("lookup failed"); } },
      automation,
      logger,
    });
    await expect(flow.run()).resolves.toEqual({ feedback: "alert" });
    expect(automation.calls.filter((c) => c.method === "notify").map((c) => c.args[1])).toEqual([NO_SAFE_ORIGIN_MESSAGE]);
  });
  it("shows the fixed notification when opening the remote rejects", async () => {
    const automation = new FakeAutomation();
    automation.processResults.set("git", { exitCode: 0, stdout: "https://github.com/o/r" });
    automation.runProcess = async (file, args) => {
      automation.calls.push({ method: "runProcess", args: [file, [...args]] });
      if (file === "open") throw new Error("open failed");
      return { exitCode: 0, stdout: "https://github.com/o/r" };
    };
    const { logger } = recordingLogger();
    const flow = createOpenRepoFlow({
      roots: { currentRepositoryPath: async () => REPO },
      automation,
      logger,
    });
    await expect(flow.run()).resolves.toEqual({ feedback: "alert" });
    expect(automation.calls.filter((c) => c.method === "notify").map((c) => c.args[1])).toEqual([NO_SAFE_ORIGIN_MESSAGE]);
  });
});
