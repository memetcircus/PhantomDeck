/**
 * Documentation checks for README.md and docs/ (Requirements 23.3, 24.2, 24.6, 31.1 to 31.3).
 *
 * - README.md must not claim Windows support. A sentence that mentions Windows
 *   passes only when it also contains a negation ("Windows is not supported").
 * - README.md must not describe Stop as cancelling IDE work. A sentence that
 *   mentions both Stop and cancel passes when it contains a negation, or when it
 *   is scoped to the CLI (`CLI` or `session/cancel`).
 * - Every relative link in README.md and docs/**\/*.md must resolve to an existing
 *   file or directory. Links inside fenced code blocks are ignored.
 * - README.md must have a "Kiro CLI drawer" section that states the facts of
 *   phantomdeck-cli Requirement 30 (`CLI_SECTION_FACTS`).
 * - README.md must not claim that the deck uses ACP or sends `session/cancel`.
 *   A sentence that mentions either passes only when it contains a negation.
 *
 * The claim checks are line and sentence heuristics. They catch the wording this
 * project uses, not every possible phrasing.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface DocsViolation {
  /** Path relative to the repository root, with forward slashes. */
  file: string;
  /** 1-based line number. */
  line: number;
  rule: "windows-claim" | "stop-cancels-ide" | "broken-link" | "cli-section" | "cli-acp-claim";
  message: string;
}

const NEGATION =
  /\b(not|no|never|none|nothing|neither|nor|cannot|can't|doesn't|does\s+not|don't|do\s+not|isn't|is\s+not|without|unsupported|out\s+of\s+scope)\b/i;
const WINDOWS = /\bwindows\b/i;
const STOP = /\bstop\b/i;
const CANCEL = /\bcancel(s|led|ling|ed)?\b/i;
const CLI_SCOPE = /\bCLI\b|session\/cancel/;
const LINK = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const ACP = /\bACP\b|session\/cancel/;
const CLI_HEADING = /^##\s+Kiro CLI drawer\s*$/;

/** Facts the README "Kiro CLI drawer" section must state (phantomdeck-cli Requirement 30). */
export const CLI_SECTION_FACTS: ReadonlyArray<{ fact: string; pattern: RegExp }> = [
  { fact: "Model A (30.1)", pattern: /\bModel A\b/ },
  { fact: "iTerm2 (30.1)", pattern: /\biTerm2\b/ },
  { fact: "Terminal.app (30.1)", pattern: /\bTerminal\.app\b/ },
  { fact: "approvals answered in the terminal (30.1)", pattern: /answer (approvals )?in (the|your own) terminal/i },
  { fact: "Fixed_Command /voice (30.2)", pattern: /`\/voice`/ },
  { fact: "Fixed_Command /model <id> (30.2)", pattern: /`\/model <id>`/ },
  { fact: "Fixed_Command /compact (30.2)", pattern: /`\/compact`/ },
  { fact: "Fixed_Command /tangent (30.2)", pattern: /`\/tangent`/ },
  { fact: "Enter (30.2)", pattern: /\bEnter\b/ },
  { fact: "Ctrl+C for hold to stop (30.2)", pattern: /Ctrl\+C for hold to stop/ },
  { fact: "never types free text (30.2)", pattern: /never types free text/i },
  { fact: "never sends a prompt (30.2)", pattern: /never sends a prompt/i },
  { fact: "no CLI cancel key (30.3)", pattern: /no CLI cancel key/i },
  { fact: "no approve or deny key (30.3)", pattern: /no approve or deny key/i },
  { fact: "hold for about 1 second sends one Ctrl+C (30.3)", pattern: /about 1 second[^.]*\.[^.]*one Ctrl\+C/i },
  { fact: "no second Ctrl+C within 3 seconds (30.3)", pattern: /never sends a second Ctrl\+C[^.]*within 3 seconds/i },
  { fact: "a second Ctrl+C exits kiro-cli (30.3)", pattern: /second one exits `kiro-cli`/i },
  { fact: "Accessibility permission (30.4)", pattern: /\*\*Accessibility\*\*/ },
  { fact: "Automation permission (30.4)", pattern: /\*\*Automation\*\*/ },
  { fact: "alert needs an approval record (30.5)", pattern: /alert needs the approval record/i },
  { fact: "no alert in approve for me mode (30.5)", pattern: /"approve for me" mode[^.]*no alert fires/i },
  { fact: "Tangent state can be wrong after a hand-typed /tangent (22.6)", pattern: /`\/tangent` by hand/ },
];

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

interface TextLine {
  line: number;
  text: string;
}

