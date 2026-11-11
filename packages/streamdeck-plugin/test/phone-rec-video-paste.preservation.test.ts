import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DefaultExecutableResolver,
  HOMEBREW_EXECUTABLE_DIRS,
} from "../src/executable-resolver";

describe("Phone Rec executable fallback preservation", () => {
  /** **Validates: Requirements 3.5** */
  it("resolves Homebrew tools when PATH has no Homebrew directory", () => {
    fc.assert(
      fc.property(fc.constantFrom(...(["ffprobe", "ffmpeg"] as const)), (name) => {
        const resolver = new DefaultExecutableResolver({
          pathValue: "/usr/bin:/bin:/custom/bin",
          isExecutable: (candidate) => candidate === `${HOMEBREW_EXECUTABLE_DIRS[0]}/${name}`,
        });

        expect(resolver.resolve(name)).toEqual({
          status: "found",
          path: `${HOMEBREW_EXECUTABLE_DIRS[0]}/${name}`,
          source: "homebrew-default",
        });
      }),
    );
  });
});
