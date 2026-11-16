/**
 * Runs the static JXA sources in a Node `vm` context with fake `Application`
 * and `Path` globals. No osascript runs; the fakes record every call.
 */
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  CHOOSE_FOLDER,
  CHOOSE_FOLDER_PROMPT,
  FOCUS_TTY,
  FRONT_TAB,
  LIST_TTYS,
  OPEN_WINDOW,
  SEND_FIXED,
  SEND_INTERRUPT,
  TERMINAL_BUNDLE_IDS,
} from "../src/mac/scripts";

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

/** iTerm2 fake: window -> tab -> session ttys. Records select() and activate(). */
function iterm(layout: (string | null)[][][]) {
  return (calls: Call[]) => () => ({
    windows: () =>
      layout.map((tabs, w) => ({
        select: () => calls.push(["select", `w${w}`]),
        tabs: () =>
          tabs.map((sessions, t) => ({
            select: () => calls.push(["select", `w${w}t${t}`]),
            sessions: () =>
              sessions.map((tty, s) => ({
                tty: () => tty,
                select: () => calls.push(["select", `w${w}t${t}s${s}`]),
              })),
          })),
      })),
    activate: () => calls.push(["activate"]),
  });
}

/** Terminal.app fake: window -> tab ttys. Records selectedTab and index writes. */
function terminal(layout: (string | null)[][]) {
  return (calls: Call[]) => () => ({
    windows: () =>
      layout.map((tabs, w) => {
        const tabObjs = tabs.map((tty, t) => ({ tty: () => tty, id: `w${w}t${t}` }));
        return {
          tabs: () => tabObjs,
          set selectedTab(tab: { id: string }) {
            calls.push(["selectedTab", `w${w}`, tab.id]);
          },
          set index(i: number) {
            calls.push(["index", `w${w}`, i]);
          },
        };
      }),
    activate: () => calls.push(["activate"]),
  });
}

describe("LIST_TTYS", () => {
  it("iTerm2: every session of every tab of every window, skipping empty values", () => {
    const { out, calls } = runScript(
      LIST_TTYS.iterm2,
      [],
      iterm([[["/dev/ttys001", "/dev/ttys002"], ["/dev/ttys003"]], [["", null, "/dev/ttys004"]]]),
    );
    expect(out).toEqual({ ttys: ["/dev/ttys001", "/dev/ttys002", "/dev/ttys003", "/dev/ttys004"] });
    expect(calls).toEqual([["Application", TERMINAL_BUNDLE_IDS.iterm2]]);
  });

  it("Terminal.app: every tab of every window", () => {
    const { out, calls } = runScript(LIST_TTYS.terminal, [], terminal([["/dev/ttys005"], ["/dev/ttys006", null]]));
    expect(out).toEqual({ ttys: ["/dev/ttys005", "/dev/ttys006"] });
    expect(calls).toEqual([["Application", TERMINAL_BUNDLE_IDS.terminal]]);
  });

  it("prints an empty list with no windows, and rejects any argv", () => {
    expect(runScript(LIST_TTYS.iterm2, [], iterm([])).out).toEqual({ ttys: [] });
    for (const script of [LIST_TTYS.iterm2, LIST_TTYS.terminal]) {
      const { out, calls } = runScript(script, ["x"], () => () => ({}));
      expect(out).toEqual({ ok: false, error: "bad-argv" });
      expect(calls).toEqual([]);
    }
  });
});

describe("FOCUS_TTY", () => {
  const ITERM = [[["/dev/ttys001"], ["/dev/ttys002", "/dev/ttys003"]], [["/dev/ttys004"]]];

  it.each(["ttys003", "/dev/ttys003"])("iTerm2: selects session, tab and window, then activates (%s)", (tty) => {
    const { out, calls } = runScript(FOCUS_TTY.iterm2, [tty], iterm(ITERM));
    expect(out).toEqual({ result: "focused" });
    expect(calls).toEqual([
      ["Application", TERMINAL_BUNDLE_IDS.iterm2],
      ["select", "w0t1s1"],
      ["select", "w0t1"],
      ["select", "w0"],
      ["activate"],
    ]);
  });

  it("iTerm2: not-found without select or activate", () => {
    const { out, calls } = runScript(FOCUS_TTY.iterm2, ["ttys009"], iterm(ITERM));
    expect(out).toEqual({ result: "not-found" });
    expect(calls).toEqual([["Application", TERMINAL_BUNDLE_IDS.iterm2]]);
  });

  it("Terminal.app: sets selectedTab and index 1 of the window, then activates", () => {
    const { out, calls } = runScript(
      FOCUS_TTY.terminal,
      ["ttys007"],
      terminal([["/dev/ttys005"], ["/dev/ttys006", "/dev/ttys007"]]),
    );
    expect(out).toEqual({ result: "focused" });
    expect(calls).toEqual([
      ["Application", TERMINAL_BUNDLE_IDS.terminal],
      ["selectedTab", "w1", "w1t1"],
      ["index", "w1", 1],
      ["activate"],
    ]);
  });

  it("Terminal.app: not-found without writes or activate", () => {
    const { out, calls } = runScript(FOCUS_TTY.terminal, ["/dev/ttys001"], terminal([["/dev/ttys005"]]));
    expect(out).toEqual({ result: "not-found" });
    expect(calls).toEqual([["Application", TERMINAL_BUNDLE_IDS.terminal]]);
  });

  it.each([[[]], [[""]], [["ttys001", "ttys002"]], [["??"]], [["/dev/console"]], [["ttys1; rm"]], [[7]]])(
    "rejects argv %j without addressing the app",
    (argv) => {
      for (const script of [FOCUS_TTY.iterm2, FOCUS_TTY.terminal]) {
        const { out, calls } = runScript(script, argv, () => () => ({}));
        expect(out).toEqual({ ok: false, error: "bad-argv" });
        expect(calls).toEqual([]);
      }
    },
  );
});

