/**
 * Task 5.2: guard the committed profile against the Layout and the manifest.
 *
 * Runs `validateLayout`, reads `PhantomDeck.streamDeckProfile` back (a zip written by the
 * Stream Deck app) and compares position count, action UUID at every position, device type
 * and profile name. Run: `npm run check-layout`. The vitest suite calls the same function.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { ACTION_IDS, PAGE_SIZE, posOfIndex, validateLayout } from "@phantomdeck/core";
import type { DrawerId, Layout } from "@phantomdeck/core";
import { pluginLayout } from "../src/cli-wiring";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PLUGIN_DIR = join(ROOT, "packages", "streamdeck-plugin", "com.phantomdeck.deck.sdPlugin");
const ICONS_DIR = join(ROOT, "assets", "icons");

/**
 * Device model codes the app writes for the classic 15-key deck. The manifest `DeviceType` 0
 * means this deck. Only the MK.2 is in scope; its code was read from a real export.
 */
export const CLASSIC_DEVICE_MODELS: readonly string[] = ["20GBA9901"];

/** Read all entries of a zip archive (stored or deflate). Directories are skipped. */
export function readZip(zip: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip archive (no end-of-central-directory record)");
  const count = zip.readUInt16LE(eocd + 10);
  let pos = zip.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(pos) !== 0x02014b50) throw new Error("corrupt zip central directory");
    const method = zip.readUInt16LE(pos + 10);
    const compSize = zip.readUInt32LE(pos + 20);
    const nameLen = zip.readUInt16LE(pos + 28);
    const extraLen = zip.readUInt16LE(pos + 30);
    const commentLen = zip.readUInt16LE(pos + 32);
    const localOffset = zip.readUInt32LE(pos + 42);
    const name = zip.toString("utf8", pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    if (zip.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`corrupt local header for ${name}`);
    const dataStart = localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28);
    const raw = zip.subarray(dataStart, dataStart + compSize);
    if (method === 0) out.set(name, Buffer.from(raw));
    else if (method === 8) out.set(name, inflateRawSync(raw));
    else throw new Error(`unsupported zip method ${method} for ${name}`);
  }
  return out;
}

/** What the comparison needs from an exported profile. */
export interface ProfileInfo {
  name: string;
  deviceModel: string;
  requiredPlugins: string[];
  /** Key `"column,row"` to the action UUID placed there, for the first page. */
  actions: Map<string, string>;
  pluginUuids: Set<string>;
}

const asObject = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** Parse the profile archive. Throws a readable error when the structure is not as expected. */
export function readProfile(zip: Buffer): ProfileInfo {
  const files = readZip(zip);
  const json = (name: string): Record<string, unknown> => {
    const f = files.get(name);
    if (f === undefined) throw new Error(`profile archive has no ${name}`);
    return asObject(JSON.parse(f.toString("utf8")));
  };
  const top = json("package.json");
  const profileManifests = [...files.keys()].filter((n) => /^Profiles\/[^/]+\.sdProfile\/manifest\.json$/.test(n));
  if (profileManifests.length !== 1) {
    throw new Error(`expected exactly one profile, found ${profileManifests.length}`);
  }
  const profilePath = profileManifests[0] as string;
  const profile = json(profilePath);
  const pages = asObject(profile.Pages);
  const pageIds = Array.isArray(pages.Pages) ? (pages.Pages as unknown[]).filter((p): p is string => typeof p === "string") : [];
  if (pageIds.length !== 1) throw new Error(`expected exactly one listed page, found ${pageIds.length}`);

  const base = profilePath.replace(/manifest\.json$/, "Profiles/");
  const pageName = [...files.keys()].find((n) => n.toLowerCase() === `${base}${pageIds[0] as string}/manifest.json`.toLowerCase());
  if (pageName === undefined) throw new Error(`listed page ${pageIds[0]} has no manifest`);
  const page = json(pageName);

  const actions = new Map<string, string>();
  const pluginUuids = new Set<string>();
  const controllers = Array.isArray(page.Controllers) ? page.Controllers : [];
  for (const c of controllers) {
    const ctrl = asObject(c);
    if (ctrl.Type !== "Keypad") continue;
    for (const [key, value] of Object.entries(asObject(ctrl.Actions))) {
      const a = asObject(value);
      actions.set(key, typeof a.UUID === "string" ? a.UUID : "");
      const plugin = asObject(a.Plugin);
      if (typeof plugin.UUID === "string") pluginUuids.add(plugin.UUID);
    }
  }
  const device = asObject(profile.Device);
  return {
    name: typeof profile.Name === "string" ? profile.Name : "",
    deviceModel: typeof device.Model === "string" ? device.Model : "",
    requiredPlugins: Array.isArray(top.RequiredPlugins) ? (top.RequiredPlugins as unknown[]).filter((p): p is string => typeof p === "string") : [],
    actions,
    pluginUuids,
  };
}

