import { mkdir, mkdtemp, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTempDir, sweepTempDirs, withTempDir } from "../src/automation/temp-dir";

let base: string;
const opts = () => ({ tmpdir: () => base });

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "pd-test-base-"));
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

describe("createTempDir", () => {
  it("creates a phantomdeck-* directory with mode 0700", async () => {
    const dir = await createTempDir(opts());
    expect(basename(dir.path).startsWith("phantomdeck-")).toBe(true);
    expect(((await stat(dir.path)).mode & 0o777).toString(8)).toBe("700");
  });

  it("returns unique names", async () => {
    const dirs = await Promise.all(Array.from({ length: 20 }, () => createTempDir(opts())));
    expect(new Set(dirs.map((d) => d.path)).size).toBe(20);
  });

  it("dispose removes the directory and can be called twice", async () => {
    const dir = await createTempDir(opts());
    await dir.dispose();
    await dir.dispose();
    expect(await exists(dir.path)).toBe(false);
  });
});

describe("withTempDir", () => {
  it("removes the directory after success", async () => {
    let path = "";
    const result = await withTempDir(async (d) => {
      path = d.path;
      return 42;
    }, opts());
    expect(result).toBe(42);
    expect(await exists(path)).toBe(false);
  });

  it("removes the directory when the callback throws", async () => {
    let path = "";
    await expect(
      withTempDir(async (d) => {
        path = d.path;
        throw new Error("boom");
      }, opts()),
    ).rejects.toThrow("boom");
    expect(await exists(path)).toBe(false);
  });
});

describe("sweepTempDirs", () => {
  const HOUR = 60 * 60 * 1000;
  const now = 1_700_000_000_000;

  async function makeDir(name: string, ageMs: number): Promise<string> {
    const p = join(base, name);
    await mkdir(p);
    const t = new Date(now - ageMs);
    await utimes(p, t, t);
    return p;
  }

  it("removes old phantomdeck-* directories and leaves everything else", async () => {
    const old = await makeDir("phantomdeck-old", 2 * HOUR);
    const recent = await makeDir("phantomdeck-recent", 10 * 60 * 1000);
    const other = await makeDir("other-old", 5 * HOUR);

    const removed = await sweepTempDirs({ ...opts(), now: () => now });

    expect(removed).toEqual([old]);
    expect(await exists(old)).toBe(false);
    expect(await exists(recent)).toBe(true);
    expect(await exists(other)).toBe(true);
  });

  it("returns an empty list when the base directory does not exist", async () => {
    const removed = await sweepTempDirs({ tmpdir: () => join(base, "missing") });
    expect(removed).toEqual([]);
  });
});