/**
 * Fake System Events plus both Terminal_Apps for FRONT_TAB and SEND_FIXED.
 * `front` is the frontmost bundle id (null: no frontmost process); `tty` the
 * front tab tty each app reports, or an Error its tty read throws.
 */
function desktop(o: { front: string | null; tty?: string | null | Error }) {
  return (calls: Call[]) => (name: string) => {
    const tty = () => {
      calls.push(["tty", name]);
      if (o.tty instanceof Error) throw o.tty;
      return o.tty ?? null;
    };
    if (name === "System Events") {
      return {
        processes: {
          whose: (q: unknown) => {
            calls.push(["whose", q]);
            return () => (o.front === null ? [] : [{ bundleIdentifier: () => o.front }]);
          },
        },
        keystroke: (text: unknown) => calls.push(["keystroke", text]),
        keyCode: (code: unknown, opts?: unknown) => calls.push(opts === undefined ? ["keyCode", code] : ["keyCode", code, opts]),
      };
    }
    if (name === TERMINAL_BUNDLE_IDS.iterm2) {
      return { currentWindow: () => ({ currentSession: () => ({ tty }) }) };
    }
    return { windows: [{ selectedTab: () => ({ tty }) }] };
  };
}

const typed = (calls: Call[]) => calls.filter((c) => c[0] === "keystroke" || c[0] === "keyCode");

describe("FRONT_TAB", () => {
  for (const app of ["iterm2", "terminal"] as const) {
    const own = TERMINAL_BUNDLE_IDS[app];
    it(`${app}: prints the frontmost bundle id and the front tab tty when the app is in front`, () => {
      const { out, calls } = runScript(FRONT_TAB[app], [], desktop({ front: own, tty: "/dev/ttys004" }));
      expect(out).toEqual({ bundleId: own, tty: "/dev/ttys004" });
      expect(calls.filter((c) => c[0] === "Application")).toEqual([["Application", "System Events"], ["Application", own]]);
      expect(calls).toContainEqual(["whose", { frontmost: true }]);
      expect(typed(calls)).toEqual([]);
    });

    it(`${app}: another app in front is not addressed and gives a null tty`, () => {
      const { out, calls } = runScript(FRONT_TAB[app], [], desktop({ front: "com.apple.finder", tty: "/dev/ttys004" }));
      expect(out).toEqual({ bundleId: "com.apple.finder", tty: null });
      expect(calls.filter((c) => c[0] === "Application")).toEqual([["Application", "System Events"]]);
    });

    it(`${app}: no frontmost process and a failing tty read give nulls; -1743 is rethrown`, () => {
      expect(runScript(FRONT_TAB[app], [], desktop({ front: null })).out).toEqual({ bundleId: null, tty: null });
      expect(runScript(FRONT_TAB[app], [], desktop({ front: own, tty: new Error("no window") })).out).toEqual({
        bundleId: own,
        tty: null,
      });
      const denied = Object.assign(new Error("Not authorized"), { errorNumber: -1743 });
      expect(() => runScript(FRONT_TAB[app], [], desktop({ front: own, tty: denied }))).toThrow("Not authorized");
    });

    it(`${app}: rejects any argv without addressing an app`, () => {
      const { out, calls } = runScript(FRONT_TAB[app], ["x"], desktop({ front: own }));
      expect(out).toEqual({ ok: false, error: "bad-argv" });
      expect(calls).toEqual([]);
    });
  }
});

