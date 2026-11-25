import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { createSessionJump, type PanelState } from "./session-jump";
import type { Shortcut } from "../automation/shortcut";

const NEXT = "cmd+opt+right";
const PREV = "cmd+opt+left";
const name = (s: Shortcut): string => [...s.modifiers, s.key].join("+");
const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `sess_${i}`);

interface Options {
  /** Extra workspaces, as listed. */
  others?: PanelState[];
  /** Presses the mock ignores (focus does not move). */
  ignore?: boolean;
  /** Presses move focus to the wrong entry. */
  wrong?: boolean;
  frontmost?: (pressCount: number) => boolean;
  /** The chat input has no focus at the start, so a tab key goes to the editor until the chat focus step runs. */
  chatFocused?: boolean;
  /** The press with this 0-based index is lost (focus does not move for it). */
  dropPress?: number;
  /** Folder of the Kiro window in front at the start. */
  frontFolder?: string;
  /** `raise` leaves the front window unchanged. */
  raiseFails?: boolean;
  /** The workspace has no known folder. */
  noFolder?: boolean;
}

function setup(entryIds: string[], focusedIndex: number, opts: Options = {}) {
  const log: string[] = [];
  const ws: PanelState = {
    workspace: "w1",
    ...(opts.noFolder ? {} : { folder: "/p/one" }),
    focused: entryIds[focusedIndex] ?? null,
    entries: entryIds.map((id) => ({ id, location: "sidebar" })),
  };
  let clock = 0;
  let presses = 0;
  let frontFolder = opts.frontFolder ?? "/p/one";
  const windowLog: string[] = [];
  const frontAtSend: string[] = [];
  let reads = 0;
  let chatReady = opts.chatFocused ?? true;
  const editorKeys: string[] = [];
  const readsAtPress: number[] = [];
  const jump = createSessionJump({
    panels: {
      list: async () => [ws, ...(opts.others ?? [])],
      read: async (w) => {
        reads += 1;
        return w === "w1" ? { ...ws } : null;
      },
    },
    windows: {
      raise: async (folder) => {
        windowLog.push(`raise:${folder}`);
        if (!opts.raiseFails) frontFolder = folder;
      },
      frontShows: async (folder) => frontFolder === folder,
    },
    focus: {
      ensure: async () => {
        log.push("chatFocus");
        chatReady = true;
        frontAtSend.push(frontFolder);
      },
    },
    automation: {
      isKiroFrontmost: async () => opts.frontmost?.(presses) ?? true,
      pressShortcut: async (s) => {
        const n = name(s);
        log.push(n);
        frontAtSend.push(frontFolder);
        readsAtPress.push(reads);
        const index = presses;
        presses += 1;
        if (!chatReady) {
          editorKeys.push(n);
          return;
        }
        if (opts.ignore || opts.dropPress === index) return;
        const i = ws.entries.findIndex((e) => e.id === ws.focused);
        const step = n === NEXT ? 1 : n === PREV ? -1 : 0;
        const len = ws.entries.length;
        const to = opts.wrong ? (i + 2 * step + len * 2) % len : (i + step + len) % len;
        ws.focused = ws.entries[to]!.id;
      },
    },
    now: () => clock,
    delay: async (ms) => void (clock += ms),
  });
  return { jump, log, ws, windowLog, frontAtSend, readsAtPress, editorKeys };
}

