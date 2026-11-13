/*
 * Attribution: adapted from kirocan-streamdeck (Apache-2.0, Copyright 2026 Mehmet Akif Acar).
 * Source: packages/core/src/prompts.ts. Prompt and snippet texts are reused. Modified for PhantomDeck. See NOTICE.
 * Attribution: adapted from musedeck (Apache-2.0, Copyright 2026 MuseDeck Contributors).
 * Source: src/plugin/src/ui/snippets-submenu.ts. Snippet texts are reused. Modified for PhantomDeck. See NOTICE.
 */
/**
 * Prompt and snippet text used by the IDE actions.
 *
 * The catalogue is keyed by the Layout action id so flows do not carry their
 * own copies of user-facing text. `fileContext` describes the wording only;
 * it does not request an attachment or add a keyboard shortcut.
 */
import type { ActionId } from "../layout/types";

export type CatalogueEntryKind = "prompt" | "snippet";

export interface PromptDef {
  readonly id: ActionId;
  readonly label: string;
  readonly text: string;
  readonly kind: CatalogueEntryKind;
  readonly verified: boolean;
  /** True only when the prompt explicitly refers to the open file. */
  readonly fileContext: boolean;
}

export type PromptActionId =
  | "go"
  | "snippet.be-honest"
  | "snippet.dont-code-yet"
  | "snippet.show-options"
  | "snippet.explain-why"
  | "snippet.keep-short"
  | "snippet.no-tests"
  | "ops.criticize"
  | "ops.refactor"
  | "ops.write-tests"
  | "ops.explain"
  | "ops.fix-bug"
  | "ops.optimize"
  | "ops.review"
  | "ops.document"
  | "ops.simplify"
  | "git.commit"
  | "git.review-changes"
  | "git.pr-description"
  | "git.resolve-conflicts"
  | "git.status"
  | "git.diff"
  | "git.log"
  | "specs.start"
  | "specs.understand-workspace"
  | "specs.next-task"
  | "specs.update"
  | "specs.check-done"
  | "specs.bugfix"
  | "specs.generate";

const snippet = (id: Exclude<PromptActionId, "go">, label: string, text: string): PromptDef => ({
  id,
  label,
  text,
  kind: "snippet",
  verified: true,
  fileContext: false,
});

const prompt = (
  id: Exclude<PromptActionId, `snippet.${string}`>,
  label: string,
  text: string,
  options: Partial<Pick<PromptDef, "verified" | "fileContext" | "kind">> = {},
): PromptDef => ({
  id,
  label,
  text,
  kind: options.kind ?? "prompt",
  verified: options.verified ?? true,
  fileContext: options.fileContext ?? false,
});

