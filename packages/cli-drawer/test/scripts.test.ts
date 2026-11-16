/**
 * Runs the static JXA sources in a Node `vm` context with fake `Application`
 * and `Path` globals. No osascript runs; the fakes record every call.
 */
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { CHOOSE_FOLDER, CHOOSE_FOLDER_PROMPT, OPEN_WINDOW, TERMINAL_BUNDLE_IDS } from "../src/mac/scripts";

type Call = [string, ...unknown[]];

function runScript(script: string, argv: unknown[], app: (calls: Call[]) => (name: string) => unknown) {
  const calls: Call[] = [];
  const Application = (name: string) => {
    calls.push(["Application", name]);
    return app(calls)(name);
  };
  const Path = (p: string) => ({ posix: p, toString: () => p });
  const out = runInNewContext(`${script}\nrun(argv);`, { Application, Path, argv, JSON });
  return { out: JSON.parse(out as string) as unknown, calls };
}

const COMMAND = "cd '/Users/me/my proj' && '/opt/kiro-cli' chat --resume-id \"$(rm -rf ~)\"";

describe("OPEN_WINDOW", () => {
  it("iTerm2: new default-profile window, writes argv[0] unchanged to its session, activates", () => {
    const { out, calls } = runScript(OPEN_WINDOW.iterm2, [COMMAND], (calls) => () => ({
      createWindowWithDefaultProfile: () => {
        calls.push(["createWindowWithDefaultProfile"]);
        return { currentSession: () => ({ write: (o: unknown) => calls.push(["write", o]) }) };
      },
      activate: () => calls.push(["activate"]),
    }));
    expect(out).toEqual({ ok: true });
    expect(calls).toEqual([
      ["Application", TERMINAL_BUNDLE_IDS.iterm2],
      ["createWindowWithDefaultProfile"],
      ["write", { text: COMMAND }],
      ["activate"],
    ]);
  });

  it("Terminal.app: doScript(argv[0]) unchanged, then activates", () => {
    const { out, calls } = runScript(OPEN_WINDOW.terminal, [COMMAND], (calls) => () => ({
      doScript: (c: unknown) => calls.push(["doScript", c]),
      activate: () => calls.push(["activate"]),
    }));
    expect(out).toEqual({ ok: true });
    expect(calls).toEqual([["Application", TERMINAL_BUNDLE_IDS.terminal], ["doScript", COMMAND], ["activate"]]);
  });

  it.each([[[]], [[""]], [["a", "b"]]])("rejects argv %j without addressing the app", (argv) => {
    for (const script of [OPEN_WINDOW.iterm2, OPEN_WINDOW.terminal]) {
      const { out, calls } = runScript(script, argv, () => () => ({}));
      expect(out).toEqual({ ok: false, error: "bad-argv" });
      expect(calls).toEqual([]);
    }
  });
});

describe("CHOOSE_FOLDER", () => {
  function chooser(result: () => unknown) {
    const seen: { options?: Record<string, unknown>; std?: unknown } = {};
    const run = (argv: unknown[]) =>
      runScript(CHOOSE_FOLDER, argv, (calls) => () => {
        const se: Record<string, unknown> = {
          activate: () => calls.push(["activate"]),
          chooseFolder: (o: Record<string, unknown>) => {
            seen.options = o;
            seen.std = se.includeStandardAdditions;
            return result();
          },
        };
        return se;
      });
    return { seen, run };
  }

  it("uses the fixed prompt and argv[0] as default location, prints the path", () => {
    const { seen, run } = chooser(() => ({ toString: () => "/Users/me/picked" }));
    const { out, calls } = run(["/Users/me/last"]);
    expect(out).toEqual({ path: "/Users/me/picked" });
    expect(calls[0]).toEqual(["Application", "System Events"]);
    expect(seen.std).toBe(true);
    expect(seen.options?.withPrompt).toBe(CHOOSE_FOLDER_PROMPT);
    expect(String(seen.options?.defaultLocation)).toBe("/Users/me/last");
  });

  it("omits the default location for no or empty argv", () => {
    for (const argv of [[], [""]]) {
      const { seen, run } = chooser(() => ({ toString: () => "/x" }));
      run(argv);
      expect(seen.options).toEqual({ withPrompt: CHOOSE_FOLDER_PROMPT });
    }
  });

  it("maps error -128 to cancelled and rethrows other errors", () => {
    const cancel = chooser(() => {
      throw Object.assign(new Error("User canceled."), { errorNumber: -128 });
    });
    expect(cancel.run([]).out).toEqual({ cancelled: true });
    const other = chooser(() => {
      throw Object.assign(new Error("boom"), { errorNumber: -1743 });
    });
    expect(() => other.run([])).toThrow("boom");
  });
});
