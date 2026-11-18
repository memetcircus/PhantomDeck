import { describe, expect, it } from "vitest";
import {
  type FixedCommand,
  MAX_FOLDER_LENGTH,
  type ModelId,
  buildKeystrokes,
  buildNewSessionCommand,
  buildResumeCommand,
  isAcceptableFolder,
  toResumeId,
  isFixedCommand,
} from "../src/model/commands";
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

describe("buildKeystrokes (R17.1 to R17.3)", () => {
  const id = (s: string) => s as ModelId;

  it("maps each Fixed_Command to its text and exactly one Enter", () => {
    expect(buildKeystrokes({ name: "voice" })).toEqual({ text: "/voice", enter: true });
    expect(buildKeystrokes({ name: "compact" })).toEqual({ text: "/compact", enter: true });
    expect(buildKeystrokes({ name: "tangent" })).toEqual({ text: "/tangent", enter: true });
    expect(buildKeystrokes({ name: "model", id: id("claude-sonnet-5.5") })).toEqual({
      text: "/model claude-sonnet-5.5",
      enter: true,
    });
    expect(buildKeystrokes({ name: "enter" })).toEqual({ text: "", enter: true });
  });

  it("refuses anything that is not a Fixed_Command", () => {
    const bad: unknown[] = [
      null,
      "/voice",
      { name: "prompt" },
      { name: "voice", text: "hi" },
      { name: "model" },
      { name: "model", id: "a b" },
      { name: "model", id: "x'; rm" },
      { name: "model", id: "a".repeat(65) },
      { name: "model", id: "ok", extra: 1 },
    ];
    for (const value of bad) {
      expect(isFixedCommand(value), JSON.stringify(value)).toBe(false);
      expect(() => buildKeystrokes(value as FixedCommand)).toThrow(TypeError);
    }
    expect(isFixedCommand({ name: "model", id: "auto" })).toBe(true);
  });
});

describe("toResumeId and buildResumeCommand (R13.1, R13.2, design decision 7)", () => {
  const SID = "sess_0a1b2c3d-1111-4222-8333-444455556666";
  it("session-id sends the directory name, uuid sends the bare uuid", () => {
    expect(toResumeId(SID, "session-id")).toBe(SID);
    expect(toResumeId(SID, "uuid")).toBe("0a1b2c3d-1111-4222-8333-444455556666");
  });
  it("refuses ids that fail the pattern, and uuid form ids that are not a uuid", () => {
    expect(toResumeId("sess_a b", "session-id")).toBeNull();
    expect(toResumeId("../x", "session-id")).toBeNull();
    expect(toResumeId("sess_notauuid", "uuid")).toBeNull();
    expect(toResumeId("0a1b2c3d-1111-4222-8333-444455556666", "uuid")).toBeNull();
    expect(toResumeId("sess_0A1B2C3D-1111-4222-8333-444455556666", "uuid")).toBeNull();
    expect(toResumeId(SID, "other" as never)).toBeNull();
  });
  it("builds cd, the folder, kiro-cli, chat --resume-id and the id, all quoted", () => {
    const folder = "/Users/me/my 'app'";
    const cmd = buildResumeCommand(folder, CLI, SID, "session-id");
    expect(cmd).toBe(`cd -- '/Users/me/my '\\''app'\\''' && '${CLI}' chat --resume-id '${SID}'`);
    expect(splitPosixWords(cmd!)).toEqual(["cd", "--", folder, "&&", CLI, "chat", "--resume-id", SID]);
    expect(splitPosixWords(buildResumeCommand("/w", CLI, SID, "uuid")!).at(-1)).toBe("0a1b2c3d-1111-4222-8333-444455556666");
  });
  it("refuses relative or control-character folders and bad ids", () => {
    expect(buildResumeCommand("rel/dir", CLI, SID, "session-id")).toBeNull();
    expect(buildResumeCommand("/a\nb", CLI, SID, "session-id")).toBeNull();
    expect(buildResumeCommand("/w", "kiro-cli", SID, "session-id")).toBeNull();
    expect(buildResumeCommand("/w", CLI, "sess_x;rm", "session-id")).toBeNull();
    expect(buildResumeCommand("/w", CLI, "sess_x", "uuid")).toBeNull();
  });
});
