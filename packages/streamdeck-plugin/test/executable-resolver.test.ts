import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DefaultExecutableResolver,
  HOMEBREW_EXECUTABLE_DIRS,
} from "../src/executable-resolver";

describe("DefaultExecutableResolver", () => {
  it("searches process PATH in order before Homebrew fallbacks and removes duplicates", () => {
    const checked: string[] = [];
    const resolver = new DefaultExecutableResolver({
      pathValue: `/custom/first:/opt/homebrew/bin:/custom/first:/usr/local/bin`,
      isExecutable: (candidate) => {
        checked.push(candidate);
        return candidate === "/usr/local/bin/ffmpeg";
      },
    });

    expect(resolver.resolve("ffmpeg")).toEqual({
      status: "found",
      path: "/usr/local/bin/ffmpeg",
      source: "process-path",
    });
    expect(checked).toEqual([
      "/custom/first/ffmpeg",
      "/opt/homebrew/bin/ffmpeg",
      "/usr/local/bin/ffmpeg",
    ]);
  });

  it("returns a process-path result for a tool found in the inherited PATH", () => {
    const resolver = new DefaultExecutableResolver({
      pathValue: "/opt/homebrew/bin:/custom/bin",
      isExecutable: (candidate) => candidate === "/custom/bin/ffprobe",
    });

    expect(resolver.resolve("ffprobe")).toEqual({
      status: "found",
      path: "/custom/bin/ffprobe",
      source: "process-path",
    });
  });

  it("reports a missing tool without invoking any process lookup", () => {
    const resolver = new DefaultExecutableResolver({
      pathValue: "/custom/bin",
      isExecutable: () => false,
    });

    expect(resolver.resolve("ffmpeg")).toEqual({ status: "missing", name: "ffmpeg" });
  });

  it("always chooses the first executable candidate in the deterministic search order", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.constantFrom("/custom/a", "/custom/b", "/custom/c"), { maxLength: 3 }),
        fc.integer({ min: 0, max: 3 }),
        (directories, executableIndex) => {
          const pathValue = directories.join(":");
          const available = executableIndex < directories.length
            ? `${directories[executableIndex]}/ffprobe`
            : `${HOMEBREW_EXECUTABLE_DIRS[0]}/ffprobe`;
          const resolver = new DefaultExecutableResolver({
            pathValue,
            isExecutable: (candidate) => candidate === available,
          });
          const result = resolver.resolve("ffprobe");
          expect(result).toEqual({
            status: "found",
            path: available,
            source: executableIndex < directories.length ? "process-path" : "homebrew-default",
          });
        },
      ),
    );
  });
});
