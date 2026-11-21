import commonjs from "@rollup/plugin-commonjs";
import json from "@rollup/plugin-json";
import nodeResolve from "@rollup/plugin-node-resolve";
import { copyFileSync, mkdirSync } from "node:fs";
import typescript from "@rollup/plugin-typescript";

const sdPlugin = "com.phantomdeck.deck.sdPlugin";

export default {
  input: "src/plugin.ts",
  output: { file: `${sdPlugin}/bin/plugin.js`, format: "esm", sourcemap: true },
  plugins: [
    {
      // Ship the hook template inside the plugin folder (single source: ./hooks).
      name: "copy-hook-template",
      writeBundle() {
        mkdirSync(`${sdPlugin}/hooks`, { recursive: true });
        copyFileSync("hooks/phantomdeck-hooks.json", `${sdPlugin}/hooks/phantomdeck-hooks.json`);
      },
    },
    nodeResolve({ browser: false, exportConditions: ["node"], preferBuiltins: true, extensions: [".ts", ".js"] }),
    commonjs(),
    json(),
    typescript({
      // The bundle includes packages/core/src, which this tsconfig lists next to src.
      tsconfig: "./tsconfig.build.json",
      filterRoot: "..",
      include: ["*/src/**/*.ts"],
      noEmit: false,
      declaration: false,
      outDir: `${sdPlugin}/bin`,
    }),
  ],
};
