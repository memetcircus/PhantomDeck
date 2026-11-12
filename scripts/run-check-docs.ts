import { checkDocs } from "./check-docs";

const violations = checkDocs();
for (const v of violations) {
  process.stdout.write(`${v.file}:${v.line} [${v.rule}] ${v.message}\n`);
}
if (violations.length === 0) {
  process.stdout.write("check-docs: README.md and docs/ pass\n");
}
process.exitCode = violations.length === 0 ? 0 : 1;
