/** Pure (de)serialization of a full pasteboard copy: items -> types -> bytes, bytes as base64. */
export interface PasteboardType {
  type: string;
  data: Uint8Array;
}
export type PasteboardItems = PasteboardType[][];
export const PASTEBOARD_SNAPSHOT_VERSION = 1;
interface Wire {
  version: number;
  items: { types: { type: string; base64: string }[] }[];
}
export function serializeSnapshot(items: PasteboardItems): string {
  const wire: Wire = {
    version: PASTEBOARD_SNAPSHOT_VERSION,
    items: items.map((types) => ({
      types: types.map((t) => ({ type: t.type, base64: Buffer.from(t.data).toString("base64") })),
    })),
  };
  return JSON.stringify(wire);
}
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
/** Throws on malformed input so a bad snapshot is never restored over the user's clipboard. */
export function deserializeSnapshot(json: string): PasteboardItems {
  const wire = JSON.parse(json) as Partial<Wire>;
  if (wire.version !== PASTEBOARD_SNAPSHOT_VERSION || !Array.isArray(wire.items)) {
    throw new Error("Invalid pasteboard snapshot");
  }
  return wire.items.map((item) => {
    if (!item || !Array.isArray(item.types)) throw new Error("Invalid pasteboard snapshot");
    return item.types.map((t) => {
      if (typeof t?.type !== "string" || typeof t.base64 !== "string" || !BASE64.test(t.base64)) {
        throw new Error("Invalid pasteboard snapshot");
      }
      return { type: t.type, data: new Uint8Array(Buffer.from(t.base64, "base64")) };
    });
  });
}
