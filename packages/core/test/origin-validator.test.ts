import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { validateOrigin } from "../src/flows/origin-validator";
describe("validateOrigin", () => {
  it.each([
    ["https://github.com/org/repo", "https://github.com/org/repo"],
    ["https://github.com/org/repo.git", "https://github.com/org/repo"],
    ["https://github.com/org/repo.git\n", "https://github.com/org/repo"],
    ["https://git.example.com:8443/a/b/c.git", "https://git.example.com:8443/a/b/c"],
    ["https://github.com/org/repo.git.git", "https://github.com/org/repo.git"],
  ])("accepts %j", (raw, expected) => {
    expect(validateOrigin(raw)).toBe(expected);
  });
  it.each([
    "",
    "\n",
    "git@github.com:org/repo.git",
    "ssh://git@github.com/org/repo.git",
    "http://github.com/org/repo",
    "file:///tmp/repo",
    "git://github.com/org/repo",
    "javascript:alert(1)",
    "https://user@github.com/org/repo",
    "https://user:token@github.com/org/repo.git",
    "https://github.com",
    "https://github.com/",
    "https://github.com/.git",
    "https://github.com/org/repo?x=1",
    "https://github.com/org/repo#frag",
    "https://github.com/org/repo\nhttps://evil.example",
    "https://github.com/org/repo\u0000",
    " https://github.com/org/repo",
    "https://github.com/org/my repo",
    "https://github.com\\@evil.example/org/repo",
    "https:///org/repo",
    "/local/path/repo",
  ])("rejects %j", (raw) => {
    expect(validateOrigin(raw)).toBeUndefined();
  });
  it("never returns credentials or a non-https URL for any input", () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const out = validateOrigin(raw);
        if (out === undefined) return true;
        const url = new URL(out);
        return url.protocol === "https:" && url.username === "" && url.password === "" && url.search === "" && url.hash === "";
      }),
    );
  });
});
