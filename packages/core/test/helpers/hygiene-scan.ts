import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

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
