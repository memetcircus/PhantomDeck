export type PhoneRecFailureStage =
  | "extraction"
  | "focus"
  | "file-reference"
  | "paste"
  | "delay";

const SAFE_ERROR_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

function safeErrorName(error: unknown): string {
  if (!(error instanceof Error) || !SAFE_ERROR_NAME.test(error.name)) return "UnknownError";
  return error.name;
}

/** A safe, stage-specific failure from an accepted Phone Rec video handoff. */
export class PhoneRecProcessingError extends Error {
  readonly stage: PhoneRecFailureStage;
  readonly selectedFrameCount: number;
  readonly causeName: string;

  constructor(stage: PhoneRecFailureStage, selectedFrameCount: number, cause: unknown) {
    const count = Math.max(0, Math.trunc(selectedFrameCount));
    const causeName = safeErrorName(cause);
    super(`Phone Rec ${stage} failed: ${causeName}; selected frames: ${count}`);
    this.name = "PhoneRecProcessingError";
    this.stage = stage;
    this.selectedFrameCount = count;
    this.causeName = causeName;
  }
}
