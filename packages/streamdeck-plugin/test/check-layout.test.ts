import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";
import { LAYOUT } from "@phantomdeck/core";
import type { DrawerId, Layout } from "@phantomdeck/core";
import { describe, expect, it } from "vitest";
import { checkLayout, readProfile, readZip } from "../scripts/check-layout";
import { pluginLayout } from "../src/cli-wiring";
import type { ManifestInfo } from "../scripts/check-layout";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const pluginDir = join(root, "packages", "streamdeck-plugin", "com.phantomdeck.deck.sdPlugin");
const iconsDir = join(root, "assets", "icons");
const manifest = JSON.parse(readFileSync(join(pluginDir, "manifest.json"), "utf8")) as ManifestInfo;
const realProfile = readFileSync(join(pluginDir, "PhantomDeck.streamDeckProfile"));

const run = (
  profile: Buffer,
  over: Partial<{ layout: Layout; manifest: ManifestInfo; contributedDrawers: readonly DrawerId[] }> = {},
) =>
  checkLayout({ layout: LAYOUT, manifest, profile, profileFileName: "PhantomDeck", iconsDir, ...over });

/** Minimal zip writer (deflate) so fixtures can be built from edited JSON. */
function writeZip(files: Map<string, Buffer>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const nameBuf = Buffer.from(name);
    const comp = deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(comp.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

type Json = Record<string, any>;

/** Copy the real profile and let `edit` change the page manifest, profile manifest or top package.json. */
function mutate(edit: (parts: { top: Json; profile: Json; page: Json }) => void): Buffer {
  const files = readZip(realProfile);
  const profileKey = [...files.keys()].find((n) => /^Profiles\/[^/]+\.sdProfile\/manifest\.json$/.test(n)) as string;
  const profile = JSON.parse(files.get(profileKey)!.toString()) as Json;
  const pageId = (profile.Pages.Pages[0] as string).toLowerCase();
  const pageKey = [...files.keys()].find((n) => n.toLowerCase() === profileKey.replace(/manifest\.json$/, `Profiles/${pageId}/manifest.json`).toLowerCase()) as string;
  const page = JSON.parse(files.get(pageKey)!.toString()) as Json;
  const top = JSON.parse(files.get("package.json")!.toString()) as Json;
  edit({ top, profile, page });
  files.set("package.json", Buffer.from(JSON.stringify(top)));
  files.set(profileKey, Buffer.from(JSON.stringify(profile)));
  files.set(pageKey, Buffer.from(JSON.stringify(page)));
  return writeZip(files);
}

describe("the committed profile (R2.2, R2.4)", () => {
  it("matches the Layout and the manifest", () => {
    expect(run(realProfile)).toEqual([]);
  });

  it("matches the plugin layout with the contributed Kiro CLI drawer", () => {
    const built = pluginLayout(iconsDir);
    expect(run(realProfile, { layout: built.layout, contributedDrawers: built.contributedDrawers })).toEqual([]);
  });

  it("is a one-page archive with 15 slot actions at columns 0-4 and rows 0-2", () => {
    const info = readProfile(realProfile);
    expect(info.name).toBe("PhantomDeck");
    expect(info.actions.size).toBe(15);
    for (let col = 0; col < 5; col++) for (let row = 0; row < 3; row++) expect(info.actions.get(`${col},${row}`)).toBe("com.phantomdeck.deck.slot");
  });

  it("holds no absolute user path", () => {
    for (const [name, data] of readZip(realProfile)) expect(data.toString("utf8"), name).not.toContain("/Users/");
  });
});

describe("mutated profiles fail", () => {
  it("round-trips unchanged through the test zip writer", () => {
    expect(run(mutate(() => {}))).toEqual([]);
  });

  it("missing position", () => {
    const bad = mutate(({ page }) => { delete page.Controllers[0].Actions["3,1"]; });
    const problems = run(bad);
    expect(problems.join("\n")).toContain("14 positions");
    expect(problems.join("\n")).toContain("no action at position 3,1");
  });

  it("wrong action UUID", () => {
    const bad = mutate(({ page }) => { page.Controllers[0].Actions["2,2"].UUID = "com.phantomdeck.deck.other"; });
    expect(run(bad).join("\n")).toContain("position 2,2");
  });

  it("extra position off the grid", () => {
    const bad = mutate(({ page }) => { page.Controllers[0].Actions["5,0"] = { ...page.Controllers[0].Actions["0,0"] }; });
    expect(run(bad).join("\n")).toContain("unexpected position 5,0");
  });

  it("wrong device type", () => {
    const bad = mutate(({ profile }) => { profile.Device.Model = "20GAT9902"; });
    expect(run(bad).join("\n")).toContain("not the classic 15-key deck");
    const wrongManifest = { ...manifest, Profiles: [{ ...manifest.Profiles[0]!, DeviceType: 7 }] };
    expect(run(realProfile, { manifest: wrongManifest }).join("\n")).toContain("DeviceType is 7");
  });

  it("wrong profile name", () => {
    const bad = mutate(({ profile }) => { profile.Name = "Other"; });
    expect(run(bad).join("\n")).toContain('profile name is "Other"');
  });

  it("two pages listed", () => {
    const bad = mutate(({ profile }) => { profile.Pages.Pages.push("11111111-1111-1111-1111-111111111111"); });
    expect(run(bad).join("\n")).toContain("exactly one listed page");
  });

  it("an action of another plugin", () => {
    const bad = mutate(({ page }) => { page.Controllers[0].Actions["0,0"].Plugin.UUID = "com.example.other"; });
    expect(run(bad).join("\n")).toContain("another plugin");
  });

  it("not a zip", () => {
    expect(run(Buffer.from("hello")).join("\n")).toContain("not a zip archive");
  });
});

describe("a Layout change without regenerating the profile fails", () => {
  it("a home page with a different key count", () => {
    const changed: Layout = { ...LAYOUT, home: LAYOUT.home.slice(0, 14) };
    const text = run(realProfile, { layout: changed }).join("\n");
    expect(text).toContain("layout home page has 14 keys");
    expect(text).toContain("profile has 15 positions, layout has 14");
  });
});
