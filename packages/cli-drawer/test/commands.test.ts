import { describe, expect, it } from "vitest";
import { MAX_FOLDER_LENGTH, buildNewSessionCommand, isAcceptableFolder } from "../src/model/commands";
import { splitPosixWords } from "./helpers/posix-splitter";

const CLI = "/Users/me/.local/bin/kiro-cli";

describe("buildNewSessionCommand (R15.2, R15.4, R27.5)", () => {
  it("builds the command for a plain folder", () => {
    expect(buildNewSessionCommand("/Users/me/Projects/app", CLI)).toBe(
      "cd -- '/Users/me/Projects/app' && '/Users/me/.local/bin/kiro-cli'",
    );
  });

  it("quotes folders with spaces and quotes as one word", () => {
    const folder = "/Users/me/My Projects/ghost's \"lair\"";
    const command = buildNewSessionCommand(folder, CLI);
    expect(command).toBe("cd -- '/Users/me/My Projects/ghost'\\''s \"lair\"' && '/Users/me/.local/bin/kiro-cli'");
    expect(splitPosixWords(command!)).toEqual(["cd", "--", folder, "&&", CLI]);
  });

  it("keeps shell syntax in a folder inert", () => {
    const folder = "/tmp/$(id); rm -rf ~ #`x`";
    expect(splitPosixWords(buildNewSessionCommand(folder, CLI)!)).toEqual(["cd", "--", folder, "&&", CLI]);
  });

  it("refuses relative, empty and too long folders", () => {
    expect(buildNewSessionCommand("Projects/app", CLI)).toBeNull();
    expect(buildNewSessionCommand("~/Projects", CLI)).toBeNull();
    expect(buildNewSessionCommand("", CLI)).toBeNull();
    expect(buildNewSessionCommand("/" + "a".repeat(MAX_FOLDER_LENGTH), CLI)).toBeNull();
    expect(buildNewSessionCommand("/" + "a".repeat(MAX_FOLDER_LENGTH - 1), CLI)).not.toBeNull();
  });

  it("refuses folders with control characters", () => {
    for (const ch of ["\n", "\r", "\t", "\u0000", "\u001b", "\u007f", "\u0085"]) {
      expect(buildNewSessionCommand(`/Users/me/a${ch}b`, CLI)).toBeNull();
    }
  });

  it("refuses an executable path that is not absolute or holds a control character", () => {
    expect(buildNewSessionCommand("/Users/me", "kiro-cli")).toBeNull();
    expect(buildNewSessionCommand("/Users/me", "/bin/kiro-cli\n")).toBeNull();
  });

  it("isAcceptableFolder refuses non-strings", () => {
    expect(isAcceptableFolder(undefined)).toBe(false);
    expect(isAcceptableFolder(42)).toBe(false);
    expect(isAcceptableFolder("/ok")).toBe(true);
  });
});
