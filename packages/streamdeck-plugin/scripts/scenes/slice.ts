/**
 * Scene build step 4: slice a 720x432 frame into 15 key tiles of 144x144 px.
 * Tile index is `row * 5 + col` (R13.5).
 */
import sharp from "sharp";

export const TILE_SIZE = 144;
export const TILE_COLS = 5;
export const TILE_ROWS = 3;
export const TILE_COUNT = TILE_COLS * TILE_ROWS;

const PNG = { compressionLevel: 9, adaptiveFiltering: false, palette: false, progressive: false };

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** File name of one tile: `frame-FF-tile-TT.png`, both numbers zero-padded to two digits. */
export function tileFileName(frameIndex: number, tileIndex: number): string {
  return `frame-${pad2(frameIndex)}-tile-${pad2(tileIndex)}.png`;
}

/** Slice a frame into 15 PNG tiles, ordered by `row * 5 + col`. */
export async function sliceFrame(input: Buffer): Promise<Buffer[]> {
  const meta = await sharp(input).metadata();
  if (meta.width !== TILE_SIZE * TILE_COLS || meta.height !== TILE_SIZE * TILE_ROWS) {
    throw new Error(
      `sliceFrame expects ${TILE_SIZE * TILE_COLS}x${TILE_SIZE * TILE_ROWS}, got ${meta.width}x${meta.height}`,
    );
  }
  const tiles: Buffer[] = [];
  for (let row = 0; row < TILE_ROWS; row++) {
    for (let col = 0; col < TILE_COLS; col++) {
      tiles.push(
        await sharp(input)
          .extract({ left: col * TILE_SIZE, top: row * TILE_SIZE, width: TILE_SIZE, height: TILE_SIZE })
          .png(PNG)
          .toBuffer(),
      );
    }
  }
  return tiles;
}
