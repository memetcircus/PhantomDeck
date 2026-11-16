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

/**
 * argv: `[]`. Reads the System Events frontmost process bundle id. When that
 * is this script's app, also reads its front tab tty: iTerm2
 * `currentWindow().currentSession().tty()`, Terminal.app
 * `windows[0].selectedTab().tty()`. The app is addressed only when it is
 * frontmost, so it is running. Prints `{"bundleId":<string|null>,"tty":<string|null>}`.
 * A missing window gives a null tty; an Automation refusal (-1743) is rethrown.
 */
export const FRONT_TAB: Readonly<Record<TerminalApp, string>> = {
  iterm2: [
    "function run(argv) {",
    "  if (argv.length !== 0) {",
    "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
    "  }",
    "  var se = Application('System Events');",
    "  var procs = se.processes.whose({ frontmost: true })();",
    "  var bundleId = procs.length > 0 ? procs[0].bundleIdentifier() : null;",
    "  if (typeof bundleId !== 'string' || bundleId.length === 0) bundleId = null;",
    "  if (bundleId !== 'com.googlecode.iterm2') {",
    "    return JSON.stringify({ bundleId: bundleId, tty: null });",
    "  }",
    "  var tty = null;",
    "  try {",
    "    tty = Application('com.googlecode.iterm2').currentWindow().currentSession().tty();",
    "  } catch (e) {",
    "    if (e && e.errorNumber === -1743) throw e;",
    "    tty = null;",
    "  }",
    "  if (typeof tty !== 'string' || tty.length === 0) tty = null;",
    "  return JSON.stringify({ bundleId: bundleId, tty: tty });",
    "}",
  ].join("\n"),
  terminal: [
    "function run(argv) {",
    "  if (argv.length !== 0) {",
    "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
    "  }",
    "  var se = Application('System Events');",
    "  var procs = se.processes.whose({ frontmost: true })();",
    "  var bundleId = procs.length > 0 ? procs[0].bundleIdentifier() : null;",
    "  if (typeof bundleId !== 'string' || bundleId.length === 0) bundleId = null;",
    "  if (bundleId !== 'com.apple.Terminal') {",
    "    return JSON.stringify({ bundleId: bundleId, tty: null });",
    "  }",
    "  var tty = null;",
    "  try {",
    "    tty = Application('com.apple.Terminal').windows[0].selectedTab().tty();",
    "  } catch (e) {",
    "    if (e && e.errorNumber === -1743) throw e;",
    "    tty = null;",
    "  }",
    "  if (typeof tty !== 'string' || tty.length === 0) tty = null;",
    "  return JSON.stringify({ bundleId: bundleId, tty: tty });",
    "}",
  ].join("\n"),
};

/**
 * argv: `[expectedBundleId, expectedTty, text]`. The only script that types
 * (R17.1). It accepts only this app's bundle id, a `ttysNNN` tty and a text
 * that is empty or one of `/voice`, `/compact`, `/tangent`, `/model <id>`
 * (Model_Id pattern); any other argv prints `bad-argv` and touches nothing.
 *
 * Right before typing it re-reads the frontmost bundle id and the front tab
 * tty in this same process (R16.4). A mismatch prints
 * `{"result":"guard-failed:<reason>"}` (`not-terminal`, `wrong-app` or
 * `wrong-tab`) and types nothing. Else System Events `keystroke(text)` when the
 * text is not empty, then one `keyCode(36)` (Enter), and `{"result":"sent"}`.
 */
export const SEND_FIXED: Readonly<Record<TerminalApp, string>> = {
  iterm2: [
    "function run(argv) {",
    "  function bare(s) {",
    "    return s.indexOf('/dev/') === 0 ? s.slice(5) : s;",
    "  }",
    "  if (",
    "    argv.length !== 3 ||",
    "    typeof argv[0] !== 'string' || typeof argv[1] !== 'string' || typeof argv[2] !== 'string' ||",
    "    argv[0] !== 'com.googlecode.iterm2' ||",
    "    !/^ttys[0-9]{1,6}$/.test(bare(argv[1])) ||",
    "    !/^(?:\\/voice|\\/compact|\\/tangent|\\/model [A-Za-z0-9._:-]{1,64})?$/.test(argv[2])",
    "  ) {",
    "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
    "  }",
    "  var want = bare(argv[1]);",
    "  var se = Application('System Events');",
    "  var procs = se.processes.whose({ frontmost: true })();",
    "  var front = procs.length > 0 ? procs[0].bundleIdentifier() : null;",
    "  if (front !== 'com.googlecode.iterm2') {",
    "    var reason = front === 'com.apple.Terminal' ? 'guard-failed:wrong-app' : 'guard-failed:not-terminal';",
    "    return JSON.stringify({ result: reason });",
    "  }",
    "  var tty = null;",
    "  try {",
    "    tty = Application('com.googlecode.iterm2').currentWindow().currentSession().tty();",
    "  } catch (e) {",
    "    if (e && e.errorNumber === -1743) throw e;",
    "    tty = null;",
    "  }",
    "  if (typeof tty !== 'string' || bare(tty) !== want) {",
    "    return JSON.stringify({ result: 'guard-failed:wrong-tab' });",
    "  }",
    "  if (argv[2].length > 0) se.keystroke(argv[2]);",
    "  se.keyCode(36);",
    "  return JSON.stringify({ result: 'sent' });",
    "}",
  ].join("\n"),
  terminal: [
    "function run(argv) {",
    "  function bare(s) {",
    "    return s.indexOf('/dev/') === 0 ? s.slice(5) : s;",
    "  }",
    "  if (",
    "    argv.length !== 3 ||",
    "    typeof argv[0] !== 'string' || typeof argv[1] !== 'string' || typeof argv[2] !== 'string' ||",
    "    argv[0] !== 'com.apple.Terminal' ||",
    "    !/^ttys[0-9]{1,6}$/.test(bare(argv[1])) ||",
    "    !/^(?:\\/voice|\\/compact|\\/tangent|\\/model [A-Za-z0-9._:-]{1,64})?$/.test(argv[2])",
    "  ) {",
    "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
    "  }",
    "  var want = bare(argv[1]);",
    "  var se = Application('System Events');",
    "  var procs = se.processes.whose({ frontmost: true })();",
    "  var front = procs.length > 0 ? procs[0].bundleIdentifier() : null;",
    "  if (front !== 'com.apple.Terminal') {",
    "    var reason = front === 'com.googlecode.iterm2' ? 'guard-failed:wrong-app' : 'guard-failed:not-terminal';",
    "    return JSON.stringify({ result: reason });",
    "  }",
    "  var tty = null;",
    "  try {",
    "    tty = Application('com.apple.Terminal').windows[0].selectedTab().tty();",
    "  } catch (e) {",
    "    if (e && e.errorNumber === -1743) throw e;",
    "    tty = null;",
    "  }",
    "  if (typeof tty !== 'string' || bare(tty) !== want) {",
    "    return JSON.stringify({ result: 'guard-failed:wrong-tab' });",
    "  }",
    "  if (argv[2].length > 0) se.keystroke(argv[2]);",
    "  se.keyCode(36);",
    "  return JSON.stringify({ result: 'sent' });",
    "}",
  ].join("\n"),
};

