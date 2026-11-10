import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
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
