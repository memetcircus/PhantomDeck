/**
 * Source scans for `packages/cli-drawer/src` (test only, task 1.17).
 *
 * Each scan takes a `src` directory so a test can point it at the real tree or
 * at a planted fixture. Text rules run on the source with comments blanked, so
 * a comment that names a forbidden thing (for example "no Stop handler") does
 * not count. AST rules use the TypeScript parser.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";

export type CliScanRule =
  | "network-listener"
  | "cli-acp-serve"
  | "quoting-helper"
  | "inline-escape"
  | "stop-handler"
  | "work-dispatch"
  | "tmp-path"
  | "log-file"
  | "script-interpolation"
  | "script-builder"
  | "keystroke";

export interface CliScanViolation {
  /** Path relative to the scanned `src`, with `/` separators. */
  file: string;
  line: number;
  rule: CliScanRule;
  text: string;
}

/** The one module allowed to hold quoting code (R27.3, R27.5). */
export const QUOTING_MODULE = "model/quoting.ts";
/** The only two quoting helpers, both in `QUOTING_MODULE`. */
export const QUOTING_HELPERS: ReadonlySet<string> = new Set(["shellQuote", "appleScriptLiteral"]);

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(name)) yield full;
  }
}

interface SourceFile {
  rel: string;
  source: string;
  lines: string[];
  /** Source with every comment replaced by spaces; line breaks kept. */
  code: string;
  ast: ts.SourceFile;
}

/** Blank every comment, found through the parsed tree so regex and string contents are never mistaken for one. */
function blankComments(source: string, ast: ts.SourceFile): string {
  const ranges = new Map<number, number>();
  const collect = (node: ts.Node): void => {
    for (const r of ts.getLeadingCommentRanges(source, node.getFullStart()) ?? []) ranges.set(r.pos, r.end);
    for (const r of ts.getTrailingCommentRanges(source, node.getEnd()) ?? []) ranges.set(r.pos, r.end);
    for (const child of node.getChildren(ast)) collect(child);
  };
  collect(ast);
  let out = source;
  for (const [pos, end] of ranges) {
    out = out.slice(0, pos) + out.slice(pos, end).replace(/[^\n]/g, " ") + out.slice(end);
  }
  return out;
}

function load(src: string): SourceFile[] {
  try {
    if (!statSync(src).isDirectory()) return [];
  } catch {
    return [];
  }
  const files: SourceFile[] = [];
  for (const full of walk(src)) {
    const source = readFileSync(full, "utf8");
    const ast = ts.createSourceFile(full, source, ts.ScriptTarget.Latest, true);
    files.push({
      rel: relative(src, full).split(sep).join("/"),
      source,
      lines: source.split("\n"),
      code: blankComments(source, ast),
      ast,
    });
  }
  return files;
}

function textScan(src: string, rules: ReadonlyArray<{ rule: CliScanRule; re: RegExp }>): CliScanViolation[] {
  const out: CliScanViolation[] = [];
  for (const f of load(src)) {
    f.code.split("\n").forEach((code, i) => {
      for (const { rule, re } of rules) {
        if (re.test(code)) out.push({ file: f.rel, line: i + 1, rule, text: (f.lines[i] ?? "").trim() });
      }
    });
  }
  return out;
}

function at(f: SourceFile, node: ts.Node, rule: CliScanRule): CliScanViolation {
  const line = f.ast.getLineAndCharacterOfPosition(node.getStart(f.ast)).line;
  return { file: f.rel, line: line + 1, rule, text: (f.lines[line] ?? "").trim() };
}

function visitAll(f: SourceFile, visit: (node: ts.Node) => void): void {
  const go = (node: ts.Node): void => {
    visit(node);
    ts.forEachChild(node, go);
  };
  go(f.ast);
}