/** All prompt and snippet entries used by the current Layout. */
export const PROMPT_CATALOGUE: Readonly<Record<PromptActionId, PromptDef>> = {
  // Snippets. These are pasted without submitting the chat input.
  "snippet.be-honest": snippet(
    "snippet.be-honest",
    "Be Honest",
    "Be honest and critical. Point out what is wrong, suggest better approaches.",
  ),
  "snippet.dont-code-yet": snippet(
    "snippet.dont-code-yet",
    "Don't Code Yet",
    "Do not execute yet. Outline the approach first, I will review before any implementation.",
  ),
  "snippet.show-options": snippet(
    "snippet.show-options",
    "Show Options",
    "Show me 2-3 alternatives with tradeoffs for each.",
  ),
  "snippet.explain-why": snippet(
    "snippet.explain-why",
    "Explain Why",
    "Explain your reasoning and tradeoffs before acting.",
  ),
  "snippet.keep-short": snippet(
    "snippet.keep-short",
    "Keep Short",
    "Keep it focused. Only what is needed, nothing extra.",
  ),
  "snippet.no-tests": snippet(
    "snippet.no-tests",
    "No Tests",
    "Skip tests for now. Focus on implementation only.",
  ),

  // Kiro Ops. The file wording is intentional; it does not change focus or
  // attach the active editor file.
  "ops.criticize": prompt("ops.criticize", "Criticize", "criticize this file", { fileContext: true }),
  "ops.refactor": prompt("ops.refactor", "Refactor", "refactor this file", { fileContext: true }),
  "ops.write-tests": prompt("ops.write-tests", "Write Tests", "write tests for this file", { fileContext: true }),
  "ops.explain": prompt("ops.explain", "Explain", "explain this file", { fileContext: true }),
  "ops.fix-bug": prompt("ops.fix-bug", "Fix Bug", "find and fix the bug in this file", { fileContext: true }),
  "ops.optimize": prompt("ops.optimize", "Optimize", "optimize this file", { fileContext: true }),
  "ops.review": prompt("ops.review", "Review", "review this file", { fileContext: true }),
  "ops.document": prompt("ops.document", "Document", "document this file", { fileContext: true }),
  "ops.simplify": prompt("ops.simplify", "Simplify", "simplify this file", { fileContext: true }),

  // Commands that submit a complete prompt.
  go: prompt("go", "Go!", "Go!"),
  "git.commit": prompt(
    "git.commit",
    "Commit",
    "Look at the current git changes, generate a clear commit message, and commit them.",
  ),
  "git.review-changes": prompt(
    "git.review-changes",
    "Review Changes",
    "Review the current git changes and summarize what changed, why, and any issues you find.",
    { verified: false },
  ),
  "git.pr-description": prompt(
    "git.pr-description",
    "PR Description",
    "Review the current git changes and write a clear pull request description.",
    { verified: false },
  ),
  "git.resolve-conflicts": prompt(
    "git.resolve-conflicts",
    "Resolve Conflicts",
    "Resolve the current merge conflicts, then explain what you changed.",
    { verified: false },
  ),
  // Read-only Git prompts. None asks Kiro to attach or inspect the active editor file.
  "git.status": prompt(
    "git.status",
    "Git Status",
    "Show the working-tree status of this repository: which files are staged, modified or untracked. Do not change anything.",
  ),
  "git.diff": prompt(
    "git.diff",
    "Git Diff",
    "Show the raw diff of the current uncommitted changes in this repository. Do not change anything.",
  ),
  "git.log": prompt(
    "git.log",
    "Git Log",
    "Show the recent commit history of this repository, newest first. Do not change anything.",
  ),
  "specs.start": prompt(
    "specs.start",
    "Start Spec",
    "Turn this into a structured spec. Create requirements first, then a technical design, then break it into tasks. Do not execute anything until I review and approve the plan.",
  ),
  "specs.understand-workspace": prompt(
    "specs.understand-workspace",
    "Understand Workspace",
    "Analyze this workspace. Summarize what this project is, what the key folders and files are, and what context you need before helping me.",
  ),
  "specs.next-task": prompt(
    "specs.next-task",
    "Next Task",
    "Review the current spec and identify the next task to implement.",
    { verified: false },
  ),
  "specs.update": prompt(
    "specs.update",
    "Update Spec",
    "Review the current implementation and update the spec to match what was built.",
    { verified: false },
  ),
  // Activation-only Specs keys (R15.15-R15.21). None attaches the active editor file.
  "specs.check-done": prompt(
    "specs.check-done",
    "Check Done",
    "Check which tasks are already complete in the current spec, and mark the completed ones in tasks.md.",
    { verified: false },
  ),
  // A template the user fills in: pasted without a leading space and without Enter.
  "specs.bugfix": prompt(
    "specs.bugfix",
    "Bugfix Spec",
    [
      "Start a bugfix spec for this bug.",
      "Reproduction steps:",
      "Current behavior:",
      "Expected behavior:",
      "Must not change:",
      "Error or logs (optional):",
    ].join("\n"),
    { verified: false, kind: "snippet" },
  ),
  "specs.generate": prompt("specs.generate", "Generate Spec", "Generate spec", { verified: false }),
};

/** Alias used by flows that treat prompts and snippets as one catalogue. */
export const CATALOGUE = PROMPT_CATALOGUE;

/** Compatibility views matching the reference project's catalogue terminology. */
type PromptOnlyActionId = Exclude<PromptActionId, `snippet.${string}`>;
type SnippetActionId = Extract<PromptActionId, `snippet.${string}`>;

export const PROMPTS = Object.fromEntries(
  Object.entries(PROMPT_CATALOGUE).filter(([id]) => !id.startsWith("snippet.")),
) as Readonly<Record<PromptOnlyActionId, PromptDef>>;

export const SNIPPETS = Object.fromEntries(
  Object.entries(PROMPT_CATALOGUE).filter(([id]) => id.startsWith("snippet.")),
) as Readonly<Record<SnippetActionId, PromptDef>>;
