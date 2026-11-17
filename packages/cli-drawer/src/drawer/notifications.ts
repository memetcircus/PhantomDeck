/**
 * Fixed notification texts of the Kiro CLI drawer (design: "Notifications").
 *
 * Every text is a constant or is built only from the fixed permission kind and
 * app names below, so a notification never carries a session title, folder,
 * Session_Id, stderr text or argument (R28.2, R28.3).
 */

/** Title of every Kiro CLI notification. */
export const CLI_NOTIFY_TITLE = "Kiro CLI";

/** The fixed messages, one per case of the design table. */
export const CLI_MESSAGES = {
  noSession: "No Kiro CLI session found.",
  tabNotFound: "Could not find the terminal tab. Supported: iTerm2 and Terminal.app.",
  ambiguousTty: "Two Kiro CLI sessions share this tab. Nothing was sent.",
  guardFailed: "Kiro CLI tab is not in front. Nothing was sent.",
  sessionEnded: "That Kiro CLI session has ended. Nothing was sent.",
  folderInvalid: "The session folder is missing or invalid.",
  kiroCliMissing: "kiro-cli was not found.",
  modelsFailed: "Could not load the Kiro CLI model list.",
  noTerminal: "No supported terminal found. Supported: iTerm2 and Terminal.app.",
  dictationPending: "Send or clear the dictated text first.",
} as const;

export type CliMessageId = keyof typeof CLI_MESSAGES;

/** The macOS permission a failing script needed. */
export type CliPermission = "accessibility" | "automation";

/** The apps a CLI drawer script addresses. */
export type CliPermissionApp = "System Events" | "iTerm2" | "Terminal.app";

const PERMISSION_LABEL: Readonly<Record<CliPermission, string>> = {
  accessibility: "Accessibility",
  automation: "Automation",
};

const PERMISSION_APPS: ReadonlySet<string> = new Set<CliPermissionApp>(["System Events", "iTerm2", "Terminal.app"]);

/**
 * `PhantomDeck needs <Accessibility | Automation> permission for <app>.`
 * An unknown kind or app (only possible through a cast) falls back to the
 * fixed Accessibility and System Events text, so no outside value reaches it.
 */
export function permissionMessage(permission: CliPermission, app: CliPermissionApp): string {
  const label = PERMISSION_LABEL[permission] ?? PERMISSION_LABEL.accessibility;
  const target = PERMISSION_APPS.has(app) ? app : "System Events";
  return `PhantomDeck needs ${label} permission for ${target}.`;
}

/** One notification case. */
export type CliNotice =
  | { readonly kind: CliMessageId }
  | { readonly kind: "permission"; readonly permission: CliPermission; readonly app: CliPermissionApp };

/** The message text for a notice. */
export function noticeText(notice: CliNotice): string {
  if (notice.kind === "permission") return permissionMessage(notice.permission, notice.app);
  return CLI_MESSAGES[notice.kind];
}

/** Core `AutomationPort.notify` shape. */
export type CliNotify = (title: string, message: string) => Promise<void>;

/** Show a notice with the `Kiro CLI` title. A failing notify is swallowed. */
export async function notifyCli(notify: CliNotify, notice: CliNotice): Promise<void> {
  try {
    await notify(CLI_NOTIFY_TITLE, noticeText(notice));
  } catch {
    // A notification is best effort; the key feedback still shows.
  }
}
