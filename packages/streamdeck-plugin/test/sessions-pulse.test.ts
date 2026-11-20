import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ACTION_IDS, DrawerRegistry, LAYOUT, type JumpResult, type OpenerSurface } from "@phantomdeck/core";
import { createSessionsApproval, installSessionsPulse } from "../src/sessions-pulse";
const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
function surface() {
  const log: string[] = [];
  const s: OpenerSurface = {
    isLive: () => true,
    play: () => log.push("play"),
    stop: () => log.push("stop"),
  };
  return { s, log };
}
function press(results: JumpResult[]) {
  const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
  const src = createSessionsApproval();
  const log: string[] = [];
  let release: (() => void) | undefined;
  installSessionsPulse({
    registry,
    source: src,
    frames: () => ["f0"],
    jump: {
      run: (ids) => {
        log.push(`jump:${ids.join(",")}`);
        return new Promise((resolve) => {
          release = () => resolve(results.shift()!);
        });
      },
    },
    openDrawer: () => log.push(`open:${registry.contribution("sessions")!.onOpenerPress!()}`),
    alert: () => log.push("alert"),
    logger: { info: (m: string) => log.push(m) },
  });
  return { src, log, hook: registry.contribution("sessions")!.onOpenerPress!, finish: async () => { release!(); await new Promise((r) => setTimeout(r, 0)); } };
}
describe("sessions opener press", () => {
  it("opens the drawer as before while nothing waits", () => {
    const { hook, log } = press([]);
    expect(hook()).toBe("default");
    expect(log).toEqual([]);
  });
  it("jumps while a session waits and keeps the deck where it is on success", async () => {
    const { src, hook, log, finish } = press([{ status: "jumped" }]);
    src.set(["sess_a", "sess_b"]);
    expect(hook()).toBe("handled");
    await finish();
    expect(log).toEqual(["jump:sess_a,sess_b"]);
  });
  it("opens the drawer and alerts on a fallback, logging only the reason", async () => {
    const { src, hook, log, finish } = press([{ status: "fallback", reason: "no-tab" }]);
    src.set(["sess_a"]);
    expect(hook()).toBe("handled");
    await finish();
    expect(log).toEqual(["jump:sess_a", "sessions jump fallback reason=no-tab", "open:default", "alert"]);
  });
  it("ignores a second press during a jump", async () => {
    const { src, hook, log, finish } = press([{ status: "jumped" }, { status: "busy" }]);
    src.set(["sess_a"]);
    hook();
    hook();
    await finish();
    expect(log.filter((l) => l.startsWith("jump"))).toHaveLength(2);
  });
});
describe("sessions approval source", () => {
  it("reports waiting changes only, keeps the ids newest first", () => {
    const src = createSessionsApproval();
    const changes: boolean[] = [];
    src.subscribe((c) => changes.push(c.waitingChanged));
    src.set(["a", "b"]);
    src.set(["b", "a"]);
    src.set([]);
    expect(changes).toEqual([true, false, true]);
    src.set(["c"]);
    expect(src.ids()).toEqual(["c"]);
    expect(src.snapshot().waiting).toBe(true);
  });
});
describe("installSessionsPulse", () => {
  const frames = () => ["f0", "f1"];
  it("contributes the sessions drawer with its shipped page and pulses the opener while an approval waits", () => {
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    const src = createSessionsApproval();
    installSessionsPulse({ registry, source: src, frames, jump: { run: async () => ({ status: "busy" }) }, openDrawer: () => {}, alert: () => {}, logger: { info: () => {} } });
    const c = registry.contribution("sessions")!;
    expect(c.page).toEqual(LAYOUT.drawers.sessions);
    const { s, log } = surface();
    c.onOpenerShow!(s);
    expect(log).toEqual([]);
    src.set(["sess_a"]);
    expect(log).toEqual(["play"]);
    src.set([]);
    expect(log).toEqual(["play", "stop"]);
    src.set(["sess_a"]);
    c.onOpenerHide!();
    src.set([]);
    expect(log).toEqual(["play", "stop", "play"]);
  });
  it("plays at once when the opener appears while an approval already waits", () => {
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    const src = createSessionsApproval();
    installSessionsPulse({ registry, source: src, frames, jump: { run: async () => ({ status: "busy" }) }, openDrawer: () => {}, alert: () => {}, logger: { info: () => {} } });
    src.set(["sess_a"]);
    const { s, log } = surface();
    registry.contribution("sessions")!.onOpenerShow!(s);
    expect(log).toEqual(["play"]);
  });
});