/** R27.1: no `createServer`, `listen(` or `net.`. */
export function scanNetworkListeners(src: string): CliScanViolation[] {
  return textScan(src, [
    { rule: "network-listener", re: /\bcreateServer\b|\blisten\s*\(|\bnet\./ },
  ]);
}

/**
 * R2.3: no `acp` or `serve` argument to `kiro-cli`. Flags any string or
 * template text that has `acp` or `serve` as a whole blank-separated word,
 * because an argv array or a command line is the only way to pass one.
 */
export function scanCliAcpServe(src: string): CliScanViolation[] {
  const out: CliScanViolation[] = [];
  const word = /(?:^|\s)(?:acp|serve)(?:\s|$)/;
  for (const f of load(src)) {
    visitAll(f, (node) => {
      if (
        (ts.isStringLiteral(node) ||
          ts.isNoSubstitutionTemplateLiteral(node) ||
          ts.isTemplateHead(node) ||
          ts.isTemplateMiddle(node) ||
          ts.isTemplateTail(node)) &&
        word.test(node.text)
      ) {
        out.push(at(f, node, "cli-acp-serve"));
      }
    });
  }
  return out;
}

function declaredName(node: ts.Node): ts.Identifier | undefined {
  if (
    (ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isVariableDeclaration(node) ||
      ts.isPropertyAssignment(node) ||
      ts.isPropertyDeclaration(node) ||
      ts.isFunctionExpression(node)) &&
    node.name !== undefined &&
    ts.isIdentifier(node.name)
  ) {
    return node.name;
  }
  return undefined;
}

/**
 * True when a `.replace` pattern matches `'`, `"` or `\`, which is what an
 * escape does. A string pattern is checked by value; a regex literal by its
 * source, where a backslash is matched only as `\\` (so `\s` is not one).
 */
function isEscapePattern(arg: ts.Expression): boolean {
  if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) return /['"\\]/.test(arg.text);
  if (ts.isRegularExpressionLiteral(arg)) return /['"]|\\\\/.test(arg.text);
  return false;
}

/**
 * R27.3, R27.5: `appleScriptLiteral` and `shellQuote` are the only quoting
 * helpers. Flags
 * - a declaration named like a quoting helper (`quot`, `escap`, `literal`)
 *   other than those two in `model/quoting.ts`;
 * - a `.replace` or `.replaceAll` whose pattern contains `'`, `"` or `\`
 *   outside `model/quoting.ts` (an inline escape).
 */
export function scanQuotingHelpers(src: string): CliScanViolation[] {
  const out: CliScanViolation[] = [];
  for (const f of load(src)) {
    const inQuoting = f.rel === QUOTING_MODULE;
    visitAll(f, (node) => {
      const name = declaredName(node);
      if (name && /quot|escap|literal/i.test(name.text) && !(inQuoting && QUOTING_HELPERS.has(name.text))) {
        out.push(at(f, name, "quoting-helper"));
      }
      if (
        !inQuoting &&
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        (node.expression.name.text === "replace" || node.expression.name.text === "replaceAll") &&
        node.arguments[0] !== undefined
      ) {
        if (isEscapePattern(node.arguments[0])) out.push(at(f, node, "inline-escape"));
      }
    });
  }
  return out;
}

/** R2.5: no Stop handler registration (no use of the core Stop handler API). */
export function scanStopHandlers(src: string): CliScanViolation[] {
  return textScan(src, [
    {
      rule: "stop-handler",
      re: /\b(?:createStopHandlers|createStopFlow|StopHandlers?|StopSource|stopHandlers|onAcceptedStop)\b/,
    },
  ]);
}

/**
 * R24.1: no work-start or work-end event to the DeckStore. Flags the store's
 * work entry points, the work reducer and the work event type names.
 */
export function scanWorkDispatch(src: string): CliScanViolation[] {
  return textScan(src, [
    {
      rule: "work-dispatch",
      re: /\b(?:hookEvent|stopKey|reduceWork|createWorkState|WORK_START|WORK_END|STOP_HOOK|STOP_KEY)\b|["'`](?:SUBMIT|ACTIVITY)["'`]/,
    },
  ]);
}

/**
 * R28.1: no `/tmp` and no log file writes. Flags temp paths, appends and write
 * streams (the shapes a log file takes), and `.log` file names. The settings
 * file of the design (`cli.json`, atomic write) uses neither.
 */
export function scanTmpAndLogFiles(src: string): CliScanViolation[] {
  return textScan(src, [
    { rule: "tmp-path", re: /\/(?:private\/)?tmp\b|\btmpdir\b|\bTMPDIR\b/ },
    {
      rule: "log-file",
      re: /\b(?:appendFile|appendFileSync|createWriteStream)\b|\.log["'`]|Library\/Logs|\/var\/log/,
    },
  ]);
}

/** The one module allowed to hold script text (R27.2, R27.3). */
export const SCRIPTS_MODULE = "mac/scripts.ts";

/** Text that marks JXA source: the `run` entry point and the scripting calls. */
const SCRIPT_MARKER =
  /function\s+run\s*\(|\bApplication\s*\(|\bdoScript\b|createWindowWithDefaultProfile|includeStandardAdditions|chooseFolder\s*\(/;

function isStringPart(node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateLiteralLikeNode {
  return (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddle(node) ||
    ts.isTemplateTail(node)
  );
}

/**
 * R27.2, R27.3: script text is static and lives only in `mac/scripts.ts`.
 * Flags
 * - in `mac/scripts.ts`: any `${`, any template with substitutions and any `+`
 *   (a value spliced into script text);
 * - in every other file: string or template text that looks like JXA source.
 */
export function scanScriptText(src: string): CliScanViolation[] {
  const out: CliScanViolation[] = [];
  for (const f of load(src)) {
    if (f.rel === SCRIPTS_MODULE) {
      f.code.split("\n").forEach((code, i) => {
        if (code.includes("${")) {
          out.push({ file: f.rel, line: i + 1, rule: "script-interpolation", text: (f.lines[i] ?? "").trim() });
        }
      });
      visitAll(f, (node) => {
        if (ts.isTemplateExpression(node)) out.push(at(f, node, "script-interpolation"));
        if (
          ts.isBinaryExpression(node) &&
          (node.operatorToken.kind === ts.SyntaxKind.PlusToken ||
            node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken)
        ) {
          out.push(at(f, node, "script-interpolation"));
        }
      });
      continue;
    }
    visitAll(f, (node) => {
      if (isStringPart(node) && SCRIPT_MARKER.test(node.text)) out.push(at(f, node, "script-builder"));
    });
  }
  return out;
}

/** The script constants allowed to hold `keystroke(` and `keyCode(` (R17.1, R32.9). */
export const KEYSTROKE_CONSTANTS: ReadonlySet<string> = new Set(["SEND_FIXED", "SEND_INTERRUPT"]);

/** 1-based line ranges of the top-level `const` declarations in `names`. */
function constantLines(f: SourceFile, names: ReadonlySet<string>): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const stmt of f.ast.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && names.has(decl.name.text)) {
        const start = f.ast.getLineAndCharacterOfPosition(decl.getStart(f.ast)).line + 1;
        const end = f.ast.getLineAndCharacterOfPosition(decl.getEnd()).line + 1;
        ranges.push([start, end]);
      }
    }
  }
  return ranges;
}

/**
 * R17.1, R32.9: `keystroke(` and `keyCode(` appear only inside the
 * `SEND_FIXED` and `SEND_INTERRUPT` constants of `mac/scripts.ts`. Any other place in `src`, including another
 * constant of that file, is a violation.
 */
export function scanKeystrokes(src: string): CliScanViolation[] {
  const re = /\bkeystroke\s*\(|\bkeyCode\s*\(/;
  const out: CliScanViolation[] = [];
  for (const f of load(src)) {
    const allowed = f.rel === SCRIPTS_MODULE ? constantLines(f, KEYSTROKE_CONSTANTS) : [];
    f.code.split("\n").forEach((code, i) => {
      const line = i + 1;
      if (!re.test(code)) return;
      if (allowed.some(([a, b]) => line >= a && line <= b)) return;
      out.push({ file: f.rel, line, rule: "keystroke", text: (f.lines[i] ?? "").trim() });
    });
  }
  return out;
}

/** Every scan of this module, for the real-tree check. */
export function scanCliDrawerSources(src: string): CliScanViolation[] {
  return [
    ...scanScriptText(src),
    ...scanKeystrokes(src),
    ...scanNetworkListeners(src),
    ...scanCliAcpServe(src),
    ...scanQuotingHelpers(src),
    ...scanStopHandlers(src),
    ...scanWorkDispatch(src),
    ...scanTmpAndLogFiles(src),
  ];
}
