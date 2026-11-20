import { describe, expect, it } from "vitest";
import {
  BLINK_FILLS,
  BLINK_TICKS,
  CARD_NAME_FALLBACK,
  STRIP_FRAMES,
  STRIP_STEP_PX,
  STRIP_WIDTH,
  WORKING_LABEL,
  WAITING_LABEL,
  STATUS_FONT_SIZE,
  WAITING_FONT_SIZE,
  STATUS_Y,
  NAME_Y,
  CREW_NAME_Y,
  CREW_STRIP_Y,
  LIVE_BG,
  PAST_BG,
  IDLE_LABEL,
  NAME_FONT_SIZE,
  buildCardFrames,
  cardName,
  createCardRenderer,
  nameFits,
  stripLayer,
  STOPPED_LABEL,
  stoppedSvg,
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
    const [svg] = buildCardFrames(idle(`<&">`), FRAME_URI).frames;
    expect(svg).toContain("&lt;&amp;&quot;&gt;");
    expect(svg).not.toContain("<a&");
  });
  it("escapes a markup title on the static and the marquee path", () => {
    for (const title of [`<script>&"'`, `<script>alert(1)</script>&"' ${"x".repeat(40)}`]) {
      for (const svg of buildCardFrames(idle(title), FRAME_URI).frames) {
        expect(svg).not.toContain("<script");
        expect(svg).not.toMatch(/<\/script/);
      }
    }
    const all = buildCardFrames(idle(`<script>&"'`), FRAME_URI).frames.join("");
    for (const entity of ["&lt;", "&gt;", "&amp;", "&quot;", "&apos;"]) expect(all).toContain(entity);
  });

  it("draws the neon outline without a frame URI", () => {
    const [svg] = buildCardFrames(idle("Deck"), undefined).frames;
    expect(svg).not.toContain("<image");
    expect(svg).toContain('stroke="#b84dff"');
  });
});

/** The strip rects `[x, width]` of a card frame (y 80, between the name and the status line). */
const strips = (svg: string): [number, number][] =>
  [...svg.matchAll(/<rect x="([\d.]+)" y="80" width="([\d.]+)" height="6"/g)].map((m) => [Number(m[1]), Number(m[2])]);

/** Common rules of every card frame (Stats rendering rules). */
function expectStatsRules(svg: string): void {
  expect(svg).not.toContain("<tspan");
  expect(svg).not.toContain("clip-path");
  expect(svg.indexOf(`href="${FRAME_URI}"`)).toBeGreaterThan(Math.max(svg.lastIndexOf("</text>"), svg.lastIndexOf("<rect")));
  expect(svg.endsWith("</svg>")).toBe(true);
}

describe("waiting card blink (R10.4)", () => {
  it("alternates the two orange-red fills every 5 ticks, under the name and the frame", () => {
    const r = createCardRenderer({ frameUri: () => FRAME_URI });
    const spec: CardSpec = { name: "Deck", state: "waiting" };
    const fill = (t: number) => r.frame(spec, t).match(/<rect x="0" y="0" width="144" height="144" fill="(#[0-9a-f]+)"/)![1];
    const seq = Array.from({ length: 20 }, (_, t) => fill(t));
    expect(seq).toEqual(Array.from({ length: 20 }, (_, t) => BLINK_FILLS[Math.floor(t / BLINK_TICKS) % 2]));
    expect(r.frames(spec).animated).toBe(true);
    expect(new Set(r.frames(spec).frames).size).toBe(2);
    for (let t = 0; t < 10; t++) {
      const svg = r.frame(spec, t);
      expectStatsRules(svg);
      expect(svg.indexOf("<rect x=\"0\" y=\"0\" width=\"144\"")).toBeLessThan(svg.indexOf("<text"));
      expect(texts(svg).map((x) => x.body)).toEqual(["Deck", WAITING_LABEL]);
    }
  });

  it("a wide waiting name keeps scrolling and the blink stays on its 5-tick phase", () => {
    const r = createCardRenderer({ frameUri: () => FRAME_URI });
    const spec: CardSpec = { name: LONG, state: "waiting" };
    const { frames } = r.frames(spec);
    expect(frames.length % (2 * BLINK_TICKS)).toBe(0);
    for (let t = 0; t < frames.length * 2; t++) {
      expect(r.frame(spec, t)).toContain(`fill="${BLINK_FILLS[Math.floor(t / BLINK_TICKS) % 2]}"`);
    }
  });
});

