/**
 * Static JXA sources for `/usr/bin/osascript -l JavaScript -e <script> <args...>`
 * (design: "Terminal and keystroke ports", R27.2, R27.3).
 *
 * Every script is fixed text. Values never enter the source: each script reads
 * them only from `argv` in `run(argv)` and prints JSON on stdout (the return
 * value of `run`). This file holds no template substitution and no string
 * concatenation, and no other file builds script text; source scans check both.
 */

/** The Terminal_Apps the CLI drawer drives. */
export type TerminalApp = "iterm2" | "terminal";

/** Bundle ids, as the scripts address them. */
export const TERMINAL_BUNDLE_IDS: Readonly<Record<TerminalApp, string>> = {
  iterm2: "com.googlecode.iterm2",
  terminal: "com.apple.Terminal",
};

/**
 * argv: `[command]`. Opens a new window in the app and runs the command line
 * there, then brings the app to the front. Prints `{"ok":true}`, or
 * `{"ok":false,"error":"bad-argv"}` without touching the app.
 */
export const OPEN_WINDOW: Readonly<Record<TerminalApp, string>> = {
  iterm2: [
    "function run(argv) {",
    "  if (argv.length !== 1 || typeof argv[0] !== 'string' || argv[0].length === 0) {",
    "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
    "  }",
    "  var app = Application('com.googlecode.iterm2');",
    "  var win = app.createWindowWithDefaultProfile();",
    "  win.currentSession().write({ text: argv[0] });",
    "  app.activate();",
    "  return JSON.stringify({ ok: true });",
    "}",
  ].join("\n"),
  terminal: [
    "function run(argv) {",
    "  if (argv.length !== 1 || typeof argv[0] !== 'string' || argv[0].length === 0) {",
    "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
    "  }",
    "  var app = Application('com.apple.Terminal');",
    "  app.doScript(argv[0]);",
    "  app.activate();",
    "  return JSON.stringify({ ok: true });",
    "}",
  ].join("\n"),
};

/**
 * argv: `[]`. Lists the tty of every tab (Terminal.app) or every session
 * (iTerm2) as the app reports it, for example `/dev/ttys003`. The port
 * normalizes them (R4.5). Prints `{"ttys":[...]}`; empty or non-string values
 * are skipped. Apple event errors are rethrown, so `mac/errors.ts` maps them.
 */
export const LIST_TTYS: Readonly<Record<TerminalApp, string>> = {
  iterm2: [
    "function run(argv) {",
    "  if (argv.length !== 0) {",
    "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
    "  }",
    "  var app = Application('com.googlecode.iterm2');",
    "  var ttys = [];",
    "  app.windows().forEach(function (w) {",
    "    w.tabs().forEach(function (t) {",
    "      t.sessions().forEach(function (s) {",
    "        var tty = s.tty();",
    "        if (typeof tty === 'string' && tty.length > 0) ttys.push(tty);",
    "      });",
    "    });",
    "  });",
    "  return JSON.stringify({ ttys: ttys });",
    "}",
  ].join("\n"),
  terminal: [
    "function run(argv) {",
    "  if (argv.length !== 0) {",
    "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
    "  }",
    "  var app = Application('com.apple.Terminal');",
    "  var ttys = [];",
    "  app.windows().forEach(function (w) {",
    "    w.tabs().forEach(function (t) {",
    "      var tty = t.tty();",
    "      if (typeof tty === 'string' && tty.length > 0) ttys.push(tty);",
    "    });",
    "  });",
    "  return JSON.stringify({ ttys: ttys });",
    "}",
  ].join("\n"),
};

/**
 * argv: `[tty]`, as `ttysNNN` or `/dev/ttysNNN`. Finds the first session
 * (iTerm2) or tab (Terminal.app) whose tty matches and brings it to the front.
 * Prints `{"result":"focused"}` or `{"result":"not-found"}`, and
 * `{"ok":false,"error":"bad-argv"}` without touching the app for any other argv.
 * iTerm2: `select()` the session, its tab and its window, then `activate()`.
 * Terminal.app: set `selectedTab` of the window, set its `index` to 1, then
 * `activate()`. Apple event errors are rethrown.
 */
export const FOCUS_TTY: Readonly<Record<TerminalApp, string>> = {
  iterm2: [
    "function run(argv) {",
    "  function bare(s) {",
    "    return s.indexOf('/dev/') === 0 ? s.slice(5) : s;",
    "  }",
    "  if (argv.length !== 1 || typeof argv[0] !== 'string' || !/^ttys[0-9]{1,6}$/.test(bare(argv[0]))) {",
    "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
    "  }",
    "  var want = bare(argv[0]);",
    "  var app = Application('com.googlecode.iterm2');",
    "  var found = app.windows().some(function (w) {",
    "    return w.tabs().some(function (t) {",
    "      return t.sessions().some(function (s) {",
    "        var tty = s.tty();",
    "        if (typeof tty !== 'string' || bare(tty) !== want) return false;",
    "        s.select();",
    "        t.select();",
    "        w.select();",
    "        return true;",
    "      });",
    "    });",
    "  });",
    "  if (!found) return JSON.stringify({ result: 'not-found' });",
    "  app.activate();",
    "  return JSON.stringify({ result: 'focused' });",
    "}",
  ].join("\n"),
  terminal: [
    "function run(argv) {",
    "  function bare(s) {",
    "    return s.indexOf('/dev/') === 0 ? s.slice(5) : s;",
    "  }",
    "  if (argv.length !== 1 || typeof argv[0] !== 'string' || !/^ttys[0-9]{1,6}$/.test(bare(argv[0]))) {",
    "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
    "  }",
    "  var want = bare(argv[0]);",
    "  var app = Application('com.apple.Terminal');",
    "  var found = app.windows().some(function (w) {",
    "    return w.tabs().some(function (t) {",
    "      var tty = t.tty();",
    "      if (typeof tty !== 'string' || bare(tty) !== want) return false;",
    "      w.selectedTab = t;",
    "      w.index = 1;",
    "      return true;",
    "    });",
    "  });",
    "  if (!found) return JSON.stringify({ result: 'not-found' });",
    "  app.activate();",
    "  return JSON.stringify({ result: 'focused' });",
    "}",
  ].join("\n"),
};

/** Fixed prompt of the folder chooser (design table). */
export const CHOOSE_FOLDER_PROMPT = "Choose a folder for the new Kiro CLI session";

/**
 * argv: `[]` or `[defaultLocation]`. Shows the System Events folder chooser,
 * the same for both Terminal_Apps. Prints `{"path":"<posix path>"}`, or
 * `{"cancelled":true}` on error -128. Any other error is rethrown, so osascript
 * exits non-zero and `mac/errors.ts` maps it.
 */
export const CHOOSE_FOLDER = [
  "function run(argv) {",
  "  if (argv.length > 1 || (argv.length === 1 && typeof argv[0] !== 'string')) {",
  "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
  "  }",
  "  var se = Application('System Events');",
  "  se.includeStandardAdditions = true;",
  "  se.activate();",
  "  var options = { withPrompt: 'Choose a folder for the new Kiro CLI session' };",
  "  if (argv.length === 1 && argv[0].length > 0) {",
  "    options.defaultLocation = Path(argv[0]);",
  "  }",
  "  try {",
  "    var folder = se.chooseFolder(options);",
  "    return JSON.stringify({ path: folder.toString() });",
  "  } catch (e) {",
  "    if (e && e.errorNumber === -128) {",
  "      return JSON.stringify({ cancelled: true });",
  "    }",
  "    throw e;",
  "  }",
  "}",
].join("\n");
