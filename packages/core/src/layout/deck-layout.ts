import { action, back, empty, opener, stat } from "./types";
import type { DrawerId, KeyDef, Layout, Page } from "./types";
import { SESSIONS_SHORTCUTS } from "../catalogue/shortcuts";
import type { SessionsActionId, ShortcutDef } from "../catalogue/shortcuts";

/**
 * The single declaration of every page and key (R1). Reads like the tables in
 * requirements.md: home is three rows of five, a drawer is BACK at index 0
 * followed by its keys, and every unused slot is an explicit `empty` key.
 */

/**
 * Fill a drawer: BACK at index 0, the given keys from index 1, empties for the
 * rest. `pinned` places a key at a fixed index apart from the others; it must
 * not collide with BACK or a listed key.
 */
function drawer(id: DrawerId, keys: readonly KeyDef[], pinned: Readonly<Record<number, KeyDef>> = {}): Page {
  const page: KeyDef[] = [back(id), ...keys];
  while (page.length < 15) page.push(empty(`${id}.empty-${page.length}`));
  for (const [at, key] of Object.entries(pinned)) {
    const index = Number(at);
    if (!Number.isInteger(index) || index <= keys.length || index >= 15) {
      throw new Error(`pinned key ${key.id} at ${at} collides or is out of range in drawer ${id}`);
    }
    page[index] = key;
  }
  return page;
}

const PHASE_2 = { phase: 2 } as const;
/**
 * Phase 2 key whose feature is not verified (Sessions shortcuts, R25.2 to R25.4).
 * It stays a placeholder and ignores presses.
 */
const PHASE_2_INERT = { phase: 2, inert: true } as const;
/**
 * Sessions shortcut key. It is inert until its catalogue entry is verified
 * (R25.2, R25.4), so a verification task flips one flag in the catalogue only.
 */
export function sessionsKey(
  id: SessionsActionId,
  opts: { art?: string } = {},
  catalogue: Readonly<Record<SessionsActionId, ShortcutDef>> = SESSIONS_SHORTCUTS,
): KeyDef {
  const def = catalogue[id];
  return action(id, def.label, id, def.verified ? { ...opts, ...PHASE_2 } : { ...opts, ...PHASE_2_INERT });
}

