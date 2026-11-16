/**
 * `FolderPort` (design: "Terminal adapters", R15.1, R15.3, R27.2).
 *
 * Runs the static `CHOOSE_FOLDER` constant with the default location as its
 * only argv item, without a timeout (the user may take any time to choose).
 * A cancel, from the script's JSON or from error -128, is `'cancelled'`.
 * The chosen path is returned as printed; the caller validates it (R15.4).
 */
import type { ExecPort } from "../io/exec";
import { OsaPortError, runOsa } from "./osascript";
import { CHOOSE_FOLDER } from "./scripts";

export interface FolderPort {
  chooseFolder(defaultLocation: string): Promise<string | "cancelled">;
}

export function createFolderPort(deps: { exec: ExecPort }): FolderPort {
  return {
    async chooseFolder(defaultLocation) {
      let out: Record<string, unknown>;
      try {
        out = await runOsa(deps.exec, CHOOSE_FOLDER, [defaultLocation], { addressed: "System Events", timeout: false });
      } catch (error) {
        if (error instanceof OsaPortError && error.failure.kind === "cancelled") return "cancelled";
        throw error;
      }
      if (out.cancelled === true) return "cancelled";
      if (typeof out.path === "string" && out.path.length > 0) return out.path;
      throw new OsaPortError({ kind: "failed" });
    },
  };
}
