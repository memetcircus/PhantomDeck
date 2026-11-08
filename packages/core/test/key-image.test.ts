import { describe, expect, it } from "vitest";
import { createKeyImageResolver } from "../src/images/key-image.js";
import { emptyTileSvg, placeholderSvg, keyTileFileName, unavailableSvg } from "../src/images/placeholder.js";
import { action, back, empty, stat } from "../src/layout/types.js";

const svgUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

/** `tiles` lists pre-rendered tile files that exist; every other `tile-*` file is missing (SVG fallback). */
function setup(tiles: string[] = []) {
  const reads: string[] = [];
  const imageFor = createKeyImageResolver({
    keysDir: "keys",
    readFile: (p) => {
      reads.push(p);
      if (p.endsWith("missing.png")) throw new Error("ENOENT");
      const name = p.slice(p.lastIndexOf("/") + 1);
      if (name.startsWith("tile-") && !tiles.includes(name)) throw new Error("ENOENT");
      return new Uint8Array([1, 2, 3]);
    },
  });
  return { reads, imageFor };
}

describe("key image resolver", () => {
  it("returns the art data URI and a cleared title", () => {
    const { imageFor } = setup();
    const r = imageFor(action("home.go", "Go!", "go", { art: "go" }), true);
    expect(r.image).toBe(`data:image/png;base64,${Buffer.from([1, 2, 3]).toString("base64")}`);
    expect(r.title).toBe("");
  });

  it("reads each art file once", () => {
    const { imageFor, reads } = setup();
    const k = action("home.go", "Go!", "go", { art: "go" });
    imageFor(k, true);
    imageFor(k, true);
    imageFor({ ...k, id: "other" }, true);
    expect(reads).toEqual(["keys/go.png"]);
  });

  it("returns a placeholder for an art-less key", () => {
    const { imageFor, reads } = setup();
    expect(imageFor(action("a", "Hello", "go"), true).image).toBe(svgUri(placeholderSvg("Hello")));
    expect(reads).toEqual(["keys/tile-placeholder-hello.png"]); // not found, so the SVG fallback is used
  });

  it("falls back to the placeholder when the art file is missing", () => {
    const { imageFor } = setup();
    expect(imageFor(action("a", "Hi", "go", { art: "missing" }), true).image).toBe(svgUri(placeholderSvg("Hi")));
  });

  it("returns the dimmed variant for an unavailable key", () => {
    const { imageFor, reads } = setup();
    const r = imageFor(action("a", "Later", "go", { art: "go", phase: 2 }), false);
    expect(r.image).toBe(svgUri(unavailableSvg("Later")));
    expect(r.title).toBe("");
    expect(reads).toEqual(["keys/tile-unavailable-art-go.png"]); // the dimmed icon tile, never the normal art file
  });

  it("returns the empty tile for an empty key", () => {
    const { imageFor } = setup();
    expect(imageFor(empty("x"), true).image).toBe(svgUri(emptyTileSvg()));
  });

  it("returns a gauge placeholder for stat keys", () => {
    const { imageFor } = setup();
    const r = imageFor(stat("s", "Context", "stats.context"), true);
    expect(r.image).toBe(svgUri(placeholderSvg("Context")));
    expect(r.title).toBe("");
  });

  it("BACK uses the back art", () => {
    const { imageFor, reads } = setup();
    imageFor(back("git"), true);
    expect(reads).toEqual(["keys/back.png"]);
  });

  it("uses the pre-rendered PNG tile when it exists, because the app does not draw SVG text", () => {
    const k = action("a", "Kiro Ops", "go");
    const { imageFor } = setup([
      keyTileFileName("placeholder", "Kiro Ops"),
      keyTileFileName("unavailable", "Kiro Ops"),
      keyTileFileName("empty", ""),
    ]);
    const png = `data:image/png;base64,${Buffer.from([1, 2, 3]).toString("base64")}`;
    expect(imageFor(k, true).image).toBe(png);
    expect(imageFor(k, false).image).toBe(png);
    expect(imageFor(empty("x"), true).image).toBe(png);
  });

  it("reads each pre-rendered tile once and keeps the SVG fallback for missing ones", () => {
    const name = keyTileFileName("placeholder", "Git");
    const { imageFor, reads } = setup([name]);
    const k = action("home.git", "Git", "go");
    imageFor(k, true);
    imageFor(k, true);
    expect(reads.filter((r) => r.endsWith(name))).toHaveLength(1);
    expect(imageFor(action("b", "Other", "go"), true).image).toBe(svgUri(placeholderSvg("Other")));
  });
});

describe("keyTileFileName", () => {
  it("is stable, lowercase and path-safe", () => {
    expect(keyTileFileName("placeholder", "Kiro Ops")).toBe("tile-placeholder-kiro-ops.png");
    expect(keyTileFileName("unavailable", "Don't Code Yet")).toBe("tile-unavailable-don-t-code-yet.png");
    expect(keyTileFileName("placeholder", "../../x")).toBe("tile-placeholder-x.png");
    expect(keyTileFileName("empty", "ignored")).toBe("tile-empty.png");
  });
});

describe("keyTileFileName with art", () => {
  it("names a dimmed key with art after the art, so a label-only key with the same label does not clash", () => {
    expect(keyTileFileName("unavailable", "Kiro CLI", "kiro_cli")).toBe("tile-unavailable-art-kiro-cli.png");
    expect(keyTileFileName("unavailable", "Kiro CLI")).toBe("tile-unavailable-kiro-cli.png");
    expect(keyTileFileName("placeholder", "Kiro CLI", "kiro_cli")).toBe("tile-placeholder-kiro-cli.png");
  });
});
