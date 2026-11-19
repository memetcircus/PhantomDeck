import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";

export interface HygieneViolation {
  file: string;
  line: number;
  rule: "console" | "tmp-literal" | "exec-template";
  text: string;
}

const RULES: Array<{ rule: HygieneViolation["rule"]; re: RegExp }> = [
  { rule: "console", re: /\bconsole\s*\./ },
  { rule: "tmp-literal", re: /["'`]\/tmp\b/ },
  // exec / execSync called with a template literal as the first argument.
  { rule: "exec-template", re: /\bexec(?:Sync)?\s*\(\s*`/ },
];

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) yield* walk(full);
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(name)) yield full;
  }
}

/** Scan `<root>/packages/<pkg>/src` for forbidden patterns. */
export function scanSources(root: string): HygieneViolation[] {
  const out: HygieneViolation[] = [];
  const pkgsDir = join(root, "packages");
  let pkgs: string[] = [];
  try {
    pkgs = readdirSync(pkgsDir);
  } catch {
    return out;
  }
  for (const pkg of pkgs) {
    const src = join(pkgsDir, pkg, "src");
    try {
      if (!statSync(src).isDirectory()) continue;
    } catch {
      continue;
    }
    for (const file of walk(src)) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((text, i) => {
          for (const { rule, re } of RULES) {
            if (re.test(text)) out.push({ file, line: i + 1, rule, text: text.trim() });
          }
        });
    }
  }
  return out;
}

export interface FocusShortcutViolation {
  file: string;
  line: number;
  shortcut: "cmdL" | "cmdShiftL";
  text: string;
}

function sourceFiles(root: string): string[] {
  const files: string[] = [];
  const pkgsDir = join(root, "packages");
  let pkgs: string[];
  try {
    pkgs = readdirSync(pkgsDir);
  } catch {
    return files;
  }
  for (const pkg of pkgs) {
    const src = join(pkgsDir, pkg, "src");
    try {
      if (!statSync(src).isDirectory()) continue;
    } catch {
      continue;
    }
    files.push(...walk(src));
  }
  return files;
}

function propertyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return undefined;
}

function stringArrayContains(array: ts.Expression, value: string): boolean {
  return (
    ts.isArrayLiteralExpression(array) &&
    array.elements.some((element) => ts.isStringLiteral(element) && element.text === value)
  );
}

/**
 * Scan package source for focus shortcuts outside the ChatFocusStrategy module.
 *
 * This deliberately inspects object literals rather than matching `cmdL` names:
 * config values and references to the strategy are allowed, while constructing a
 * `{ key: "l", modifiers: ["cmd", ...] }` shortcut anywhere else is not.
 */
export function scanFocusShortcuts(root: string): FocusShortcutViolation[] {
  const violations: FocusShortcutViolation[] = [];
  const allowedModule = join(root, "packages", "core", "src", "automation", "chat-focus.ts");
  for (const file of sourceFiles(root)) {
    if (file === allowedModule) continue;

    const source = readFileSync(file, "utf8");
    const sourceFile = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );

    const visit = (node: ts.Node): void => {
      if (ts.isObjectLiteralExpression(node)) {
        const keyProperty = node.properties.find(
          (property): property is ts.PropertyAssignment =>
            ts.isPropertyAssignment(property) && propertyName(property.name) === "key",
        );
        const modifiersProperty = node.properties.find(
          (property): property is ts.PropertyAssignment =>
            ts.isPropertyAssignment(property) && propertyName(property.name) === "modifiers",
        );

        if (
          keyProperty &&
          modifiersProperty &&
          ts.isStringLiteral(keyProperty.initializer) &&
          keyProperty.initializer.text === "l" &&
          stringArrayContains(modifiersProperty.initializer, "cmd")
        ) {
          const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line;
          const shortcut = stringArrayContains(modifiersProperty.initializer, "shift")
            ? "cmdShiftL"
            : "cmdL";
          violations.push({
            file,
            line: line + 1,
            shortcut,
            text: source.split("\n")[line]?.trim() ?? "",
          });
        }
      }
      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
  }
  return violations;
}

export interface CliReferenceViolation {
  file: string;
  line: number;
  rule: "acp" | "kiro-cli" | "approval" | "acp-method" | "cli-process" | "crew";
  text: string;
}

const CLI_RULES: Array<{ rule: CliReferenceViolation["rule"]; re: RegExp }> = [
  // `acp`, `acpClient`, `AcpClient`, `ACP`, `kiroAcp`.
  { rule: "acp", re: /\bacp|Acp|ACP/ },
  // `kiro-cli`, `kiro_cli`, `kiroCli`, `KIRO_CLI`.
  { rule: "kiro-cli", re: /kiro[-_]?cli/i },
  // `approve`, `approval`, `approved`.
  { rule: "approval", re: /approv/i },
  // ACP method and permission names.
  { rule: "acp-method", re: /request_permission|session\/(?:cancel|prompt|new|load)|allow_once|reject_once/ },
  // Kiro Crew Gateway code belongs to the plugin, never to core: the
  // `kirocrew` binary, the Gateway port and its chat API (crew-sessions-drawer).
  { rule: "crew", re: /kirocrew|\b5476\b|\/api\/chat/i },
];

/**
 * String literals in core that may contain a CLI word (R27.3), per file
 * (relative to `packages/core/src`). Each one is matched by exact value in its
 * own file only, so a new mention anywhere else still fails.
 * - The drawer id, the opener and stub key ids, and the opener art name of the
 *   reserved key (design: "The `kiro-cli` stub page is the default").
 * - The Start Spec prompt text, which asks the IDE agent to wait for the user to
 *   approve a plan. It is user-facing prompt text, not approval logic.
 */
export const CLI_SCAN_ALLOWED_LITERALS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["layout/types.ts", new Set(["kiro-cli"])],
  ["layout/deck-layout.ts", new Set(["kiro-cli", "home.kiro-cli", "kiro-cli.stub", "kiro_cli"])],
  [
    "catalogue/prompts.ts",
    new Set([
      "Turn this into a structured spec. Create requirements first, then a technical design, then break it into tasks. Do not execute anything until I review and approve the plan.",
    ]),
  ],
]);

/** A process launch on a line that names the CLI, even through an allowed literal. */
const CLI_PROCESS_RE = /\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)\s*\([^\n]*kiro[-_]?cli/i;

/**
 * Scan `<root>/packages/core/src` for ACP code, a `kiro-cli` process or
 * approval logic (R27.3). Comments and identifiers are scanned too; only the
 * exact string literals in `CLI_SCAN_ALLOWED_LITERALS` are blanked first, and a
 * process launch that names the CLI is flagged even with an allowed literal.
 */
export function scanCliReferences(root: string): CliReferenceViolation[] {
  const out: CliReferenceViolation[] = [];
  const src = join(root, "packages", "core", "src");
  try {
    if (!statSync(src).isDirectory()) return out;
  } catch {
    return out;
  }
  for (const file of walk(src)) {
    const allowed = CLI_SCAN_ALLOWED_LITERALS.get(relative(src, file).split(sep).join("/")) ?? new Set<string>();
    const source = readFileSync(file, "utf8");
    const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const blanks: Array<[number, number]> = [];
    const visit = (node: ts.Node): void => {
      if (
        (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
        allowed.has(node.text)
      ) {
        blanks.push([node.getStart(sourceFile), node.getEnd()]);
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    let masked = source;
    for (const [start, end] of blanks) {
      // Keep the length and the line breaks so line numbers stay correct.
      masked = masked.slice(0, start) + masked.slice(start, end).replace(/[^\n]/g, " ") + masked.slice(end);
    }
    const original = source.split("\n");
    masked.split("\n").forEach((text, i) => {
      const line = original[i] ?? "";
      for (const { rule, re } of CLI_RULES) {
        if (re.test(text)) out.push({ file, line: i + 1, rule, text: line.trim() });
      }
      if (CLI_PROCESS_RE.test(line)) out.push({ file, line: i + 1, rule: "cli-process", text: line.trim() });
    });
  }
  return out;
}
