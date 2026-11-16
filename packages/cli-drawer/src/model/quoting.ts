/**
 * The only two quoting helpers of the CLI package (R27.3, R27.5).
 * Pure functions, no I/O.
 */

/**
 * POSIX single-quote form of `s`: one shell word equal to `s` (R27.5, R27.6).
 * Each `'` inside `s` becomes `'\''` (close, escaped quote, reopen).
 * A NUL character cannot be passed through any shell; callers refuse such
 * values before quoting (folder validation refuses control characters).
 */
export function shellQuote(s: string): string {
  return "'" + s.replaceAll("'", "'\\''") + "'";
}

/**
 * AppleScript string literal for `s`, delimiters included (R27.3, R27.4).
 * `\` and `"` are escaped; linefeed, carriage return and tab use the
 * AppleScript escapes `\n`, `\r` and `\t`, so the literal stays on one line.
 * Every other character, non-ASCII included, is copied unchanged.
 */
export function appleScriptLiteral(s: string): string {
  let out = '"';
  for (const ch of s) {
    switch (ch) {
      case "\\":
        out += "\\\\";
        break;
      case '"':
        out += '\\"';
        break;
      case "\n":
        out += "\\n";
        break;
      case "\r":
        out += "\\r";
        break;
      case "\t":
        out += "\\t";
        break;
      default:
        out += ch;
    }
  }
  return out + '"';
}
