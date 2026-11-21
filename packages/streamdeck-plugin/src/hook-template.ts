/** Pure parts of the Kiro hook install, shared by the npm script and the plugin start. */
export const HOOK_FILE_NAME = "phantomdeck-hooks.json";
export const HOOK_NAME_PREFIX = "phantomdeck-";
export const PORT_PLACEHOLDER = "__PORT__";

/** True when the text is JSON whose `hooks` array has only names starting with `phantomdeck-`. */
export function isOwnedHookFile(text: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return false;
  }
  if (typeof parsed !== "object" || parsed === null) return false;
  const hooks = (parsed as { hooks?: unknown }).hooks;
  if (!Array.isArray(hooks) || hooks.length === 0) return false;
  return hooks.every((h) => {
    const name = (h as { name?: unknown } | null)?.name;
    return typeof name === "string" && name.startsWith(HOOK_NAME_PREFIX);
  });
}

/** Replaces every `__PORT__` in the template text. */
export function renderTemplate(template: string, port: number): string {
  return template.split(PORT_PLACEHOLDER).join(String(port));
}
