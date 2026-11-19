import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LAYOUT } from "../src/layout/deck-layout";
import { ACTION_IDS, DRAWER_IDS } from "../src/layout/types";
import type { KeyDef, Page } from "../src/layout/types";
import { validateLayout } from "../src/layout/validate";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");

/** Label grid of a page; `.` is an empty slot. */
const grid = (page: Page): string[][] =>
  [0, 1, 2].map((r) => page.slice(r * 5, r * 5 + 5).map((k) => (k.kind === "empty" && k.label === "" ? "." : k.label)));

describe("LY-1: the real layout validates", () => {
  /** **Validates: Requirements 1.5, 1.6, 3.7** */
  it("has no problems against assets/icons and the closed action id set", () => {
    expect(validateLayout(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS })).toEqual([]);
  });

  it("declares all nine drawers and 15 keys per page", () => {
    expect(Object.keys(LAYOUT.drawers).sort()).toEqual([...DRAWER_IDS].sort());
    expect(LAYOUT.home).toHaveLength(15);
    for (const d of DRAWER_IDS) expect(LAYOUT.drawers[d]).toHaveLength(15);
  });
});

describe("positions match the requirement tables (R1.5)", () => {
  it("home page", () => {
    expect(grid(LAYOUT.home)).toEqual([
      ["Kiro CLI", "Voice", "Snippets", "Kiro Ops", "Sessions"],
      ["Term to Chat", "Git", "Specs", "Go!", "Ask Kiro"],
      ["Kiro Crew", "Stats", "Rec", "Screenshot", "Stop"],
    ]);
  });

  it("home openers open the drawer of the same name", () => {
    const openers = LAYOUT.home.filter((k) => k.kind === "opener").map((k) => [k.label, k.opens]);
    expect(openers).toEqual([
      ["Kiro CLI", "kiro-cli"],
      ["Snippets", "snippets"],
      ["Kiro Ops", "ops"],
      ["Sessions", "sessions"],
      ["Git", "git"],
      ["Specs", "specs"],
      ["Kiro Crew", "crew"],
      ["Stats", "stats"],
      ["Rec", "rec"],
    ]);
  });

  const B = "Back";
  const expected: Record<string, string[][]> = {
    snippets: [[B, "Be Honest", "Don't Code Yet", "Show Options", "Explain Why"], ["Keep Short", "No Tests", ".", ".", "."], [".", ".", ".", ".", "Struct"]],
    ops: [[B, "Criticize", "Refactor", "Write Tests", "Explain"], ["Fix Bug", "Optimize", "Review", "Document", "Simplify"], [".", ".", ".", ".", "."]],
    rec: [[B, "Screen Rec", "Phone Rec", ".", "."], [".", ".", ".", ".", "."], [".", ".", ".", ".", "."]],
    git: [[B, "Commit", "Review Changes", "PR Description", "Resolve Conflicts"], ["Git Status", "Git Diff", "Git Log", ".", "."], [".", ".", ".", ".", "."]],
    sessions: [[B, "New Session", "Previous Tab", "Next Tab", "Close Session"], ["Find in Chat", ".", ".", ".", "."], [".", ".", ".", ".", "."]],
    specs: [[B, "Start Spec", "Understand Workspace", "Next Task", "Update Spec"], ["Check Done", "Bugfix Spec", "Generate Spec", ".", "."], [".", ".", ".", ".", "."]],
    stats: [[B, "Context %", "Media count", "Credits this session", "Model"], [".", ".", ".", ".", "."], [".", ".", ".", ".", "."]],
    // The stub key carries a label but is not a plain empty tile.
    "kiro-cli": [[B, "Kiro CLI", ".", ".", "."], [".", ".", ".", ".", "."], [".", ".", ".", ".", "."]],
    crew: [[B, "Kiro Crew", ".", ".", "."], [".", ".", ".", ".", "."], [".", ".", ".", ".", "."]],
  };

  for (const [id, rows] of Object.entries(expected)) {
    it(`drawer ${id}`, () => {
      expect(grid(LAYOUT.drawers[id as keyof typeof LAYOUT.drawers])).toEqual(rows);
    });
  }

  it("marks exactly Sessions (0,4) and Stop (2,4) as excluded from animation (R1.6)", () => {
    const all: Array<[string, number, KeyDef]> = [
      ...LAYOUT.home.map((k, i): [string, number, KeyDef] => ["home", i, k]),
      ...DRAWER_IDS.flatMap((d) => LAYOUT.drawers[d].map((k, i): [string, number, KeyDef] => [d, i, k])),
    ];
    const excluded = all.filter(([, , k]) => k.excludeFromAnimation).map(([p, i, k]) => [p, i, k.label]);
    expect(excluded).toEqual([["home", 4, "Sessions"], ["home", 14, "Stop"]]);
  });

  it("uses availableFrom 2 for Sessions, Stats, Kiro CLI and Kiro Crew content, and 1 for the rest of Phase 1", () => {
    const phase2 = (page: Page) => page.filter((k) => k.availableFrom === 2).map((k) => k.label);
    expect(phase2(LAYOUT.home)).toEqual(["Kiro CLI", "Sessions", "Kiro Crew", "Stats"]);
    expect(phase2(LAYOUT.drawers.sessions)).toEqual(["New Session", "Previous Tab", "Next Tab", "Close Session", "Find in Chat"]);
    expect(phase2(LAYOUT.drawers.stats)).toHaveLength(4);
    expect(phase2(LAYOUT.drawers["kiro-cli"])).toEqual(["Kiro CLI"]);
    expect(phase2(LAYOUT.drawers.crew)).toEqual(["Kiro Crew"]);
    for (const d of ["snippets", "ops", "rec", "git", "specs"] as const) expect(phase2(LAYOUT.drawers[d])).toEqual([]);
  });
});

