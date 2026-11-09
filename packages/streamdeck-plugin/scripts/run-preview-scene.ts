import { parsePreviewArgs, runPreview } from "./preview-scene";

async function main(): Promise<void> {
  // The mood name and the options are validated before anything else happens.
  const args = parsePreviewArgs(process.argv.slice(2));
  const result = await runPreview(args);
  process.stdout.write(`${args.mood}: ${result.positions} positions (${result.distinctFrames} distinct frames)\n`);
  process.stdout.write(`${result.videoPath}\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
