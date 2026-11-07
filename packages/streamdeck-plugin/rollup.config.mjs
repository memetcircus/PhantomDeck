import nodeResolve from "@rollup/plugin-node-resolve";
import typescript from "@rollup/plugin-typescript";

export default {
  input: "src/plugin.ts",
  output: { file: "dist/plugin.js", format: "esm", sourcemap: true },
  plugins: [
    nodeResolve({ extensions: [".ts", ".js"] }),
    typescript({
      tsconfig: "./tsconfig.json",
      include: ["src/**/*.ts", "../core/src/**/*.ts"],
      noEmit: false, declaration: false, outDir: "dist" }),
  ],
};
