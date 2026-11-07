import { checkPngBlank } from "./blank.ts";
import { buildOutputPath } from "./paths.ts";
import { selectMainWindow, type WindowInfo } from "./window.ts";

/** Process name used by the OS window list for the Stream Deck app. */
export const WINDOW_OWNER = "Stream Deck";
/** Application name used to bring the app to the front. */
export const APP_NAME = "Elgato Stream Deck";

export const PERMISSION_HINT =
  "Check System Settings > Privacy & Security > Screen & System Audio Recording " +
  "and allow Kiro, then restart Kiro.";

/** Everything that touches the OS. Tests replace this with a fake. */
export interface OsPort {
  activateApp(appName: string): Promise<void>;
  listWindows(): Promise<WindowInfo[]>;
  /** Create the capture directory if needed and verify it is safe to use. */
  ensureShotDir(dir: string): Promise<void>;
  /** Capture exactly one window to `outPath`. Rejects when the capture fails. */
  captureWindow(windowId: number, outPath: string): Promise<void>;
  readFile(path: string): Promise<Buffer>;
  /** Short random lowercase hex string. */
  randomSuffix(): string;
  now(): Date;
  /** Wait for the window to come to the front. */
  sleep(ms: number): Promise<void>;
}

export type CaptureResult =
  | { ok: true; path: string; png: Buffer; note?: string }
  | { ok: false; error: string };

export async function captureDeck(os: OsPort, shotDir: string): Promise<CaptureResult> {
  try {
    await os.activateApp(APP_NAME);
    await os.sleep(500);
  } catch (e) {
    return { ok: false, error: `Could not bring "${APP_NAME}" to the front: ${msg(e)}` };
  }

  let windows: WindowInfo[];
  try {
    windows = await os.listWindows();
  } catch (e) {
    return { ok: false, error: `Could not list windows: ${msg(e)}` };
  }

  const win = selectMainWindow(windows, WINDOW_OWNER);
  if (win === undefined) {
    return {
      ok: false,
      error:
        `No visible main window of "${WINDOW_OWNER}" found. Is the app running with its ` +
        `window open on this Space? ${PERMISSION_HINT}`,
    };
  }

  const outPath = buildOutputPath(os.now(), os.randomSuffix(), shotDir);
  try {
    await os.ensureShotDir(shotDir);
    await os.captureWindow(win.id, outPath);
  } catch (e) {
    return { ok: false, error: `Window capture failed: ${msg(e)}. ${PERMISSION_HINT}` };
  }

  let png: Buffer;
  try {
    png = await os.readFile(outPath);
  } catch (e) {
    return { ok: false, error: `Capture produced no file: ${msg(e)}. ${PERMISSION_HINT}` };
  }
  if (png.length === 0) {
    return { ok: false, error: `Capture file is empty. ${PERMISSION_HINT}` };
  }

  const blank = checkPngBlank(png);
  if (blank === "blank") {
    return { ok: false, error: `The captured image is blank. ${PERMISSION_HINT}` };
  }
  return {
    ok: true,
    path: outPath,
    png,
    ...(blank === "unknown"
      ? { note: "Could not verify that the image is not blank (unsupported PNG layout)." }
      : {}),
  };
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
