import { describe, expect, it } from "vitest";
import {
  CARD_NAME_FALLBACK,
  IDLE_LABEL,
  NAME_FONT_SIZE,
  buildCardFrames,
  cardName,
  createCardRenderer,
  nameFits,
} from "../src/drawer/card-renderer";
import type { CardSpec } from "../src/drawer/card-renderer";

const FRAME_URI = "data:image/png;base64,AAAA";
const LONG = "refactor the hook server and the watcher";

/** Every `<text>` element with its x, anchor and content. */
function texts(svg: string): { x: number; anchor: string; size: number; body: string }[] {
  return [...svg.matchAll(/<text x="([\d.-]+)" y="[\d.]+"[^>]*text-anchor="(\w+)" font-size="(\d+)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({
    x: Number(m[1]),
    anchor: m[2]!,
    size: Number(m[3]),
    body: m[4]!,
  }));
}

describe("cardName (R10.2)", () => {
  it("uses the trimmed title first", () => {
    expect(cardName("  my   session ", "/Users/x/proj")).toBe("my session");
  });
  it("falls back to the folder base name, then CLI", () => {
    expect(cardName("", "/Users/x/proj/")).toBe("proj");
    expect(cardName(null, "/Users/x/my app")).toBe("my app");
    expect(cardName("   ", null)).toBe(CARD_NAME_FALLBACK);
    expect(cardName(null, "/")).toBe(CARD_NAME_FALLBACK);
    expect(cardName(undefined, "  ")).toBe("CLI");
  });
});

describe("idle card frames (R10.1, R10.3, R10.6)", () => {
  const idle = (name: string): CardSpec => ({ name, state: "idle" });

  it("is a valid 144x144 SVG with the bone frame drawn last", () => {
    for (const svg of buildCardFrames(idle("PhantomDeck"), FRAME_URI).frames) {
      expect(svg.startsWith("<svg ")).toBe(true);
      expect(svg).toContain('width="144" height="144" viewBox="0 0 144 144"');
      expect(svg.endsWith("</svg>")).toBe(true);
      const image = svg.indexOf(`href="${FRAME_URI}"`);
      expect(image).toBeGreaterThan(svg.lastIndexOf("</text>"));
      expect(svg).not.toContain("<tspan");
      expect(svg).not.toContain("clip-path");
      expect(svg).not.toMatch(/stroke="#fff|paint-order|filter=/);
    }
  });

  it("draws the name and the idle label as white text lines", () => {
    const [svg] = buildCardFrames(idle("Deck"), FRAME_URI).frames;
    const bodies = texts(svg!).map((t) => t.body);
    expect(bodies).toEqual(["Deck", IDLE_LABEL]);
    expect(svg).toContain('fill="#ffffff"');
    expect(svg).toContain('font-family="system-ui, -apple-system, sans-serif"');
  });

  it("a short name is one static frame", () => {
    expect(nameFits("Phant")).toBe(true);
    expect(nameFits("PhantomDeck")).toBe(false);
    const f = buildCardFrames(idle("Phant"), FRAME_URI);
    expect(f.animated).toBe(false);
    expect(f.frames).toHaveLength(1);
  });

  it("only a wide name scrolls, and every frame keeps its text inside the window", () => {
    expect(nameFits(LONG)).toBe(false);
    const f = buildCardFrames(idle(LONG), FRAME_URI);
    expect(f.animated).toBe(true);
    expect(new Set(f.frames).size).toBeGreaterThan(1);
    const charW = 0.58 * NAME_FONT_SIZE;
    for (const svg of f.frames) {
      for (const t of texts(svg).filter((t) => t.size === NAME_FONT_SIZE)) {
        expect(t.anchor).toBe("start");
        expect(t.x).toBeGreaterThanOrEqual(24);
        expect(t.x + t.body.length * charW).toBeLessThanOrEqual(120 + 1e-6);
      }
      expect(texts(svg).at(-1)!.body).toBe(IDLE_LABEL);
    }
  });

  it("escapes the label text", () => {
    const [svg] = buildCardFrames(idle(`<a&"'>`), FRAME_URI).frames;
    expect(svg).toContain("&lt;a&amp;&quot;&apos;&gt;");
    expect(svg).not.toContain("<a&");
  });

  it("draws the neon outline without a frame URI", () => {
    const [svg] = buildCardFrames(idle("Deck"), undefined).frames;
    expect(svg).not.toContain("<image");
    expect(svg).toContain('stroke="#b84dff"');
  });
});

describe("no message text in any image (R10.9)", () => {
  it("a card built from session facts shows only the name and the status", () => {
    const session = {
      title: "fix bug",
      folder: "/Users/x/proj",
      prompt: "SECRET PROMPT",
      lastMessage: "assistant said hello",
    };
    const r = createCardRenderer({ frameUri: () => FRAME_URI });
    const spec: CardSpec = { name: cardName(session.title, session.folder), state: "idle" };
    for (let tick = 0; tick < 40; tick++) {
      const svg = r.frame(spec, tick);
      expect(svg).not.toContain("SECRET");
      expect(svg).not.toContain("hello");
      expect(svg).not.toContain("proj");
    }
  });
});

describe("createCardRenderer cache", () => {
  it("caches frames per (name, state) and reads the frame URI once per card", () => {
    let reads = 0;
    const r = createCardRenderer({
      frameUri: () => {
        reads++;
        return FRAME_URI;
      },
    });
    const spec: CardSpec = { name: LONG, state: "idle" };
    const a = r.frames(spec);
    expect(r.frames({ ...spec })).toBe(a);
    expect(reads).toBe(1);
    expect(r.frames({ name: "other", state: "idle" })).not.toBe(a);
  });

  it("frame(tick) cycles through the name offsets", () => {
    const r = createCardRenderer({ frameUri: () => FRAME_URI });
    const spec: CardSpec = { name: LONG, state: "idle" };
    const { frames } = r.frames(spec);
    expect(r.frame(spec, 0)).toBe(frames[0]);
    expect(r.frame(spec, frames.length + 3)).toBe(frames[3]);
    expect(r.frame(spec, -1)).toBe(frames[0]);
    const short: CardSpec = { name: "Deck", state: "idle" };
    expect(r.frame(short, 17)).toBe(r.frame(short, 0));
  });
});