describe("createSessionJump", () => {
  it("only runs chatFocus when the session is already focused", async () => {
    const { jump, log } = setup(ids(4), 2);
    expect(await jump.run(["sess_2"])).toEqual({ status: "focused" });
    expect(log).toEqual(["chatFocus"]);
  });

  it("goes forward with Next Tab", async () => {
    const { jump, log, ws } = setup(ids(6), 1);
    expect(await jump.run(["sess_3"])).toEqual({ status: "jumped" });
    expect(log).toEqual([NEXT, NEXT]);
    expect(ws.focused).toBe("sess_3");
  });

  it("goes backward with Previous Tab", async () => {
    const { jump, log } = setup(ids(6), 4);
    expect(await jump.run(["sess_3"])).toEqual({ status: "jumped" });
    expect(log).toEqual([PREV]);
  });

  it("wraps forward over the last entry", async () => {
    const { jump, log, ws } = setup(ids(5), 4);
    expect(await jump.run(["sess_0"])).toEqual({ status: "jumped" });
    expect(log).toEqual([NEXT]);
    expect(ws.focused).toBe("sess_0");
  });

  it("takes Next Tab on a tie", async () => {
    const { jump, log } = setup(ids(4), 0);
    expect(await jump.run(["sess_2"])).toEqual({ status: "jumped" });
    expect(log).toEqual([NEXT, NEXT]);
  });

  it("corrects once, then stops when the presses keep landing on the wrong tab", async () => {
    const { jump, log } = setup(ids(8), 0, { wrong: true });
    expect(await jump.run(["sess_3"])).toEqual({ status: "fallback", reason: "mismatch" });
    expect(log).toEqual([NEXT, NEXT, PREV]);
  });
  it("stops when no press moves the focus before the timeout", async () => {
    const { jump, log } = setup(ids(5), 0, { ignore: true });
    expect(await jump.run(["sess_2"])).toEqual({ status: "fallback", reason: "timeout" });
    expect(log).toEqual([NEXT, PREV, "chatFocus", NEXT, NEXT]);
  });
  it("sends the rest of the presses before it reads the result, then corrects a dropped press once", async () => {
    const { jump, log, ws, readsAtPress } = setup(ids(8), 0, { dropPress: 1 });
    expect(await jump.run(["sess_3"])).toEqual({ status: "jumped" });
    expect(log).toEqual([NEXT, NEXT, NEXT, NEXT]);
    expect(ws.focused).toBe("sess_3");
    expect(readsAtPress[1]).toBe(readsAtPress[2]);
  });
  it("does not press the chat focus key when the chat already has focus, so no editor selection is attached", async () => {
    const { jump, log, editorKeys } = setup(ids(6), 1);
    expect(await jump.run(["sess_3"])).toEqual({ status: "jumped" });
    expect(log).not.toContain("chatFocus");
    expect(editorKeys).toEqual([]);
  });
  it("undoes the stray key and focuses the chat when the first tab key did not reach it", async () => {
    const { jump, log, ws, editorKeys } = setup(ids(6), 1, { chatFocused: false });
    expect(await jump.run(["sess_3"])).toEqual({ status: "jumped" });
    expect(log).toEqual([NEXT, PREV, "chatFocus", NEXT, NEXT]);
    expect(editorKeys).toEqual([NEXT, PREV]);
    expect(ws.focused).toBe("sess_3");
  });
  it("sends no tab key when Kiro is not frontmost", async () => {
    const { jump, log } = setup(ids(5), 0, { frontmost: () => false });
    expect(await jump.run(["sess_2"])).toEqual({ status: "fallback", reason: "not-frontmost" });
    expect(log).toEqual([]);
  });

  it("stops when Kiro loses the front after a press", async () => {
    const { jump, log } = setup(ids(8), 0, { frontmost: (p) => p < 1 });
    expect(await jump.run(["sess_3"])).toEqual({ status: "fallback", reason: "not-frontmost" });
    expect(log).toEqual([NEXT]);
  });

  it("falls back when no waiting id has a tab", async () => {
    const { jump, log } = setup(ids(3), 0);
    expect(await jump.run(["wf-child"])).toEqual({ status: "fallback", reason: "no-tab" });
    expect(log).toEqual([]);
  });

  it("uses the first waiting id that has a tab", async () => {
    const { jump, log } = setup(ids(3), 0);
    expect(await jump.run(["wf-child", "sess_1"])).toEqual({ status: "jumped" });
    expect(log).toEqual([NEXT]);
  });

  it("falls back when the id is in two workspaces", async () => {
    const other: PanelState = { workspace: "w2", focused: "sess_0", entries: [{ id: "sess_1", location: "sidebar" }, { id: "sess_0", location: "sidebar" }] };
    const { jump, log } = setup(ids(3), 0, { others: [other] });
    expect(await jump.run(["sess_1"])).toEqual({ status: "fallback", reason: "ambiguous" });
    expect(log).toEqual([]);
  });

  it("falls back for an editor-located entry", async () => {
    const { jump, ws, log } = setup(ids(3), 0);
    ws.entries[1] = { id: "sess_1", location: "editor" };
    expect(await jump.run(["sess_1"])).toEqual({ status: "fallback", reason: "no-tab" });
    expect(log).toEqual([]);
  });

  it("ignores a second run during a jump", async () => {
    const { jump } = setup(ids(5), 0);
    const first = jump.run(["sess_2"]);
    expect(await jump.run(["sess_2"])).toEqual({ status: "busy" });
    expect(await first).toEqual({ status: "jumped" });
    expect(await jump.run(["sess_2"])).toEqual({ status: "focused" });
  });

  it("raises the workspace window before the chat focus and every tab key", async () => {
    const { jump, log, windowLog, frontAtSend } = setup(ids(6), 1, { frontFolder: "/p/two" });
    expect(await jump.run(["sess_3"])).toEqual({ status: "jumped" });
    expect(windowLog).toEqual(["raise:/p/one"]);
    expect(log).toEqual([NEXT, NEXT]);
    expect(frontAtSend.every((f) => f === "/p/one")).toBe(true);
  });
  it("raises the window even when the session is already the focused tab", async () => {
    const { jump, log, windowLog } = setup(ids(4), 2, { frontFolder: "/p/two" });
    expect(await jump.run(["sess_2"])).toEqual({ status: "focused" });
    expect(windowLog).toEqual(["raise:/p/one"]);
    expect(log).toEqual(["chatFocus"]);
  });
  it("sends no key at all when the workspace window cannot be brought to the front", async () => {
    const { jump, log } = setup(ids(6), 1, { frontFolder: "/p/two", raiseFails: true });
    expect(await jump.run(["sess_3"])).toEqual({ status: "fallback", reason: "wrong-window" });
    expect(log).toEqual([]);
  });
  it("sends no key when the workspace folder is unknown", async () => {
    const { jump, log, windowLog } = setup(ids(6), 1, { noFolder: true });
    expect(await jump.run(["sess_3"])).toEqual({ status: "fallback", reason: "no-window" });
    expect(windowLog).toEqual([]);
    expect(log).toEqual([]);
  });
  it("property: only chatFocus and tab shortcuts, at most n presses, ends on the target", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 12 }), fc.nat(), fc.nat(), async (n, a, b) => {
        const { jump, log, ws } = setup(ids(n), a % n);
        const target = `sess_${b % n}`;
        const result = await jump.run([target]);
        expect(["jumped", "focused"]).toContain(result.status);
        expect(ws.focused).toBe(target);
        const keys = log.filter((k) => k !== "chatFocus");
        expect(keys.length).toBeLessThanOrEqual(n);
        for (const k of keys) expect([NEXT, PREV]).toContain(k);
        expect(keys.length).toBeLessThanOrEqual(Math.floor(n / 2));
      }),
    );
  });
});