export const LAYOUT: Layout = {
  home: [
    // Row 0
    opener("home.kiro-cli", "Kiro CLI", "kiro-cli", { art: "kiro_cli", ...PHASE_2 }),
    action("home.voice", "Voice", "voice", { art: "voice" }),
    opener("home.snippets", "Snippets", "snippets", { art: "snippets" }),
    opener("home.ops", "Kiro Ops", "ops", { art: "kiro_ops" }),
    opener("home.sessions", "Sessions", "sessions", { art: "sessions", phase: 2, excludeFromAnimation: true }),
    // Row 1
    action("home.term-to-chat", "Term to Chat", "term-to-chat", { art: "term_to_chat" }),
    opener("home.git", "Git", "git", { art: "git" }),
    opener("home.specs", "Specs", "specs", { art: "specs" }),
    action("home.go", "Go!", "go", { art: "go" }),
    action("home.ask-kiro", "Ask Kiro", "ask-kiro", { art: "ask_kiro" }),
    // Row 2
    opener("home.crew", "Kiro Crew", "crew", { art: "kiro_crew", ...PHASE_2 }),
    opener("home.stats", "Stats", "stats", { art: "stats", ...PHASE_2 }),
    opener("home.rec", "Rec", "rec", { art: "rec" }),
    action("home.screenshot", "Screenshot", "screenshot", { art: "screenshot" }),
    action("home.stop", "Stop", "stop", { art: "stop", excludeFromAnimation: true }),
  ],
  drawers: {
    snippets: drawer("snippets", [
      action("snippets.be-honest", "Be Honest", "snippet.be-honest", { art: "be_honest" }),
      action("snippets.dont-code-yet", "Don't Code Yet", "snippet.dont-code-yet", { art: "dont_code_yet" }),
      action("snippets.show-options", "Show Options", "snippet.show-options", { art: "show_options" }),
      action("snippets.explain-why", "Explain Why", "snippet.explain-why", { art: "explain_why" }),
      action("snippets.keep-short", "Keep Short", "snippet.keep-short", { art: "keep_short" }),
      action("snippets.no-tests", "No Tests", "snippet.no-tests", { art: "no_tests" }),
    ], {
      // Row 2, col 4: Struct sits apart from the snippet keys.
      14: action("snippets.struct", "Struct", "struct", { art: "struct" }),
    }),
    ops: drawer("ops", [
      action("ops.criticize", "Criticize", "ops.criticize", { art: "criticize" }),
      action("ops.refactor", "Refactor", "ops.refactor", { art: "refactor" }),
      action("ops.write-tests", "Write Tests", "ops.write-tests", { art: "write_tests" }),
      action("ops.explain", "Explain", "ops.explain", { art: "explain" }),
      action("ops.fix-bug", "Fix Bug", "ops.fix-bug", { art: "fix_bug" }),
      action("ops.optimize", "Optimize", "ops.optimize", { art: "optimize" }),
      action("ops.review", "Review", "ops.review", { art: "review" }),
      action("ops.document", "Document", "ops.document", { art: "document" }),
      action("ops.simplify", "Simplify", "ops.simplify", { art: "simplify" }),
    ]),
    rec: drawer("rec", [
      action("rec.screen", "Screen Rec", "rec.screen", { art: "screen_rec" }),
      action("rec.phone", "Phone Rec", "rec.phone", { art: "phone_rec" }),
    ]),
    git: drawer("git", [
      action("git.commit", "Commit", "git.commit", { art: "commit" }),
      action("git.review-changes", "Review Changes", "git.review-changes", { art: "review_changes" }),
      action("git.pr-description", "PR Description", "git.pr-description", { art: "pr_description" }),
      action("git.resolve-conflicts", "Resolve Conflicts", "git.resolve-conflicts", { art: "resolve_conflicts" }),
      action("git.status", "Git Status", "git.status", { art: "git_status" }),
      action("git.diff", "Git Diff", "git.diff", { art: "git_diff" }),
      action("git.log", "Git Log", "git.log", { art: "git_log" }),
    ]),
    sessions: drawer("sessions", [
      sessionsKey("sessions.new", { art: "new_session" }),
      sessionsKey("sessions.previous-tab", { art: "previous" }),
      sessionsKey("sessions.next-tab", { art: "next_tab" }),
      sessionsKey("sessions.close", { art: "close_session" }),
      sessionsKey("sessions.find-in-chat", { art: "Find_In" }),
    ]),
    specs: drawer("specs", [
      action("specs.start", "Start Spec", "specs.start", { art: "start_spec" }),
      action("specs.understand-workspace", "Understand Workspace", "specs.understand-workspace", { art: "understand" }),
      action("specs.next-task", "Next Task", "specs.next-task", { art: "next_task" }),
      action("specs.update", "Update Spec", "specs.update", { art: "update_spec" }),
      // Row 1
      action("specs.check-done", "Check Done", "specs.check-done", { art: "check_done" }),
      action("specs.bugfix", "Bugfix Spec", "specs.bugfix", { art: "bugfix_spec" }),
      action("specs.generate", "Generate Spec", "specs.generate", { art: "generate_spec" }),
    ]),
    // No remaining-credits key: no balance source exists (R26.7).
    stats: drawer("stats", [
      stat("stats.context", "Context %", "stats.context", PHASE_2),
      stat("stats.media", "Media count", "stats.media", PHASE_2),
      stat("stats.credits", "Credits this session", "stats.credits", PHASE_2),
      stat("stats.model", "Model", "stats.model", PHASE_2),
    ]),
    // Stub for phantomdeck-cli, replaced through DrawerRegistry.contribute (R27).
    // It has no action id, so it is an `empty` key that carries a label.
    "kiro-cli": drawer("kiro-cli", [{ ...empty("kiro-cli.stub"), label: "Kiro CLI", availableFrom: 2 }]),
    // Stub for the Crew sessions drawer, replaced by the plugin's contribution.
    crew: drawer("crew", [{ ...empty("crew.stub"), label: "Kiro Crew", availableFrom: 2 }]),
  },
  // Sub-pages exist only inside contributed drawers (phantomdeck-cli X6).
  subPages: {},
};
