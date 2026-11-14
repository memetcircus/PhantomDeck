/**
 * A stand-in for the future `phantomdeck-cli` package (R27.4). It lives outside
 * `packages/core/src` and uses only the public core entry point, so it shows
 * that the stub can be replaced without touching a core file.
 */
import { action, back, empty } from "../../src/index";
import type { DrawerRegistry, KeyDef, Page } from "../../src/index";

export const CONTRIBUTED_KEY_ID = "kiro-cli.contributed";

/** BACK, one live key at (0,1), and explicit empties for the rest. */
export function contributedCliPage(): Page {
  const page: KeyDef[] = [back("kiro-cli"), action(CONTRIBUTED_KEY_ID, "Contributed", "go")];
  while (page.length < 15) page.push(empty(`kiro-cli.contributed-empty-${page.length}`));
  return page;
}

/** Called before the store starts, like the plugin would call it at start-up. */
export function contributeCliDrawer(registry: DrawerRegistry, page: Page = contributedCliPage()): void {
  registry.contribute("kiro-cli", page);
}
