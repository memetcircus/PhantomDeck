import { describe, expect, it } from "vitest";
import { createKeyImageResolver } from "../src/images/key-image.js";
import { emptyTileSvg, placeholderSvg, unavailableSvg } from "../src/images/placeholder.js";
import { action, back, empty, stat } from "../src/layout/types.js";

const svgUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

function setup() {
  const reads: string[] = [];
  const imageFor = createKeyImageResolver({
    keysDir: "keys",
    readFile: (p) => {
      reads.push(p);
      if (p.endsWith("missing.png")) throw new Error("ENOENT");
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
    expect(reads).toEqual([]);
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
    expect(reads).toEqual([]);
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
});
