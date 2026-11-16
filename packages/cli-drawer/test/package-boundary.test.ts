import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { scanSources } from "../../core/test/helpers/hygiene-scan";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const pkgSrc = join(repoRoot, "packages", "cli-drawer", "src");

interface ImportViolation {
  file: string;
  specifier: string;
}

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(name)) yield full;
  }
}

function specifiers(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      out.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require")) &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      out.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

const BUILTINS = new Set(builtinModules);

/**
 * Allowed: `@phantomdeck/core` (public entry only), Node built-ins, and
 * relative imports that stay inside `src` (R1.2).
 */
function scanImports(src: string): ImportViolation[] {
  const out: ImportViolation[] = [];
  for (const file of walk(src)) {
    for (const spec of specifiers(file)) {
      if (spec === "@phantomdeck/core") continue;
      if (spec.startsWith("node:") || BUILTINS.has(spec)) continue;
      if (spec.startsWith(".")) {
        const target = resolve(dirname(file), spec);
        if (target === src || target.startsWith(src + "/")) continue;
      }
      out.push({ file, specifier: spec });
    }
  }
  return out;
}

let fixture: string | undefined;
afterEach(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true });
  fixture = undefined;
});

function plantSrc(files: Record<string, string>): string {
  fixture = mkdtempSync(join(tmpdir(), "pd-cli-boundary-"));
  const src = join(fixture, "packages", "cli-drawer", "src");
  for (const [name, content] of Object.entries(files)) {
    const full = join(src, name);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return fixture;
}

describe("cli-drawer import boundary (R1.2)", () => {
  it("src imports only @phantomdeck/core and Node built-ins", () => {
    expect(scanImports(pkgSrc)).toEqual([]);
  });

  it("flags the Stream Deck SDK, core internals and paths out of src", () => {
    const root = plantSrc({
      "a.ts": [
        'import streamDeck from "@elgato/streamdeck";',
        'import { LAYOUT } from "@phantomdeck/core/src/layout/deck-layout";',
        'import { x } from "../../core/src/index";',
        'export { y } from "@phantomdeck/core/src/router/router";',
        'const z = await import("@elgato/streamdeck");',
      ].join("\n"),
      "b/ok.ts": 'import { readFile } from "node:fs/promises";\nimport os from "os";\nimport { DrawerRegistry } from "@phantomdeck/core";\nimport { q } from "../a";\n',
    });
    const v = scanImports(join(root, "packages", "cli-drawer", "src"));
    expect(v.map((x) => x.specifier)).toEqual([
      "@elgato/streamdeck",
      "@phantomdeck/core/src/layout/deck-layout",
      "../../core/src/index",
      "@phantomdeck/core/src/router/router",
      "@elgato/streamdeck",
    ]);
  });
});

describe("source hygiene covers cli-drawer", () => {
  it("the real tree has no hygiene violation in cli-drawer", () => {
    expect(scanSources(repoRoot).filter((v) => v.file.startsWith(pkgSrc))).toEqual([]);
  });

  it("scanSources walks packages/cli-drawer/src", () => {
    const root = plantSrc({ "bad.ts": "console.log('x');\n" });
    const v = scanSources(root);
    expect(v.map((x) => [x.rule, x.file.endsWith(join("cli-drawer", "src", "bad.ts"))])).toEqual([["console", true]]);
  });
});
