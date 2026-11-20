import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ACTION_IDS, DrawerRegistry, LAYOUT, type OpenerSurface } from "@phantomdeck/core";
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
    installSessionsPulse({ registry, source: src, frames });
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
    installSessionsPulse({ registry, source: src, frames });
    src.set(["sess_a"]);
    const { s, log } = surface();
    registry.contribution("sessions")!.onOpenerShow!(s);
    expect(log).toEqual(["play"]);
  });
});
