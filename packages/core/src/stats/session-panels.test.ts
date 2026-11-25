import { describe, expect, it } from "vitest";
import { createSessionPanelsReader, parseSessionPanels } from "./focus-signal";

const value = JSON.stringify({
  "sessionPanels.entries": [
    { id: "sess_a", title: "x", location: "sidebar", source: "s" },
    { id: "../bad", title: "x", location: "sidebar", source: "s" },
    { id: "sess_b", title: "y", location: "editor", source: "s" },
  ],
  "sessionPanels.focused": "sess_a",
});

describe("parseSessionPanels", () => {
  it("reads flat keys and drops invalid ids", () => {
    expect(parseSessionPanels(value)).toEqual({
      focused: "sess_a",
      entries: [
        { id: "sess_a", location: "sidebar" },
        { id: "sess_b", location: "editor" },
      ],
    });
  });
  it("returns null for bad json or a missing list", () => {
    expect(parseSessionPanels("nope")).toBeNull();
    expect(parseSessionPanels("{}")).toBeNull();
  });
});

describe("createSessionPanelsReader", () => {
  it("lists readable workspaces and skips failing ones", async () => {
    const root = "/s";
    const fs = {
      listDir: () => ["w1", "w2"],
      stat: () => ({ mtimeMs: 1, size: 1 }),
      readText: () => JSON.stringify({ folder: "file:///p" }),
    };
    const exec = async (_f: string, args: readonly string[]) => {
      if (args.includes("/s/w2/state.vscdb")) throw new Error("busy");
      return value;
    };
    const reader = createSessionPanelsReader({ fs, exec, storageRoot: root });
    const list = await reader.list();
    expect(list.map((s) => s.workspace)).toEqual(["/s/w1/state.vscdb"]);
    expect(list.map((s) => s.folder)).toEqual(["/p"]);
    expect(await reader.read("/elsewhere/state.vscdb")).toBeNull();
  });
});