/** Returns the lines outside fenced code blocks, keeping their 1-based numbers. */
function proseLines(markdown: string): TextLine[] {
  const out: TextLine[] = [];
  let inFence = false;
  markdown.split(/\r?\n/).forEach((text, index) => {
    if (/^\s*```/.test(text)) {
      inFence = !inFence;
      return;
    }
    if (!inFence) out.push({ line: index + 1, text });
  });
  return out;
}

/** Splits a prose line into sentences. Table rows and list items are single sentences. */
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Sentences that claim Windows support. */
export function findWindowsClaims(markdown: string): Array<{ line: number; sentence: string }> {
  const hits: Array<{ line: number; sentence: string }> = [];
  for (const { line, text } of proseLines(markdown)) {
    for (const sentence of sentences(text)) {
      if (WINDOWS.test(sentence) && !NEGATION.test(sentence)) hits.push({ line, sentence });
    }
  }
  return hits;
}

/** Sentences that describe Stop as cancelling IDE work. */
export function findStopCancelClaims(markdown: string): Array<{ line: number; sentence: string }> {
  const hits: Array<{ line: number; sentence: string }> = [];
  for (const { line, text } of proseLines(markdown)) {
    for (const sentence of sentences(text)) {
      const mentionsBoth = STOP.test(sentence) && CANCEL.test(sentence);
      if (mentionsBoth && !NEGATION.test(sentence) && !CLI_SCOPE.test(sentence)) {
        hits.push({ line, sentence });
      }
    }
  }
  return hits;
}

/**
 * Facts missing from the "Kiro CLI drawer" section. The section runs from its
 * `##` heading to the next `##` heading. With no such heading every fact is missing.
 */
export function findCliSectionGaps(markdown: string): string[] {
  const lines = proseLines(markdown);
  const start = lines.findIndex(({ text }) => CLI_HEADING.test(text));
  if (start < 0) return CLI_SECTION_FACTS.map(({ fact }) => fact);
  const body: string[] = [];
  for (const { text } of lines.slice(start + 1)) {
    if (/^##\s/.test(text)) break;
    body.push(text);
  }
  const section = body.join("\n");
  return CLI_SECTION_FACTS.filter(({ pattern }) => !pattern.test(section)).map(({ fact }) => fact);
}

/** Sentences that claim the deck uses ACP or sends `session/cancel`. */
export function findAcpClaims(markdown: string): Array<{ line: number; sentence: string }> {
  const hits: Array<{ line: number; sentence: string }> = [];
  for (const { line, text } of proseLines(markdown)) {
    for (const sentence of sentences(text)) {
      if (ACP.test(sentence) && !NEGATION.test(sentence)) hits.push({ line, sentence });
    }
  }
  return hits;
}

/** Relative link targets that do not exist. `filePath` is the absolute path of the Markdown file. */
export function findBrokenLinks(
  filePath: string,
  markdown: string,
): Array<{ line: number; target: string }> {
  const broken: Array<{ line: number; target: string }> = [];
  for (const { line, text } of proseLines(markdown)) {
    for (const match of text.matchAll(LINK)) {
      const raw = match[1]!;
      if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//") || raw.startsWith("#")) continue;
      const withoutFragment = raw.split("#")[0]!.split("?")[0]!;
      if (withoutFragment === "") continue;
      let target: string;
      try {
        target = decodeURI(withoutFragment);
      } catch {
        broken.push({ line, target: raw });
        continue;
      }
      if (!existsSync(path.resolve(path.dirname(filePath), target))) {
        broken.push({ line, target: raw });
      }
    }
  }
  return broken;
}

function markdownUnder(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) files.push(...markdownUnder(full));
    else if (name.endsWith(".md")) files.push(full);
  }
  return files.sort();
}

/** Runs every documentation check under `root` and returns the violations. */
export function checkDocs(root: string = repoRoot): DocsViolation[] {
  const violations: DocsViolation[] = [];
  const rel = (file: string) => path.relative(root, file).split(path.sep).join("/");

  const readme = path.join(root, "README.md");
  if (!existsSync(readme)) {
    return [{ file: "README.md", line: 1, rule: "broken-link", message: "README.md is missing" }];
  }
  const readmeText = readFileSync(readme, "utf8");
  for (const hit of findWindowsClaims(readmeText)) {
    violations.push({
      file: "README.md",
      line: hit.line,
      rule: "windows-claim",
      message: `claims Windows support: "${hit.sentence}"`,
    });
  }
  for (const hit of findStopCancelClaims(readmeText)) {
    violations.push({
      file: "README.md",
      line: hit.line,
      rule: "stop-cancels-ide",
      message: `describes Stop as cancelling IDE work: "${hit.sentence}"`,
    });
  }

  for (const hit of findAcpClaims(readmeText)) {
    violations.push({
      file: "README.md",
      line: hit.line,
      rule: "cli-acp-claim",
      message: `claims ACP or session/cancel use: "${hit.sentence}"`,
    });
  }
  const gaps = findCliSectionGaps(readmeText);
  if (gaps.length > 0) {
    violations.push({
      file: "README.md",
      line: 1,
      rule: "cli-section",
      message: `"Kiro CLI drawer" section is missing: ${gaps.join("; ")}`,
    });
  }

  const markdownFiles = [readme];
  const docsDir = path.join(root, "docs");
  if (existsSync(docsDir)) markdownFiles.push(...markdownUnder(docsDir));
  for (const file of markdownFiles) {
    const text = file === readme ? readmeText : readFileSync(file, "utf8");
    for (const broken of findBrokenLinks(file, text)) {
      violations.push({
        file: rel(file),
        line: broken.line,
        rule: "broken-link",
        message: `relative link does not resolve: ${broken.target}`,
      });
    }
  }
  return violations;
}