describe("art versus placeholders match R3 (R3.7)", () => {
  const pages: Array<[string, Page]> = [["home", LAYOUT.home], ...DRAWER_IDS.map((d): [string, Page] => [d, LAYOUT.drawers[d]])];
  const named = (pick: (k: KeyDef) => boolean) =>
    pages.flatMap(([p, page]) => page.filter(pick).map((k) => `${p}:${k.label}`));

  it("keys with art", () => {
    const withArt = pages.flatMap(([p, page]) => page.filter((k) => k.art !== undefined).map((k) => `${p}:${k.label}=${k.art}`));
    const backs = DRAWER_IDS.map((d) => `${d}:Back=back`);
    const rest = [
      "home:Screenshot=screenshot", "snippets:Struct=struct", "home:Kiro Crew=kiro_crew", "home:Go!=go", "home:Ask Kiro=ask_kiro", "home:Term to Chat=term_to_chat", "home:Stop=stop",
      "home:Voice=voice", "home:Snippets=snippets", "home:Kiro Ops=kiro_ops", "home:Sessions=sessions", "home:Git=git",
      "home:Specs=specs", "home:Stats=stats", "home:Rec=rec", "home:Kiro CLI=kiro_cli",
      "snippets:Be Honest=be_honest", "snippets:Don't Code Yet=dont_code_yet", "snippets:Show Options=show_options",
      "snippets:Explain Why=explain_why", "snippets:Keep Short=keep_short", "snippets:No Tests=no_tests",
      "ops:Criticize=criticize", "ops:Refactor=refactor", "ops:Write Tests=write_tests", "ops:Explain=explain", "ops:Fix Bug=fix_bug",
      "ops:Optimize=optimize", "ops:Review=review", "ops:Document=document", "ops:Simplify=simplify",
      "rec:Screen Rec=screen_rec", "rec:Phone Rec=phone_rec",
      "git:Commit=commit", "git:Review Changes=review_changes", "git:PR Description=pr_description", "git:Resolve Conflicts=resolve_conflicts",
      "git:Git Status=git_status", "git:Git Diff=git_diff", "git:Git Log=git_log",
      "specs:Start Spec=start_spec", "specs:Understand Workspace=understand", "specs:Next Task=next_task", "specs:Update Spec=update_spec",
      "specs:Check Done=check_done", "specs:Bugfix Spec=bugfix_spec", "specs:Generate Spec=generate_spec",
      "sessions:New Session=new_session", "sessions:Previous Tab=previous", "sessions:Next Tab=next_tab",
      "sessions:Close Session=close_session", "sessions:Find in Chat=Find_In",
    ];
    expect([...withArt].sort()).toEqual([...backs, ...rest].sort());
  });

  it("keys that need a generated placeholder (not empty, not stat)", () => {
    const placeholders = named((k) => k.art === undefined && k.kind !== "stat" && (k.kind !== "empty" || k.label !== ""));
    expect([...placeholders].sort()).toEqual(
      [
        "kiro-cli:Kiro CLI",
        "crew:Kiro Crew",
      ].sort(),
    );
  });

  it("display keys are stat keys without art", () => {
    const stats = LAYOUT.drawers.stats.filter((k) => k.kind === "stat");
    expect(stats.map((k) => k.label)).toEqual(["Context %", "Media count", "Credits this session", "Model"]);
    expect(stats.every((k) => k.art === undefined)).toBe(true);
  });
});