describe("waiting card label", () => {
  it("shows a static APPROVE? label, only on waiting cards, inside x 24..120, on every blink frame", () => {
    const r = createCardRenderer({ frameUri: () => FRAME_URI });
    expect(WAITING_LABEL).toBe("APPROVE?");
    expect(0.58 * WAITING_FONT_SIZE * WAITING_LABEL.length).toBeLessThanOrEqual(96);
    expect(0.58 * (WAITING_FONT_SIZE + 1) * WAITING_LABEL.length).toBeGreaterThan(96);
    for (let t = 0; t < 20; t++) {
      const svg = r.frame({ name: "Deck", state: "waiting" }, t);
      expect(svg.match(/>APPROVE\?</g)).toHaveLength(1);
      const label = texts(svg).find((x) => x.body === WAITING_LABEL)!;
      expect(label).toMatchObject({ x: 72, anchor: "middle", size: WAITING_FONT_SIZE });
      expect(svg).toContain(`fill="${BLINK_FILLS[Math.floor(t / BLINK_TICKS) % 2]}"`);
    }
    for (const state of ["idle", "working", "past"] as const) {
      expect(r.frame({ name: "Deck", state }, 0)).not.toContain("APPROVE");
    }
  });
});
describe("working card strip (R10.5)", () => {
  it("shows a static WORKING label and a strip moving 4 px per tick that wraps inside x 24..120", () => {
    const r = createCardRenderer({ frameUri: () => FRAME_URI });
    const spec: CardSpec = { name: "Deck", state: "working" };
    expect(STRIP_FRAMES).toBe(24);
    expect(r.frames(spec).frames).toHaveLength(STRIP_FRAMES);
    for (let t = 0; t < STRIP_FRAMES * 2; t++) {
      const svg = r.frame(spec, t);
      expectStatsRules(svg);
      expect(texts(svg).map((x) => x.body)).toEqual(["Deck", WORKING_LABEL]);
      const rects = strips(svg);
      expect(rects.reduce((a, [, w]) => a + w, 0)).toBe(STRIP_WIDTH);
      for (const [x, w] of rects) {
        expect(x).toBeGreaterThanOrEqual(24);
        expect(x + w).toBeLessThanOrEqual(120);
      }
      expect(rects[0]![0]).toBe(24 + ((t * STRIP_STEP_PX) % 96));
    }
    // Wraps: past the right edge the rest of the bar reappears at x 24, and the pass repeats.
    expect(strips(r.frame(spec, 20))).toEqual([[104, 16], [24, 20]]);
    expect(r.frame(spec, STRIP_FRAMES)).toBe(r.frame(spec, 0));
    expect(stripLayer(STRIP_FRAMES)).toBe(stripLayer(0));
  });

  it("a wide working name keeps the strip on its per-tick phase", () => {
    const r = createCardRenderer({ frameUri: () => FRAME_URI });
    const spec: CardSpec = { name: LONG, state: "working" };
    const { frames } = r.frames(spec);
    expect(frames.length % STRIP_FRAMES).toBe(0);
    for (let t = 0; t < frames.length + 30; t++) expect(strips(r.frame(spec, t))[0]![0]).toBe(24 + ((t * 4) % 96));
  });

  it("idle and past cards have no strip and no blink", () => {
    for (const state of ["idle", "past"] as const) {
      const svg = buildCardFrames({ name: "Deck", state }, FRAME_URI).frames[0]!;
      expect(strips(svg)).toEqual([]);
      expect(svg).not.toContain(BLINK_FILLS[0]);
    }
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
    for (const state of ["idle", "working", "waiting", "past"] as const) {
      const spec: CardSpec = { name: cardName(session.title, session.folder), state };
      for (let tick = 0; tick < 40; tick++) {
        const svg = r.frame(spec, tick);
        expect(svg).not.toContain("SECRET");
        expect(svg).not.toContain("hello");
        expect(svg).not.toContain("proj");
        if (state !== "waiting") expect(svg).not.toContain("APPROVE");
      }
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

describe("Stopped_Flash frames (R32.10)", () => {
  it("white with a red STOPPED, then red with a white STOPPED, under the bone frame, label inside x 24..120", () => {
    const [white, red] = [stoppedSvg(0, FRAME_URI), stoppedSvg(1, FRAME_URI)];
    for (const [svg, fill, text] of [
      [white, "#ffffff", "#c00000"],
      [red, "#c00000", "#ffffff"],
    ] as const) {
      expect(svg.startsWith("<svg ")).toBe(true);
      expect(svg).toContain('width="144" height="144" viewBox="0 0 144 144"');
      expect(svg.endsWith("</svg>")).toBe(true);
      expect(svg).toContain(`<rect x="0" y="0" width="144" height="144" fill="${fill}"/>`);
      expect(svg).toContain(`fill="${text}">${STOPPED_LABEL}</text>`);
      expect(svg.indexOf(`href="${FRAME_URI}"`)).toBeGreaterThan(svg.lastIndexOf("</text>"));
      expect(svg).not.toContain("<tspan");
      expect(svg).not.toContain("clip-path");
      const lines = texts(svg);
      expect(lines).toHaveLength(1);
      expect(lines[0]!.body).toBe("STOPPED");
      const half = (0.58 * lines[0]!.size * STOPPED_LABEL.length) / 2;
      expect(lines[0]!.x - half).toBeGreaterThanOrEqual(24);
      expect(lines[0]!.x + half).toBeLessThanOrEqual(120);
    }
    expect(stoppedSvg(2, FRAME_URI)).toBe(white);
  });

  it("the renderer caches both frames and reads the frame URI once per frame", () => {
    let reads = 0;
    const r = createCardRenderer({
      frameUri: () => {
        reads++;
        return FRAME_URI;
      },
    });
    const a = r.stoppedFrame(0);
    expect(r.stoppedFrame(0)).toBe(a);
    expect(r.stoppedFrame(1)).not.toBe(a);
    expect(r.stoppedFrame(3)).toBe(r.stoppedFrame(1));
    expect(reads).toBe(2);
  });
});

describe("past card frames (R10.7, R11)", () => {
  const past = (name: string, badge: string): CardSpec => ({ name, state: "past", badge });
  it("is a valid 144x144 SVG with the name, the badge, a dim layer and the bone frame last", () => {
    for (const badge of ["now", "5m", "2h", "3d", "1w"]) {
      const frames = buildCardFrames(past("Deck", badge), FRAME_URI).frames;
      expect(frames).toHaveLength(1);
      const svg = frames[0]!;
      expect(svg.startsWith("<svg ")).toBe(true);
      expect(svg).toContain('width="144" height="144" viewBox="0 0 144 144"');
      expect(svg.endsWith("</svg>")).toBe(true);
      expect(svg.indexOf(`href="${FRAME_URI}"`)).toBeGreaterThan(svg.lastIndexOf("</text>"));
      expect(svg).not.toContain("<tspan");
      expect(svg).not.toContain("clip-path");
      expect(svg).toContain('fill="#000000" fill-opacity="0.45"');
      const lines = texts(svg).map((t) => t.body);
      expect(lines).toEqual(["Deck", badge]);
      expect(svg).not.toContain(WORKING_LABEL);
      expect(svg).not.toContain(`>${IDLE_LABEL}<`);
      // Pure bold white text, inside x 24 to 120 for the centered lines.
      expect(svg.match(/<text [^>]*>/g)!.every((t) => t.includes('fill="#ffffff"') && t.includes('font-weight="bold"'))).toBe(true);
    }
  });
  it("is cached per badge, so a new age builds a new frame", () => {
    const r = createCardRenderer({ frameUri: () => FRAME_URI });
    expect(r.frame(past("a", "2h"), 0)).toContain(">2h<");
    expect(r.frame(past("a", "3h"), 0)).toContain(">3h<");
    expect(r.frames(past("a", "2h"))).toBe(r.frames(past("a", "2h")));
  });
  it("a wide name scrolls on a past card too", () => {
    expect(buildCardFrames(past(LONG, "1w"), FRAME_URI).animated).toBe(true);
  });
});

describe("card sizes, positions and backgrounds", () => {
  const ys = (svg: string) => [...svg.matchAll(/<text x="[\d.-]+" y="([\d.]+)"[^>]*font-size="(\d+)"/g)].map((m) => ({ y: Number(m[1]), size: Number(m[2]) }));
  it("name is 28 px and the status line is bigger and lower, inside the inner area y 21..125", () => {
    expect(NAME_FONT_SIZE).toBe(28);
    expect(STATUS_FONT_SIZE).toBeGreaterThanOrEqual(22);
    for (const state of ["idle", "working", "waiting", "past"] as const) {
      const [name, status] = ys(buildCardFrames({ name: "Deck", state, badge: "1h" }, FRAME_URI).frames[0]!);
      expect(name).toEqual({ y: NAME_Y, size: 28 });
      expect(status!.y).toBe(STATUS_Y);
      expect(status!.size).toBe(state === "waiting" ? WAITING_FONT_SIZE : STATUS_FONT_SIZE);
      expect(status!.y).toBeLessThanOrEqual(125);
      expect(name!.y - 28 * 0.75).toBeGreaterThanOrEqual(21);
      expect(status!.y - status!.size * 0.75).toBeGreaterThan(name!.y);
    }
  });
  it("the working strip does not overlap the name or the status text", () => {
    const svg = buildCardFrames({ name: "Deck", state: "working" }, FRAME_URI).frames[0]!;
    expect(strips(svg).length).toBeGreaterThan(0);
    expect(80).toBeGreaterThan(NAME_Y + 28 * 0.25);
    expect(86).toBeLessThan(STATUS_Y - STATUS_FONT_SIZE * 0.75);
  });
  it("live and past cards have different backgrounds", () => {
    const live = buildCardFrames({ name: "Deck", state: "idle" }, FRAME_URI).frames[0]!;
    const past = buildCardFrames({ name: "Deck", state: "past", badge: "1h" }, FRAME_URI).frames[0]!;
    const top = (svg: string) => svg.match(/id="cbg"[^>]*><stop offset="0" stop-color="(#\w+)"/)![1];
    expect(top(live)).toBe(LIVE_BG[0]);
    expect(top(past)).toBe(PAST_BG[0]);
    expect(LIVE_BG).not.toEqual(PAST_BG);
  });
});
describe("optional dateBadge and bg (Crew cards)", () => {
  it("leaves CLI card output byte-identical when neither is set", async () => {
    const { createHash } = await import("node:crypto");
    const h = createHash("sha256");
    for (const state of ["idle", "working", "waiting", "past"] as const) {
      for (const name of ["short", "a very long session title that scrolls"]) {
        const spec: CardSpec = { name, state, ...(state === "past" ? { badge: "2h" } : {}) };
        for (const f of buildCardFrames(spec, FRAME_URI).frames) h.update(f);
      }
    }
    // Hash of the frames before the optional fields existed.
    expect(h.digest("hex")).toBe("efde7bd5affcdcc8ab5d7e8f22956512cc69028dc62945e3123228f644c27f9f");
  });

  it("draws the date line and the gradient, and keys the cache on them", () => {
    const bg = ["#0f5a4f", "#04201b"] as const;
    const spec: CardSpec = { name: "task", state: "working", dateBadge: "Nov 7", bg };
    for (const f of buildCardFrames(spec, FRAME_URI).frames) {
      expect(f).toContain(">Nov 7</text>");
      expect(f).toContain('stop-color="#0f5a4f"');
    }
    const r = createCardRenderer({ frameUri: () => FRAME_URI });
    expect(r.frames(spec)).not.toBe(r.frames({ name: "task", state: "working" }));
    expect(r.frames(spec)).toBe(r.frames({ ...spec }));
  });
  it("centres the name between the date badge and the status text, for static and scrolling names", () => {
    for (const name of ["task", "a very long session title that scrolls"]) {
      const spec: CardSpec = { name, state: "working", dateBadge: "Nov 7" };
      const frames = buildCardFrames(spec, FRAME_URI).frames;
      expect(frames.some((f) => f.includes(`y="${CREW_NAME_Y}.0"`))).toBe(true);
      for (const f of frames) expect(f).not.toContain(`y="${NAME_Y}.0"`);
    }
    expect(CREW_NAME_Y).toBe(80);
    const gapAbove = CREW_NAME_Y - 28 * 0.72 - 40;
    const gapBelow = STATUS_Y - STATUS_FONT_SIZE * 0.72 - CREW_NAME_Y;
    expect(Math.abs(gapAbove - gapBelow)).toBeLessThanOrEqual(3);
    expect(CREW_STRIP_Y).toBeGreaterThan(CREW_NAME_Y);
    expect(CREW_STRIP_Y + 6).toBeLessThan(STATUS_Y - STATUS_FONT_SIZE * 0.75);
  });
});