describe("SEND_FIXED", () => {
  for (const app of ["iterm2", "terminal"] as const) {
    const own = TERMINAL_BUNDLE_IDS[app];
    const other = app === "iterm2" ? TERMINAL_BUNDLE_IDS.terminal : TERMINAL_BUNDLE_IDS.iterm2;

    it.each(["/voice", "/compact", "/tangent", "/model claude-sonnet-5.5"])(
      `${app}: re-checks front app and tty, then types %s and one Enter`,
      (text) => {
        const { out, calls } = runScript(SEND_FIXED[app], [own, "ttys004", text], desktop({ front: own, tty: "/dev/ttys004" }));
        expect(out).toEqual({ result: "sent" });
        expect(typed(calls)).toEqual([["keystroke", text], ["keyCode", 36]]);
        // The re-check runs before the first keystroke.
        expect(calls.findIndex((c) => c[0] === "tty")).toBeLessThan(calls.findIndex((c) => c[0] === "keystroke"));
      },
    );

    it(`${app}: an empty text types only Enter`, () => {
      const { out, calls } = runScript(SEND_FIXED[app], [own, "/dev/ttys004", ""], desktop({ front: own, tty: "/dev/ttys004" }));
      expect(out).toEqual({ result: "sent" });
      expect(typed(calls)).toEqual([["keyCode", 36]]);
    });

    it(`${app}: a mismatch types nothing and names the reason`, () => {
      const cases: Array<[{ front: string | null; tty?: string | null | Error }, string]> = [
        [{ front: "com.apple.finder", tty: "/dev/ttys004" }, "guard-failed:not-terminal"],
        [{ front: null }, "guard-failed:not-terminal"],
        [{ front: other, tty: "/dev/ttys004" }, "guard-failed:wrong-app"],
        [{ front: own, tty: "/dev/ttys005" }, "guard-failed:wrong-tab"],
        [{ front: own, tty: null }, "guard-failed:wrong-tab"],
        [{ front: own, tty: new Error("no window") }, "guard-failed:wrong-tab"],
      ];
      for (const [world, result] of cases) {
        const { out, calls } = runScript(SEND_FIXED[app], [own, "ttys004", "/voice"], desktop(world));
        expect(out, JSON.stringify(world)).toEqual({ result });
        expect(typed(calls)).toEqual([]);
      }
    });

    it(`${app}: rejects argv that is not this app, a tty and a Fixed_Command text, touching nothing`, () => {
      const bad: unknown[][] = [
        [],
        [own, "ttys004"],
        [own, "ttys004", "/voice", "x"],
        [other, "ttys004", "/voice"],
        [own, "??", "/voice"],
        [own, "ttys004; rm", "/voice"],
        [own, "ttys004", "hello"],
        [own, "ttys004", "/voice\n"],
        [own, "ttys004", "/model a b"],
        [own, "ttys004", "/model 'x'"],
        [own, "ttys004", "/compact now"],
        [own, "ttys004", 7],
      ];
      for (const argv of bad) {
        const { out, calls } = runScript(SEND_FIXED[app], argv, desktop({ front: own, tty: "/dev/ttys004" }));
        expect(out, JSON.stringify(argv)).toEqual({ ok: false, error: "bad-argv" });
        expect(calls).toEqual([]);
      }
    });
  }
});

describe("SEND_INTERRUPT", () => {
  for (const app of ["iterm2", "terminal"] as const) {
    const own = TERMINAL_BUNDLE_IDS[app];
    const other = app === "iterm2" ? TERMINAL_BUNDLE_IDS.terminal : TERMINAL_BUNDLE_IDS.iterm2;

    it(`${app}: re-checks front app and tty, then sends exactly one Ctrl+C, no text and no Enter`, () => {
      for (const tty of ["ttys004", "/dev/ttys004"]) {
        const { out, calls } = runScript(SEND_INTERRUPT[app], [own, tty], desktop({ front: own, tty: "/dev/ttys004" }));
        expect(out).toEqual({ result: "sent" });
        expect(typed(calls)).toEqual([["keyCode", 8, { using: "control down" }]]);
        expect(calls.findIndex((c) => c[0] === "tty")).toBeLessThan(calls.findIndex((c) => c[0] === "keyCode"));
      }
    });

    it(`${app}: a mismatch types nothing and names the reason`, () => {
      const cases: Array<[{ front: string | null; tty?: string | null | Error }, string]> = [
        [{ front: "com.apple.finder", tty: "/dev/ttys004" }, "guard-failed:not-terminal"],
        [{ front: null }, "guard-failed:not-terminal"],
        [{ front: other, tty: "/dev/ttys004" }, "guard-failed:wrong-app"],
        [{ front: own, tty: "/dev/ttys005" }, "guard-failed:wrong-tab"],
        [{ front: own, tty: null }, "guard-failed:wrong-tab"],
        [{ front: own, tty: new Error("no window") }, "guard-failed:wrong-tab"],
      ];
      for (const [world, result] of cases) {
        const { out, calls } = runScript(SEND_INTERRUPT[app], [own, "ttys004"], desktop(world));
        expect(out, JSON.stringify(world)).toEqual({ result });
        expect(typed(calls)).toEqual([]);
      }
      const denied = Object.assign(new Error("Not authorized"), { errorNumber: -1743 });
      expect(() => runScript(SEND_INTERRUPT[app], [own, "ttys004"], desktop({ front: own, tty: denied }))).toThrow(
        "Not authorized",
      );
    });

    it(`${app}: rejects argv that is not this app and a tty, touching nothing`, () => {
      const bad: unknown[][] = [[], [own], [own, "ttys004", ""], [own, "ttys004", "/voice"], [other, "ttys004"], [own, "??"], [own, 4]];
      for (const argv of bad) {
        const { out, calls } = runScript(SEND_INTERRUPT[app], argv, desktop({ front: own, tty: "/dev/ttys004" }));
        expect(out, JSON.stringify(argv)).toEqual({ ok: false, error: "bad-argv" });
        expect(calls).toEqual([]);
      }
    });
  }
});
