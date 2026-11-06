export const CORE_VERSION = "0.0.0";
export type { Logger } from "./logger";
export { createSilentLogger } from "./logger";
export * from "./layout/types";
export { LAYOUT } from "./layout/deck-layout";
export { validateLayout, assertValidLayout } from "./layout/validate";
export type { LayoutProblem, ValidateOptions } from "./layout/validate";
