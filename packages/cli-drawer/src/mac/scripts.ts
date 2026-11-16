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
