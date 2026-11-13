import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { phoneRecNotification } from "@phantomdeck/core";

const APPROVED_NOTIFICATION =
  "Open Shortcuts and run “PhantomDeck Record”. Record a short clip, then stop recording. To set up the Shortcut, hold Phone Rec for 1 second to show the QR code.";
const bundlePath = join(
  process.cwd(),
  "packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin/bin/plugin.js",
);
const sourceMapPath = `${bundlePath}.map`;

function phoneRecNotificationImplementation(bundle: string): string {
  const start = bundle.indexOf("function phoneRecNotification(");
  const end = bundle.indexOf("async function yieldOnce()", start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return bundle.slice(start, end);
}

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

  // The bundle is build output and not tracked; this check runs only after `npm run build`.
  it.skipIf(!existsSync(bundlePath) || !existsSync(sourceMapPath))("built runtime bundle and source map preserve the corrected Phone Rec implementation", () => {
    const bundle = readFileSync(bundlePath, "utf8");
    const notificationImplementation = phoneRecNotificationImplementation(bundle);
    const sourceMap = JSON.parse(readFileSync(sourceMapPath, "utf8")) as {
      sourcesContent?: string[];
    };
    const phoneRecSource = sourceMap.sourcesContent?.find((source) =>
      source.includes("function phoneRecNotification"),
    );

    expect(notificationImplementation).toContain(APPROVED_NOTIFICATION);
    expect(notificationImplementation).not.toContain("Host:");
    expect(notificationImplementation).not.toContain("LAN IPv4:");
    expect(notificationImplementation).not.toContain("Upload URL:");

    expect(phoneRecSource).toBeDefined();
    expect(phoneRecSource).toContain(APPROVED_NOTIFICATION);
    expect(phoneRecSource).toContain("await pasteSelectedFrame(automation, path, paths.length, pasteDelayMs)");
    expect(phoneRecSource).toContain("resolver.resolve(\"ffprobe\")");
    expect(phoneRecSource).toContain("resolver.resolve(\"ffmpeg\")");

    expect(bundle).toContain("resolver.resolve(\"ffprobe\")");
    expect(bundle).toContain("resolver.resolve(\"ffmpeg\")");
    expect(bundle).toContain("await pasteSelectedFrame(automation, path, paths.length, pasteDelayMs);");
    expect(bundle).toContain("new PhoneRecProcessingError(\"extraction\", 1, new Error(\"No media frames were produced\"))");
  });
});