/**
 * argv: `[expectedBundleId, expectedTty]`. The Interrupt_Key of hold to stop
 * (R32.9). It accepts only this app's bundle id and a `ttysNNN` tty; any other
 * argv prints `bad-argv` and touches nothing.
 *
 * Right before the keystroke it re-reads the frontmost bundle id and the front
 * tab tty in this same process, as `SEND_FIXED` does (R32.4). A mismatch
 * prints `{"result":"guard-failed:<reason>"}` and types nothing. Else exactly
 * one System Events `keyCode(8, { using: 'control down' })` (Ctrl+C), no
 * text and no Enter, and `{"result":"sent"}`.
 */
export const SEND_INTERRUPT: Readonly<Record<TerminalApp, string>> = {
  iterm2: [
    "function run(argv) {",
    "  function bare(s) {",
    "    return s.indexOf('/dev/') === 0 ? s.slice(5) : s;",
    "  }",
    "  if (",
    "    argv.length !== 2 ||",
    "    typeof argv[0] !== 'string' || typeof argv[1] !== 'string' ||",
    "    argv[0] !== 'com.googlecode.iterm2' ||",
    "    !/^ttys[0-9]{1,6}$/.test(bare(argv[1]))",
    "  ) {",
    "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
    "  }",
    "  var want = bare(argv[1]);",
    "  var se = Application('System Events');",
    "  var procs = se.processes.whose({ frontmost: true })();",
    "  var front = procs.length > 0 ? procs[0].bundleIdentifier() : null;",
    "  if (front !== 'com.googlecode.iterm2') {",
    "    var reason = front === 'com.apple.Terminal' ? 'guard-failed:wrong-app' : 'guard-failed:not-terminal';",
    "    return JSON.stringify({ result: reason });",
    "  }",
    "  var tty = null;",
    "  try {",
    "    tty = Application('com.googlecode.iterm2').currentWindow().currentSession().tty();",
    "  } catch (e) {",
    "    if (e && e.errorNumber === -1743) throw e;",
    "    tty = null;",
    "  }",
    "  if (typeof tty !== 'string' || bare(tty) !== want) {",
    "    return JSON.stringify({ result: 'guard-failed:wrong-tab' });",
    "  }",
    "  se.keyCode(8, { using: 'control down' });",
    "  return JSON.stringify({ result: 'sent' });",
    "}",
  ].join("\n"),
  terminal: [
    "function run(argv) {",
    "  function bare(s) {",
    "    return s.indexOf('/dev/') === 0 ? s.slice(5) : s;",
    "  }",
    "  if (",
    "    argv.length !== 2 ||",
    "    typeof argv[0] !== 'string' || typeof argv[1] !== 'string' ||",
    "    argv[0] !== 'com.apple.Terminal' ||",
    "    !/^ttys[0-9]{1,6}$/.test(bare(argv[1]))",
    "  ) {",
    "    return JSON.stringify({ ok: false, error: 'bad-argv' });",
    "  }",
    "  var want = bare(argv[1]);",
    "  var se = Application('System Events');",
    "  var procs = se.processes.whose({ frontmost: true })();",
    "  var front = procs.length > 0 ? procs[0].bundleIdentifier() : null;",
    "  if (front !== 'com.apple.Terminal') {",
    "    var reason = front === 'com.googlecode.iterm2' ? 'guard-failed:wrong-app' : 'guard-failed:not-terminal';",
    "    return JSON.stringify({ result: reason });",
    "  }",
    "  var tty = null;",
    "  try {",
    "    tty = Application('com.apple.Terminal').windows[0].selectedTab().tty();",
    "  } catch (e) {",
    "    if (e && e.errorNumber === -1743) throw e;",
    "    tty = null;",
    "  }",
    "  if (typeof tty !== 'string' || bare(tty) !== want) {",
    "    return JSON.stringify({ result: 'guard-failed:wrong-tab' });",
    "  }",
    "  se.keyCode(8, { using: 'control down' });",
    "  return JSON.stringify({ result: 'sent' });",
    "}",
  ].join("\n"),
};
