import { inflateSync } from "node:zlib";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Tri-state result: "blank" (one flat colour or fully transparent), "content",
 * or "unknown" when the PNG is a format this small decoder does not handle.
 */
export type BlankCheck = "blank" | "content" | "unknown";

/** Check whether a PNG shows nothing but one flat colour. */
export function checkPngBlank(png: Buffer): BlankCheck {
  try {
    return decideBlank(png);
  } catch {
    return "unknown";
  }
}

function decideBlank(png: Buffer): BlankCheck {
  if (png.length < 33 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) return "unknown";

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat: Buffer[] = [];

  let pos = 8;
  while (pos + 8 <= png.length) {
    const len = png.readUInt32BE(pos);
    const type = png.toString("latin1", pos + 4, pos + 8);
    const data = png.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8] ?? 0;
      colorType = data[9] ?? 0;
      interlace = data[12] ?? 0;
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    pos += 12 + len;
  }

  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 4 ? 2 : 0;
  if (bitDepth !== 8 || channels === 0 || interlace !== 0 || width === 0 || height === 0) {
    return "unknown";
  }

  const bpp = channels;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  if (raw.length !== (stride + 1) * height) return "unknown";

  const prev = Buffer.alloc(stride);
  const cur = Buffer.alloc(stride);
  const first = Buffer.alloc(bpp);
  let firstSet = false;
  let anyOpaque = false;
  let differs = false;

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart] ?? 0;
    for (let x = 0; x < stride; x++) {
      const v = raw[rowStart + 1 + x] ?? 0;
      const a = x >= bpp ? (cur[x - bpp] ?? 0) : 0;
      const b = prev[x] ?? 0;
      const c = x >= bpp ? (prev[x - bpp] ?? 0) : 0;
      let out: number;
      switch (filter) {
        case 0: out = v; break;
        case 1: out = v + a; break;
        case 2: out = v + b; break;
        case 3: out = v + ((a + b) >> 1); break;
        case 4: out = v + paeth(a, b, c); break;
        default: return "unknown";
      }
      cur[x] = out & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const o = x * bpp;
      if (!firstSet) {
        cur.copy(first, 0, o, o + bpp);
        firstSet = true;
      } else {
        for (let k = 0; k < bpp; k++) {
          if (cur[o + k] !== first[k]) differs = true;
        }
      }
      // Alpha is the last channel for colour types 4 and 6.
      if (colorType === 6 || colorType === 4) {
        if ((cur[o + bpp - 1] ?? 0) !== 0) anyOpaque = true;
      } else {
        anyOpaque = true;
      }
    }
    if (differs && anyOpaque) return "content";
    cur.copy(prev);
  }
  return differs && anyOpaque ? "content" : "blank";
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}
