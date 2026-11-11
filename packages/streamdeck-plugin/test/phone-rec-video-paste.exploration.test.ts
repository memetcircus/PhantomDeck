import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { phoneRecNotification } from "@phantomdeck/core";

const APPROVED_NOTIFICATION =
  "Open Shortcuts and run ‘PhantomDeck Record’. Record a short clip, then stop recording. To set up the Shortcut, hold Phone Rec for 1 second to show the QR code.";
const bundlePath = join(
  process.cwd(),
  "packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin/bin/plugin.js",
);

describe("Phone Rec runtime exploration", () => {
  it("source uses the approved startup instruction without network diagnostics", () => {
    const notification = phoneRecNotification(
      "phantom-mac",
      ["192.168.1.44"],
      9959,
      "/upload/exploration-token",
      "http://192.168.1.44:9959/upload/exploration-token",
    );

    expect(notification.message).toBe(APPROVED_NOTIFICATION);
    expect(notification.message).not.toContain("Host:");
    expect(notification.message).not.toContain("LAN IPv4:");
    expect(notification.message).not.toContain("Upload URL:");
    expect(notification.message).not.toContain("phantom-mac");
    expect(notification.message).not.toContain("192.168.1.44");
    expect(notification.message).not.toContain("9959");
    expect(notification.message).not.toContain("exploration-token");
  });

  it("committed runtime bundle contains no stale startup diagnostics", () => {
    const bundle = readFileSync(bundlePath, "utf8");

    expect(bundle.includes(APPROVED_NOTIFICATION)).toBe(true);
    expect(bundle.includes("Host:")).toBe(false);
    expect(bundle.includes("LAN IPv4:")).toBe(false);
    expect(bundle.includes("Upload URL:")).toBe(false);
  });
});
