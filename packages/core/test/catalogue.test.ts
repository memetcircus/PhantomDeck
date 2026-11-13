import { describe, expect, it } from "vitest";
import { LAYOUT } from "../src/layout/deck-layout";
import { ACTION_IDS } from "../src/layout/types";
import { PROMPT_CATALOGUE, type PromptActionId } from "../src/catalogue/prompts";

const NEW_UNVERIFIED = [
  "git.review-changes",
  "git.pr-description",
  "git.resolve-conflicts",
  "specs.next-task",
  "specs.update",
  "specs.check-done",
  "specs.bugfix",
  "specs.generate",
] as const satisfies readonly PromptActionId[];

const promptActions = new Set<PromptActionId>([
  "go",
  "git.commit",
  "git.review-changes",
  "git.pr-description",
  "git.resolve-conflicts",
  "git.status",
  "git.diff",
  "git.log",
  "specs.start",
  "specs.understand-workspace",
  "specs.next-task",
  "specs.update",
  "specs.check-done",
  "specs.bugfix",
  "specs.generate",
  "snippet.be-honest",
  "snippet.dont-code-yet",
  "snippet.show-options",
  "snippet.explain-why",
  "snippet.keep-short",
  "snippet.no-tests",
  "ops.criticize",
  "ops.refactor",
  "ops.write-tests",
  "ops.explain",
  "ops.fix-bug",
  "ops.optimize",
  "ops.review",
  "ops.document",
  "ops.simplify",
]);

const layoutActionIds = () =>
  [
    ...LAYOUT.home,
    ...Object.values(LAYOUT.drawers).flat(),
  ]
    .flatMap((key) => (key.action === undefined ? [] : [key.action]))
    .filter((id): id is PromptActionId => promptActions.has(id as PromptActionId));

describe("prompt and snippet catalogue", () => {
  /** **Validates: Requirements 15.1** */
  it("has an entry for every prompt or snippet ActionId in the Layout", () => {
    for (const id of layoutActionIds()) expect(PROMPT_CATALOGUE[id]).toBeDefined();
    expect(layoutActionIds().sort()).toEqual(Object.keys(PROMPT_CATALOGUE).sort());
  });

  it("uses only ActionIds declared by the Layout type", () => {
    for (const id of Object.keys(PROMPT_CATALOGUE)) expect(ACTION_IDS).toContain(id);
  });

  /** **Validates: Requirements 15.3, 15.6** */
  it("marks exactly the nine Kiro Ops entries as file-context prompts", () => {
    const fileContext = Object.values(PROMPT_CATALOGUE)
      .filter((entry) => entry.fileContext)
      .map((entry) => entry.id)
      .sort();
    expect(fileContext).toEqual([
      "ops.criticize",
      "ops.document",
      "ops.explain",
      "ops.fix-bug",
      "ops.optimize",
      "ops.refactor",
      "ops.review",
      "ops.simplify",
      "ops.write-tests",
    ]);
    expect(Object.values(PROMPT_CATALOGUE).filter((entry) => entry.fileContext)).toHaveLength(9);
    expect(
      Object.values(PROMPT_CATALOGUE)
        .filter((entry) => entry.fileContext)
        .every((entry) => /\bfile\b/.test(entry.text)),
    ).toBe(true);
  });

  /** **Validates: Requirements 15.5** */
  it("marks each new prompt as unverified", () => {
    for (const id of NEW_UNVERIFIED) expect(PROMPT_CATALOGUE[id].verified).toBe(false);
    expect(Object.values(PROMPT_CATALOGUE).filter((entry) => !entry.verified).map((entry) => entry.id).sort()).toEqual(
      [...NEW_UNVERIFIED].sort(),
    );
  });

  it("keeps the verified reference texts and literal Go! command", () => {
    expect(PROMPT_CATALOGUE["ops.criticize"].text).toBe("criticize this file");
    expect(PROMPT_CATALOGUE["ops.refactor"].text).toBe("refactor this file");
    expect(PROMPT_CATALOGUE["ops.write-tests"].text).toBe("write tests for this file");
    expect(PROMPT_CATALOGUE["ops.explain"].text).toBe("explain this file");
    expect(PROMPT_CATALOGUE["ops.fix-bug"].text).toBe("find and fix the bug in this file");
    expect(PROMPT_CATALOGUE["ops.optimize"].text).toBe("optimize this file");
    expect(PROMPT_CATALOGUE["ops.review"].text).toBe("review this file");
    expect(PROMPT_CATALOGUE["ops.document"].text).toBe("document this file");
    expect(PROMPT_CATALOGUE["ops.simplify"].text).toBe("simplify this file");
    expect(PROMPT_CATALOGUE.go.text).toBe("Go!");
    expect(PROMPT_CATALOGUE["git.commit"].text).toBe(
      "Look at the current git changes, generate a clear commit message, and commit them.",
    );
    expect(PROMPT_CATALOGUE["specs.start"].text).toBe(
      "Turn this into a structured spec. Create requirements first, then a technical design, then break it into tasks. Do not execute anything until I review and approve the plan.",
    );
    expect(PROMPT_CATALOGUE["specs.understand-workspace"].text).toBe(
      "Analyze this workspace. Summarize what this project is, what the key folders and files are, and what context you need before helping me.",
    );
    expect(PROMPT_CATALOGUE["snippet.be-honest"].text).toBe(
      "Be honest and critical. Point out what is wrong, suggest better approaches.",
    );
  });
});
