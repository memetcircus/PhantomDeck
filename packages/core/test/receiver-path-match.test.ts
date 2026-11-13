import { describe, expect, it } from "vitest";
import { uploadPathMatches } from "../src/receiver/phone-receiver";

describe("uploadPathMatches", () => {
  it("accepts only the exact tokenized upload path", () => {
    expect(uploadPathMatches("/upload/abc123", "abc123")).toBe(true);
    expect(uploadPathMatches("/upload/abc124", "abc123")).toBe(false);
    expect(uploadPathMatches("/upload/abc12", "abc123")).toBe(false);
    expect(uploadPathMatches("/upload/abc1234", "abc123")).toBe(false);
    expect(uploadPathMatches("/upload/abc123/extra", "abc123")).toBe(false);
    expect(uploadPathMatches("/other/abc123", "abc123")).toBe(false);
  });

  it("rejects every path when no token is set", () => {
    expect(uploadPathMatches("/upload/", undefined)).toBe(false);
    expect(uploadPathMatches("/upload/", "")).toBe(false);
  });
});
