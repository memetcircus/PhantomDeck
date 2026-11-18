import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildNewSessionCommand, buildResumeCommand, MAX_FOLDER_LENGTH, type ResumeIdForm } from "../src/model/commands";
import { splitPosixWords } from "./helpers/posix-splitter";

// Independent oracle for the folder and executable rules (R15.2, R27.7):
// absolute, no C0/DEL/C1 control character, folder at most 1024 characters.
function hasControl(s: string): boolean {
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c <= 0x1f || (c >= 0x7f && c <= 0x9f)) return true;
  }
  return false;
}
const folderOk = (s: string): boolean => s.startsWith("/") && s.length <= MAX_FOLDER_LENGTH && !hasControl(s);
const executableOk = (s: string): boolean => s.startsWith("/") && !hasControl(s);

// Shell-significant characters, control characters and full unicode.
const unit = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.constantFrom(
      "'", "\\", '"', " ", "\t", "\n", "\r", "$", "`", "!", "*", "?", "[", "]", "{", "}",
      "~", "#", ";", "|", "&", "&&", "<", ">", "(", ")", "-", "/", "..", "\u0000", "\u001b",
      "\u007f", "\u0085", "é", "👻",
    ),
  },
  { weight: 5, arbitrary: fc.fullUnicode() },
);
const text = (maxLength: number) => fc.string({ unit, maxLength });

/** Absolute paths, arbitrary (often relative) strings, and paths near the length limit. */
const pathLike = fc.oneof(
  { weight: 4, arbitrary: text(24).map((s) => "/" + s) },
  { weight: 2, arbitrary: text(24) },
  {
    weight: 1,
    arbitrary: fc
      .tuple(fc.integer({ min: MAX_FOLDER_LENGTH - 3, max: MAX_FOLDER_LENGTH + 3 }), fc.constantFrom("a", "'", " ", "é"))
      .map(([n, ch]) => "/" + ch.repeat(n - 1)),
  },
);

describe("buildNewSessionCommand", () => {
  // Feature: phantomdeck-cli, Property 19: New-window commands are built from fixed parts
  // **Validates: Requirements 13.2, 15.2, 15.4, 27.7**
  it("refuses bad input or yields exactly cd, --, folder, &&, executable", () => {
    fc.assert(
      fc.property(pathLike, pathLike, (folder, executable) => {
        const command = buildNewSessionCommand(folder, executable);
        if (!folderOk(folder) || !executableOk(executable)) {
          expect(command).toBeNull();
          return;
        }
        expect(command).not.toBeNull();
        expect(splitPosixWords(command!)).toEqual(["cd", "--", folder, "&&", executable]);
      }),
      { numRuns: 300 },
    );
  });
});

// Reference id rules (R27.7, design "New Session and resume"), written out apart from the code.
const REF_ID = /^[A-Za-z0-9_-]{1,128}$/;
const REF_UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
function refResumeId(id: string, form: ResumeIdForm): string | null {
  if (!REF_ID.test(id)) return null;
  if (form === "session-id") return id;
  return id.startsWith("sess_") && REF_UUID.test(id.slice(5)) ? id.slice(5) : null;
}
const sessionIdLike = fc.oneof(
  fc.uuid().map((u) => `sess_${u}`),
  fc.uuid(),
  fc.stringMatching(/^[A-Za-z0-9_-]{1,20}$/),
  text(16),
  fc.constantFrom("sess_", "sess_../x", "sess_a'b", "sess_a b", "-rf", "a".repeat(129)),
);

describe("buildResumeCommand", () => {
  // Feature: phantomdeck-cli, Property 19: New-window commands are built from fixed parts
  // **Validates: Requirements 13.2, 15.2, 15.4, 27.7**
  it("refuses bad input or yields exactly cd, --, folder, &&, executable, chat, --resume-id, id", () => {
    fc.assert(
      fc.property(pathLike, pathLike, sessionIdLike, fc.constantFrom<ResumeIdForm>("session-id", "uuid"), (folder, executable, id, form) => {
        const command = buildResumeCommand(folder, executable, id, form);
        const resumeId = refResumeId(id, form);
        if (!folderOk(folder) || !executableOk(executable) || resumeId === null) {
          expect(command).toBeNull();
          return;
        }
        expect(command).not.toBeNull();
        expect(splitPosixWords(command!)).toEqual(["cd", "--", folder, "&&", executable, "chat", "--resume-id", resumeId]);
      }),
      { numRuns: 300 },
    );
  });
});
