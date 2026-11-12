import type { Shortcut } from "./shortcut";

/** Opaque copy of every pasteboard item and type. Created and restored only by the port. */
export interface PasteboardSnapshot {
  readonly kind: "pasteboard-snapshot";
  readonly data: unknown;
}

/** A private temporary directory (mkdtemp, mode 0700) that is removed on dispose. */
export interface TempDir {
  readonly path: string;
  dispose(): Promise<void>;
}

export interface Pasteboard {
  /** All items, all types. */
  snapshot(): Promise<PasteboardSnapshot>;
  restore(s: PasteboardSnapshot): Promise<void>;
  /** Via stdin, never in a script. */
  writeText(text: string): Promise<void>;
  readText(): Promise<string>;
  /** NSURL file references. */
  writeFileRefs(paths: string[]): Promise<void>;
}

export type ScreenRecordChoice = "quick" | "long" | "cancelled";

export interface ScreenCapturePort {
  captureRegion(outputPath: string): Promise<string | "cancelled">;
  chooseScreenRecordMode(): Promise<ScreenRecordChoice>;
}

/** Result of a finished child process. A non-zero exit is a result, not an exception. */
export interface ProcessResult {
  readonly exitCode: number;
  readonly stdout: string;
}
export interface AutomationPort extends ScreenCapturePort {
  /** Runs `file` with an argument array. Never a shell. Rejects only when the process cannot be started. */
  runProcess(file: string, args: readonly string[]): Promise<ProcessResult>;
  /** Returns whether macOS reports an available audio input. */
  hasAudioInput(): Promise<boolean>;
  pressShortcut(s: Shortcut): Promise<void>;
  activateKiro(): Promise<"ok" | "not-running">;
  /** Bundle id dev.kiro.desktop. */
  isKiroFrontmost(): Promise<boolean>;
  pasteboard: Pasteboard;
  notify(title: string, message: string): Promise<void>;
  /** ScreenCapturePort. */
  captureRegion(outputPath: string): Promise<string | "cancelled">;
  captureFrame(destPath: string): Promise<void>;
  toJpeg(src: string, dest: string, maxWidth: number, quality: number): Promise<void>;
  extractFrames(video: string, destDir: string): Promise<string[]>;
  /** mkdtemp, 0700, auto-removal. */
  tempDir(): Promise<TempDir>;
  delay(ms: number): Promise<void>;
}