/** The parts of the plugin manifest the comparison reads. */
export interface ManifestInfo {
  UUID: string;
  Actions: Array<{ UUID: string }>;
  Profiles: Array<{ Name: string; DeviceType: number }>;
}

export interface CheckInput {
  layout: Layout;
  manifest: ManifestInfo;
  /** Bytes of the `.streamDeckProfile` file. */
  profile: Buffer;
  /** File name of the profile without extension, as found next to the manifest. */
  profileFileName: string;
  iconsDir: string;
  /** Drawers whose page another package contributed (their `custom` keys are allowed). */
  contributedDrawers?: readonly DrawerId[];
}

/** Returns a list of problems. An empty list means the profile matches. */
export function checkLayout(input: CheckInput): string[] {
  const problems: string[] = [];
  const { layout, manifest } = input;

  for (const p of validateLayout(layout, {
    iconsDir: input.iconsDir,
    flowIds: ACTION_IDS,
    contributedDrawers: input.contributedDrawers ?? [],
  })) {
    problems.push(`layout: ${JSON.stringify(p)}`);
  }

  const slot = manifest.Actions.length === 1 ? manifest.Actions[0]?.UUID : undefined;
  if (slot === undefined) {
    problems.push(`manifest: expected exactly one action, found ${manifest.Actions.length}`);
    return problems;
  }
  const entry = manifest.Profiles.find((p) => p.Name === input.profileFileName);
  if (entry === undefined) {
    problems.push(`manifest: no Profiles entry named ${input.profileFileName}`);
    return problems;
  }

  let profile: ProfileInfo;
  try {
    profile = readProfile(input.profile);
  } catch (e) {
    problems.push(`profile: ${e instanceof Error ? e.message : String(e)}`);
    return problems;
  }

  if (profile.name !== entry.Name) problems.push(`profile name is "${profile.name}", manifest says "${entry.Name}"`);
  if (entry.DeviceType !== 0) problems.push(`manifest DeviceType is ${entry.DeviceType}, expected 0`);
  if (!CLASSIC_DEVICE_MODELS.includes(profile.deviceModel)) {
    problems.push(`profile device model "${profile.deviceModel}" is not the classic 15-key deck`);
  }
  if (!profile.requiredPlugins.includes(manifest.UUID)) problems.push(`profile does not require plugin ${manifest.UUID}`);
  for (const id of profile.pluginUuids) {
    if (id !== manifest.UUID) problems.push(`profile contains an action of another plugin: ${id}`);
  }

  // The home page decides how many positions the profile needs (R2.2). Keys are "column,row".
  if (layout.home.length !== PAGE_SIZE) problems.push(`layout home page has ${layout.home.length} keys, expected ${PAGE_SIZE}`);
  if (profile.actions.size !== layout.home.length) {
    problems.push(`profile has ${profile.actions.size} positions, layout has ${layout.home.length}`);
  }
  const expected = new Set<string>();
  for (let i = 0; i < layout.home.length; i++) {
    const { row, col } = posOfIndex(i);
    const key = `${col},${row}`;
    expected.add(key);
    const found = profile.actions.get(key);
    if (found === undefined) problems.push(`profile has no action at position ${key}`);
    else if (found !== slot) problems.push(`profile position ${key} has action "${found}", expected "${slot}"`);
  }
  for (const key of profile.actions.keys()) {
    if (!expected.has(key)) problems.push(`profile has an action at unexpected position ${key}`);
  }
  return problems;
}

/** Check the committed files. Returns the process exit code. */
export function main(): number {
  const manifest = JSON.parse(readFileSync(join(PLUGIN_DIR, "manifest.json"), "utf8")) as ManifestInfo;
  // The layout the plugin runs with: the core LAYOUT plus the contributed Kiro CLI drawer.
  let built: ReturnType<typeof pluginLayout>;
  try {
    built = pluginLayout(ICONS_DIR);
  } catch (e) {
    process.stderr.write(`check-layout: ${e instanceof Error ? e.message : String(e)}\n`);
    return 1;
  }
  const problems = checkLayout({
    layout: built.layout,
    contributedDrawers: built.contributedDrawers,
    manifest,
    profile: readFileSync(join(PLUGIN_DIR, "PhantomDeck.streamDeckProfile")),
    profileFileName: "PhantomDeck",
    iconsDir: ICONS_DIR,
  });
  if (problems.length === 0) {
    process.stdout.write("check-layout: ok\n");
    return 0;
  }
  for (const p of problems) process.stderr.write(`check-layout: ${p}\n`);
  return 1;
}
