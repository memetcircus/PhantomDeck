/**
 * Attribution check (Requirement 31.4).
 *
 * A source file under packages/ that adapts code or text from a reference project
 * names that project in its first lines:
 *   Attribution: adapted from <project> (...)
 *
 * Every project named in such a header needs a `Project: <project>` entry in NOTICE.
 * The entry runs until the next blank line and must contain a `Copyright <year> <holder>` line.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** A header must appear within this many lines from the top of the file. */
const HEADER_SCAN_LINES = 15;
const HEADER = /Attribution: adapted from ([A-Za-z0-9][A-Za-z0-9._-]*)/g;
const NOTICE_PROJECT = /^Project: ([A-Za-z0-9][A-Za-z0-9._-]*)\s*$/;
const COPYRIGHT = /^Copyright \d{4} \S/m;
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".mjs", ".cjs"];
const SKIPPED_DIRECTORIES = new Set(["node_modules", "dist", "bin", "imgs", "generated"]);

export interface AdaptedFile {
  /** Path relative to the repository root, with forward slashes. */
  file: string;
  projects: string[];
}

export interface AttributionViolation {
  file: string;
  project: string;
  rule: "missing-notice-entry" | "notice-entry-without-copyright";
  message: string;
}

/** Project names declared in the header of one source file. */
export function findAttributions(source: string): string[] {
  const head = source.split(/\r?\n/).slice(0, HEADER_SCAN_LINES).join("\n");
  const names = new Set<string>();
  for (const match of head.matchAll(HEADER)) names.add(match[1]);
  return [...names];
}

/** Maps each `Project:` name in NOTICE to its entry text. */
export function parseNotice(notice: string): Map<string, string> {
  const entries = new Map<string, string>();
  let current: string | null = null;
  for (const line of notice.split(/\r?\n/)) {
    const match = NOTICE_PROJECT.exec(line);
    if (match) {
      current = match[1];
      entries.set(current, "");
    } else if (line.trim() === "") {
      current = null;
    } else if (current !== null) {
      entries.set(current, `${entries.get(current)}\n${line}`);
    }
  }
  return entries;
}

function walk(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name) && !entry.name.endsWith(".sdPlugin")) walk(full, out);
    } else if (entry.isFile() && SOURCE_EXTENSIONS.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
}

/** Every source file under packages/ whose header names at least one reference project. */
export function listAdaptedFiles(root: string = repoRoot): AdaptedFile[] {
  const packagesDir = path.join(root, "packages");
  if (!existsSync(packagesDir)) return [];
  const files: string[] = [];
  walk(packagesDir, files);
  return files.sort().flatMap((abs) => {
    const projects = findAttributions(readFileSync(abs, "utf8"));
    if (projects.length === 0) return [];
    return [{ file: path.relative(root, abs).split(path.sep).join("/"), projects }];
  });
}

/** Returns one violation per adapted file and referenced project that NOTICE does not cover. */
export function checkAttribution(root: string = repoRoot): AttributionViolation[] {
  const noticePath = path.join(root, "NOTICE");
  const notice = existsSync(noticePath) ? readFileSync(noticePath, "utf8") : "";
  const entries = parseNotice(notice);
  const violations: AttributionViolation[] = [];
  for (const { file, projects } of listAdaptedFiles(root)) {
    for (const project of projects) {
      const entry = entries.get(project);
      if (entry === undefined) {
        violations.push({
          file,
          project,
          rule: "missing-notice-entry",
          message: `NOTICE has no "Project: ${project}" entry`,
        });
      } else if (!COPYRIGHT.test(entry)) {
        violations.push({
          file,
          project,
          rule: "notice-entry-without-copyright",
          message: `NOTICE entry "${project}" has no Copyright line`,
        });
      }
    }
  }
  return violations;
}
