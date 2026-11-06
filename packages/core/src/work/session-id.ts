const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/** True only for strings that are safe to use as a single path segment. */
export function isValidSessionId(id: unknown): id is string {
  return typeof id === "string" && SESSION_ID_PATTERN.test(id);
}

/**
 * Directory names a session may live under: the id as given and the
 * `sess_`-prefixed form. Duplicates are removed.
 */
export function candidateDirNames(id: string): string[] {
  const prefixed = `sess_${id}`;
  return prefixed === id ? [id] : [id, prefixed];
}
