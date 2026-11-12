import type { AutomationPort, PasteboardSnapshot, ProcessResult, TempDir } from "../../src/automation/port";
import type { ResolvedMediaExecutables } from "../../src/automation/executable-resolver";
import type { Shortcut } from "../../src/automation/shortcut";

export interface FakeCall {
  method: string;
  args: unknown[];
}

export interface FakeAutomationOptions {
  kiroRunning?: boolean;
  kiroFrontmost?: boolean;
  clipboardText?: string;
  selectedText?: string;
  regionResult?: "captured" | "cancelled";
  screenRecordMode?: "quick" | "long" | "cancelled";
  audioInput?: boolean;
  frames?: string[];
}

/** In-memory AutomationPort. Records every call in order in `calls`. */
export class FakeAutomation implements AutomationPort {
  readonly calls: FakeCall[] = [];
  kiroRunning: boolean;
  kiroFrontmost: boolean;
  clipboardText: string;
  selectedText: string | undefined;
  clipboardFiles: string[] = [];
  regionResult: "captured" | "cancelled";
  screenRecordMode: "quick" | "long" | "cancelled";
  audioInput: boolean;
  frames: string[];
  readonly tempDirs: { path: string; disposed: boolean }[] = [];

  constructor(opts: FakeAutomationOptions = {}) {
    this.kiroRunning = opts.kiroRunning ?? true;
    this.kiroFrontmost = opts.kiroFrontmost ?? true;
    this.clipboardText = opts.clipboardText ?? "";
    this.selectedText = opts.selectedText;
    this.regionResult = opts.regionResult ?? "captured";
    this.screenRecordMode = opts.screenRecordMode ?? "quick";
    this.audioInput = opts.audioInput ?? true;
    this.frames = opts.frames ?? [];
  }

  private record(method: string, ...args: unknown[]): void {
    this.calls.push({ method, args });
  }

  get methodNames(): string[] {
    return this.calls.map((c) => c.method);
  }

  /** Results by `file`; default is exit 0 with empty stdout. */
  processResults = new Map<string, ProcessResult>();
  async runProcess(file: string, args: readonly string[]): Promise<ProcessResult> {
    this.record("runProcess", file, [...args]);
    return this.processResults.get(file) ?? { exitCode: 0, stdout: "" };
  }
  async hasAudioInput(): Promise<boolean> {
    this.record("hasAudioInput");
    return this.audioInput;
  }
  async pressShortcut(s: Shortcut): Promise<void> {
    this.record("pressShortcut", s);
    if (s.key === "c" && s.modifiers.length === 1 && s.modifiers[0] === "cmd" && this.selectedText !== undefined) {
      this.clipboardText = this.selectedText;
      this.clipboardFiles = [];
    }
  }
  async activateKiro(): Promise<"ok" | "not-running"> {
    this.record("activateKiro");
    return this.kiroRunning ? "ok" : "not-running";
  }
  async isKiroFrontmost(): Promise<boolean> {
    this.record("isKiroFrontmost");
    return this.kiroFrontmost;
  }

  readonly pasteboard = {
    snapshot: async (): Promise<PasteboardSnapshot> => {
      this.record("pasteboard.snapshot");
      return {
        kind: "pasteboard-snapshot",
        data: { text: this.clipboardText, files: [...this.clipboardFiles] },
      };
    },
    restore: async (s: PasteboardSnapshot): Promise<void> => {
      this.record("pasteboard.restore", s);
      const d = s.data as { text: string; files: string[] };
      this.clipboardText = d.text;
      this.clipboardFiles = [...d.files];
    },
    writeText: async (text: string): Promise<void> => {
      this.record("pasteboard.writeText", text);
      this.clipboardText = text;
      this.clipboardFiles = [];
    },
    readText: async (): Promise<string> => {
      this.record("pasteboard.readText");
      return this.clipboardText;
    },
    writeFileRefs: async (paths: string[]): Promise<void> => {
      this.record("pasteboard.writeFileRefs", paths);
      this.clipboardFiles = [...paths];
      this.clipboardText = "";
    },
  };

  async notify(title: string, message: string): Promise<void> {
    this.record("notify", title, message);
  }
  async captureRegion(outputPath: string): Promise<string | "cancelled"> {
    this.record("captureRegion", outputPath);
    return this.regionResult === "cancelled" ? "cancelled" : outputPath;
  }
  async chooseScreenRecordMode(): Promise<"quick" | "long" | "cancelled"> {
    this.record("chooseScreenRecordMode");
    return this.screenRecordMode;
  }
  async captureFrame(destPath: string): Promise<void> {
    this.record("captureFrame", destPath);
  }
  async toJpeg(src: string, dest: string, maxWidth: number, quality: number): Promise<void> {
    this.record("toJpeg", src, dest, maxWidth, quality);
  }
  async extractFrames(video: string, destDir: string, _executables?: ResolvedMediaExecutables): Promise<string[]> {
    this.record("extractFrames", video, destDir);
    return [...this.frames];
  }
  async tempDir(): Promise<TempDir> {
    this.record("tempDir");
    const entry = { path: `/fake/tmp/${this.tempDirs.length}`, disposed: false };
    this.tempDirs.push(entry);
    return {
      path: entry.path,
      dispose: async () => {
        this.record("tempDir.dispose", entry.path);
        entry.disposed = true;
      },
    };
  }
  async delay(ms: number): Promise<void> {
    this.record("delay", ms);
  }
}
