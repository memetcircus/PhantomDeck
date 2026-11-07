/** Label wrapping for generated key images (R3.3). Pure, no I/O. */

export const FONT_SIZES = [28, 24, 20, 17, 14] as const;
const MIN_FONT_SIZE = 14;
export const MAX_TEXT_WIDTH_PX = 124;
export const MAX_LINES = 2;
const WIDTH_FACTOR = 0.58;
const ELLIPSIS = "\u2026";

export interface WrappedLabel {
  /** One or two lines. */
  lines: string[];
  fontSize: number;
  /** Estimated width of the longest line in px. */
  width: number;
  truncated: boolean;
}

export function estimateWidth(charCount: number, fontSize: number): number {
  return WIDTH_FACTOR * fontSize * charCount;
}

function maxChars(fontSize: number): number {
  // Small epsilon guards against floating point error at exact boundaries.
  return Math.floor(MAX_TEXT_WIDTH_PX / (WIDTH_FACTOR * fontSize) + 1e-9);
}

/** Best layout in at most two lines, minimizing the longer line. */
function bestSplit(text: string): string[] {
  const words = text.split(" ");
  let best: string[] = [text];
  let bestLen = text.length;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const longer = Math.max(a.length, b.length);
    if (longer < bestLen) {
      best = [a, b];
      bestLen = longer;
    }
  }
  return best;
}

function truncate(line: string, limit: number): string {
  if (line.length <= limit) return line;
  return line.slice(0, Math.max(0, limit - 1)).trimEnd() + ELLIPSIS;
}

export function wrapLabel(label: string): WrappedLabel {
  const text = label.replace(/\s+/g, " ").trim();
  const lines = bestSplit(text);
  const longest = Math.max(...lines.map((l) => l.length));

  for (const fontSize of FONT_SIZES) {
    const limit = maxChars(fontSize);
    if (longest <= limit) {
      return { lines, fontSize, width: estimateWidth(longest, fontSize), truncated: false };
    }
  }

  const fontSize = MIN_FONT_SIZE;
  const limit = maxChars(fontSize);
  const cut = lines.map((l) => truncate(l, limit));
  const width = estimateWidth(Math.max(...cut.map((l) => l.length)), fontSize);
  return { lines: cut, fontSize, width, truncated: true };
}
