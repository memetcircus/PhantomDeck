/** Validates a Git remote and returns a safe HTTPS repository URL, or undefined. */
export interface OriginValidator {
  validate(raw: string): string | undefined;
}
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\u0000-\u0020\u007f-\u009f\\]/;
/**
 * Pure check, no network access. Accepts only `https:` with a host, a non-empty
 * path, no credentials, query or fragment. Removes one trailing `.git`.
 */
export function validateOrigin(raw: string): string | undefined {
  // Only the final newline is trimmed; any other whitespace is unsafe.
  const text = raw.endsWith("\n") ? raw.slice(0, -1).replace(/\r$/, "") : raw;
  if (text === "" || UNSAFE_CHARS.test(text)) return undefined;
  // WHATWG URL repairs "https:///x" into host "x"; require a literal authority.
  if (!/^https:\/\/[^/]/i.test(text)) return undefined;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.hostname === "") return undefined;
  if (url.username !== "" || url.password !== "") return undefined;
  if (url.search !== "" || url.hash !== "" || text.includes("?") || text.includes("#")) return undefined;
  let path = url.pathname;
  if (path.endsWith(".git")) path = path.slice(0, -".git".length);
  path = path.replace(/\/+$/, "");
  if (path === "" || path === "/") return undefined;
  return `https://${url.host}${path}`;
}
export const defaultOriginValidator: OriginValidator = { validate: validateOrigin };
