import swc from "@rollup/plugin-swc";
import { withFilter } from "vite";
import { defineConfig } from "vitest/config";
export default defineConfig({
  // Vite 8 (Oxc) does not lower standard decorators, which the Stream Deck SDK's @action uses.
  // SWC lowers them, only in files that contain a decorator.
  plugins: [
    withFilter(
      swc({
        swc: {
          jsc: {
            parser: { syntax: "typescript", decorators: true },
            transform: { decoratorVersion: "2022-03" },
            target: "es2022",
          },
        },
      }),
      { transform: { code: "@action" } },
    ),
  ],
  test: {
    include: [
      "packages/*/test/**/*.test.ts",
      "packages/*/src/**/*.test.ts",
      "tools/*/test/**/*.test.ts",
      "scripts/**/*.test.ts",
    ],
    environment: "node",
  },
});
