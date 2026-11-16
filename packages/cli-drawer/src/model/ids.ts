import { isValidSessionId } from "@phantomdeck/core";

/**
 * Session_Id check for every lease name, session directory name and id the
 * CLI package puts into a path, a script argument or a command line (R27.7).
 * Same pattern as core `isValidSessionId` (core R6.9).
 */
export function isSessionId(id: unknown): id is string {
  return isValidSessionId(id);
}

/** Model_Id pattern (design constants, R17.4): no spaces, quotes or control characters. */
const MODEL_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;

/** Pattern check only. Catalogue membership is checked by `toModelId` (R17.4). */
export function isModelId(id: unknown): id is string {
  return typeof id === "string" && MODEL_ID_PATTERN.test(id);
}
