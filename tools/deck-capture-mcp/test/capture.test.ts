import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { checkPngBlank } from "../src/blank.ts";
import { captureDeck, PERMISSION_HINT, type OsPort } from "../src/capture.ts";
import type { WindowInfo } from "../src/window.ts";

/** Build an 8-bit RGBA PNG (filter 0 on every row). CRCs are left zero; the decoder ignores them. */
function rgbaPng(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 4);
    for (let x = 0; x < width; x++) row.set(pixel(x, y), 1 + x * 4);
    rows.push(row);
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const flat = rgbaPng(8, 8, () => [40, 20, 60, 255]);
const transparent = rgbaPng(8, 8, () => [0, 0, 0, 0]);
const busy = rgbaPng(8, 8, (x, y) => [x * 30, y * 30, 90, 255]);

describe("checkPngBlank", () => {
  it("detects flat, transparent and varied images", () => {
    expect(checkPngBlank(flat)).toBe("blank");
    expect(checkPngBlank(transparent)).toBe("blank");
    expect(checkPngBlank(busy)).toBe("content");
  });

  it("reports unknown for non-PNG data", () => {
    expect(checkPngBlank(Buffer.from("nope"))).toBe("unknown");
  });
});

const mainWindow: WindowInfo = {
  id: 330, owner: "Stream Deck", name: "Stream Deck", layer: 0,
  onScreen: true, alpha: 1, width: 850, height: 1010,
};

function fakeOs(over: Partial<OsPort> & { png?: Buffer } = {}) {
  const calls: string[] = [];
  const os: OsPort = {
    activateApp: async (n) => { calls.push(`activate:${n}`); },
    listWindows: async () => [mainWindow],
    ensureShotDir: async (d) => { calls.push(`dir:${d}`); },
    captureWindow: async (id, p) => { calls.push(`capture:${id}:${p}`); },
    readFile: async () => over.png ?? busy,
    randomSuffix: () => "a1b2c3d4",
    now: () => new Date(2026, 10, 7, 9, 5, 3),
    sleep: async () => {},
    ...over,
  };
  return { os, calls };
}

describe("captureDeck", () => {
  it("activates the app, captures only the chosen window and returns the image", async () => {
    const { os, calls } = fakeOs();
    const r = await captureDeck(os, "/tmp/phantomdeck-shots");
    expect(r.ok).toBe(true);
    expect(calls[0]).toBe("activate:Elgato Stream Deck");
    expect(calls.at(-1)).toBe("capture:330:/tmp/phantomdeck-shots/deck-20261107-090503-a1b2c3d4.png");
  });

  it("returns an error with the permission hint when no window is found", async () => {
    const { os, calls } = fakeOs({ listWindows: async () => [] });
    const r = await captureDeck(os, "/tmp/phantomdeck-shots");
    expect(r).toMatchObject({ ok: false });
    expect(r.ok === false && r.error).toContain(PERMISSION_HINT);
    expect(calls.some((c) => c.startsWith("capture:"))).toBe(false);
  });

  it("returns an error when the image is blank", async () => {
    const { os } = fakeOs({ png: flat });
    const r = await captureDeck(os, "/tmp/phantomdeck-shots");
    expect(r.ok === false && r.error).toContain("blank");
  });

  it("returns an error when screencapture fails", async () => {
    const { os } = fakeOs({ captureWindow: async () => { throw new Error("exit 1"); } });
    const r = await captureDeck(os, "/tmp/phantomdeck-shots");
    expect(r.ok === false && r.error).toContain(PERMISSION_HINT);
  });

  it("returns an error when the file is empty", async () => {
    const { os } = fakeOs({ png: Buffer.alloc(0) });
    const r = await captureDeck(os, "/tmp/phantomdeck-shots");
    expect(r.ok).toBe(false);
  });
});
