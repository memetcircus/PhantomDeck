import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { MacAutomation } from "../src/mac-automation";
import {
  PASTEBOARD_SPIKE_CASES,
  parsePasteboardSpikeArgs,
  pasteboardSpikeUsage,
  runPasteboardSpike,
  type PasteboardSpikeCase,
} from "./pasteboard-spike";

function isCase(value: string): value is PasteboardSpikeCase {
  return (PASTEBOARD_SPIKE_CASES as readonly string[]).includes(value);
}

async function main(argv: readonly string[]): Promise<number> {
  const parsed = parsePasteboardSpikeArgs(argv);
  if (parsed.help) {
    stdout.write(`${pasteboardSpikeUsage()}\n`);
    return 0;
  }
  if (parsed.error !== undefined) {
    stdout.write(`${parsed.error}\n${pasteboardSpikeUsage()}\n`);
    return 2;
  }

  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const selected = parsed.testCase ?? (await rl.question(
      `Select a case (${PASTEBOARD_SPIKE_CASES.join(" / ")}): `,
    )).trim();
    if (!isCase(selected)) {
      stdout.write(`Please choose one of: ${PASTEBOARD_SPIKE_CASES.join(", ")}\n`);
      return 2;
    }

    await runPasteboardSpike({
      automation: new MacAutomation(),
      testCase: selected,
      confirm: async (message) => {
        await rl.question(`${message}\nPress Enter to continue. `);
      },
    });
    stdout.write("Pasteboard spike complete. Clipboard contents were not printed.\n");
    return 0;
  } finally {
    rl.close();
  }
}

main(process.argv.slice(2)).catch(() => {
  // Keep clipboard data and automation diagnostics out of terminal output.
  stdout.write("Pasteboard spike failed; the clipboard restore was attempted.\n");
  process.exitCode = 1;
});
