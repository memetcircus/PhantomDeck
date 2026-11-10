import { withClipboard, type AutomationPort } from "@phantomdeck/core";

export const PASTEBOARD_SPIKE_CASES = ["image", "file", "rich-text"] as const;
export type PasteboardSpikeCase = (typeof PASTEBOARD_SPIKE_CASES)[number];

const TEST_PAYLOADS: Record<PasteboardSpikeCase, string> = {
  image: "PhantomDeck pasteboard spike image overwrite",
  file: "PhantomDeck pasteboard spike file overwrite",
  "rich-text": "PhantomDeck pasteboard spike rich-text overwrite",
};

const CASE_LABELS: Record<PasteboardSpikeCase, string> = {
  image: "an image",
  file: "a Finder file reference",
  "rich-text": "rich text",
};

export interface PasteboardSpikeOptions {
  automation: Pick<AutomationPort, "pasteboard">;
  testCase: PasteboardSpikeCase;
  confirm: (message: string) => Promise<void>;
}

export interface ParsedPasteboardSpikeArgs {
  testCase?: PasteboardSpikeCase;
  help: boolean;
  error?: string;
}

function isPasteboardSpikeCase(value: string): value is PasteboardSpikeCase {
  return (PASTEBOARD_SPIKE_CASES as readonly string[]).includes(value);
}

export function parsePasteboardSpikeArgs(argv: readonly string[]): ParsedPasteboardSpikeArgs {
  if (argv.includes("--help") || argv.includes("-h")) return { help: true };

  let testCase: PasteboardSpikeCase | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const argument = argv[i];
    if (argument !== "--case") {
      return { help: false, error: `unknown argument: ${argument ?? ""}` };
    }
    if (testCase !== undefined) return { help: false, error: "--case may be provided once" };
    const value = argv[i + 1];
    if (value === undefined || !isPasteboardSpikeCase(value)) {
      return {
        help: false,
        error: `--case must be one of: ${PASTEBOARD_SPIKE_CASES.join(", ")}`,
      };
    }
    testCase = value;
    i += 1;
  }
  return { testCase, help: false };
}

/**
 * Runs one manual case without reading or printing clipboard contents.
 * The original pasteboard is restored by withClipboard even when the overwrite
 * or the owner's confirmation fails.
 */
export async function runPasteboardSpike(options: PasteboardSpikeOptions): Promise<void> {
  const label = CASE_LABELS[options.testCase];
  await options.confirm(
    `Copy ${label} to the macOS clipboard, then press Enter to snapshot it.`,
  );

  await withClipboard(options.automation, async () => {
    await options.automation.pasteboard.writeText(TEST_PAYLOADS[options.testCase]);
    await options.confirm(
      "The clipboard now contains a temporary test payload. Press Enter to restore the original.",
    );
  });

  await options.confirm(
    `The original ${label} was restored. Paste it somewhere to confirm it is intact, then press Enter to finish.`,
  );
}

export function pasteboardSpikeUsage(): string {
  return [
    "Usage: npm run pasteboard:spike -w packages/streamdeck-plugin -- [--case image|file|rich-text]",
    "",
    "With no --case, the command prompts for image, file, or rich text.",
    "The command never prints clipboard contents and restores the original clipboard in a finally path.",
  ].join("\n");
}
