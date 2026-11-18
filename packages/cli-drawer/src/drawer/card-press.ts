/**
 * Live card press (R12, R7.20, R14.4, R26.3; design "Terminal adapters").
 *
 * A press on a Session_Slot looks up the card on that slot in the watcher
 * snapshot, in the same `fillSlots` order the slots are drawn in.
 *
 * - Empty slot: ignored, the drawer stays open.
 * - Past card (task 9.1): the resume flow opens a new terminal window that
 *   runs `kiro-cli chat --resume-id <id>` in the session folder (R13,
 *   `past-resume.ts`). Without the flow a past card is ignored.
 * - Live card: the card stands for a Session_Group, and the snapshot's live
 *   list holds only Live_CLI_Sessions, so the press always uses the parent and
 *   its Session_TTY, never a Tangent_Child (R7.20).
 *   - Ambiguous_TTY: no focus, the ambiguous notification (R12.2).
 *   - No Session_TTY: no focus, the tab-not-found notification (R12.3).
 *   - Else a fresh `running()`, then `focusTty` in the app whose cached tab
 *     list holds the tty, then the other running app (R12.1, R14.4). No call
 *     goes to an app that is not running (R26.3). `not-found` in every running
 *     app, or no running app, gives the tab-not-found notification (R12.3). A
 *     permission error gives the permission notification and tries no other
 *     app.
 *   - Whatever the result, the drawer stays open (owner decision 2026-11-16,
 *     replaces R12.4); the press never calls `nav.close()`.
 *
 * The press sends no keystroke: the flow has no keystroke port (R12.5).
 * Session_Ids reach the logger only at debug; ttys are never logged (R28.3).
 */
import type { DrawerNav, FlowResult } from "@phantomdeck/core";
import { OsaPortError } from "../mac/osascript";
import type { TerminalApp, TerminalPort } from "../mac/terminal-port";
import { fillSlots } from "../model/order";
import { SLOT_KEY_IDS } from "./layout";
import type { CliLog } from "./logging";
import { notifyCli, type CliNotice, type CliNotify } from "./notifications";
import type { PastResumeFlow } from "./past-resume";
import type { CliSnapshot, LiveSession, PastSession } from "./watcher";

const OK: FlowResult = { feedback: "ok" };
const ALERT: FlowResult = { feedback: "alert" };
const IGNORED: FlowResult = { feedback: "ignored" };
const APP_ORDER: readonly TerminalApp[] = ["iterm2", "terminal"];

export interface CardPressDeps {
  /** The watcher snapshot the slots are drawn from. */
  snapshot: () => CliSnapshot;
  terminal: Pick<TerminalPort, "running" | "focusTty">;
  notify: CliNotify;
  log: CliLog;
  /** Past card resume (task 9.1). */
  resume?: PastResumeFlow;
}

export interface CardPressFlow {
  /** Handle a press on a Session_Slot key. Any other key is ignored. */
  press(keyId: string, nav: DrawerNav): Promise<FlowResult>;
}

/** Apps to try: the cached app first if it runs, then the other running app. */
export function focusOrder(cached: TerminalApp | null, running: ReadonlySet<TerminalApp>): TerminalApp[] {
  const order = cached === null ? APP_ORDER : [cached, ...APP_ORDER.filter((a) => a !== cached)];
  return order.filter((app) => running.has(app));
}

export function createCardPressFlow(deps: CardPressDeps): CardPressFlow {
  const { log } = deps;
  const slotIndex = new Map(SLOT_KEY_IDS.map((id, i) => [id, i]));
  let busy = false;

  const fail = async (notice: CliNotice): Promise<FlowResult> => {
    await notifyCli(deps.notify, notice);
    return ALERT;
  };

  async function focus(session: LiveSession): Promise<FlowResult> {
    if (session.ambiguous) {
      log.info("cli card press: ambiguous tty, no focus");
      return fail({ kind: "ambiguousTty" });
    }
    const tty = session.tty;
    if (tty === null) {
      log.info("cli card press: session has no tty, no focus");
      return fail({ kind: "tabNotFound" });
    }
    const apps = focusOrder(session.app, await deps.terminal.running());
    for (const app of apps) {
      try {
        if ((await deps.terminal.focusTty(app, tty)) === "focused") {
          log.info(`cli card press: tab focused in ${app}`);
          log.debug("cli card press: focused", { sessionId: session.sessionId });
          return OK;
        }
      } catch (error) {
        if (error instanceof OsaPortError && error.failure.kind === "permission") {
          const f = error.failure;
          log.warn(`cli card press: ${f.permission} permission missing for ${f.app}`);
          return fail({ kind: "permission", permission: f.permission, app: f.app });
        }
        log.warn(`cli card press: focus failed in ${app}`);
      }
    }
    log.info("cli card press: tab not found");
    return fail({ kind: "tabNotFound" });
  }

  return {
    async press(keyId, _nav) {
      const i = slotIndex.get(keyId);
      if (i === undefined || busy) return IGNORED;
      const snapshot = deps.snapshot();
      const card = fillSlots<LiveSession | PastSession>([...snapshot.live, ...snapshot.past])[i] ?? null;
      if (card === null) return IGNORED;
      if (card.state === "past" && deps.resume === undefined) return IGNORED;
      busy = true;
      try {
        if (card.state === "past") return await deps.resume!.press(card);
        return await focus(card);
      } catch {
        log.warn("cli card press: unexpected failure");
        return ALERT;
      } finally {
        busy = false;
      }
    },
  };
}
