/**
 * Pure reference POSIX word splitter (test only), for the round trip of
 * `shellQuote` (Property 18) and the new-window commands (Property 19).
 *
 * It models only what those commands may contain:
 * - blanks (space, tab, newline) outside quotes separate words;
 * - `'...'` is literal up to the next `'`;
 * - outside quotes, `\` makes the next character literal;
 * - the unquoted word `&&` is returned as the word `&&`.
 *
 * Anything a real shell would treat specially outside quotes (`$`, backtick,
 * `"`, `;`, `|`, `&`, `<`, `>`, `(`, `)`, `*`, `?`, `[`, `{`, `}`, `#`, `~`,
 * `!`), an unterminated `'`, a trailing `\` and a `\`-newline line
 * continuation all throw, so a quoting gap cannot pass silently.
 */
const BLANKS = new Set([" ", "\t", "\n"]);
const SPECIAL = new Set(["$", "`", '"', ";", "|", "&", "<", ">", "(", ")", "*", "?", "[", "{", "}", "#", "~", "!"]);

export function splitPosixWords(command: string): string[] {
  const chars = Array.from(command);
  const words: string[] = [];
  let word = "";
  let inWord = false;
  let i = 0;
  const flush = (): void => {
    if (inWord) words.push(word);
    word = "";
    inWord = false;
  };
  while (i < chars.length) {
    const ch = chars[i]!;
    if (BLANKS.has(ch)) {
      flush();
      i += 1;
      continue;
    }
    if (ch === "'") {
      const end = chars.indexOf("'", i + 1);
      if (end === -1) throw new Error("unterminated single quote");
      word += chars.slice(i + 1, end).join("");
      inWord = true;
      i = end + 1;
      continue;
    }
    if (ch === "\\") {
      const next = chars[i + 1];
      if (next === undefined) throw new Error("trailing backslash");
      if (next === "\n") throw new Error("backslash-newline line continuation");
      word += next;
      inWord = true;
      i += 2;
      continue;
    }
    if (ch === "&" && !inWord && chars[i + 1] === "&") {
      const after = chars[i + 2];
      if (after === undefined || BLANKS.has(after)) {
        words.push("&&");
        i += 2;
        continue;
      }
    }
    if (SPECIAL.has(ch)) throw new Error(`unquoted special character ${JSON.stringify(ch)}`);
    word += ch;
    inWord = true;
    i += 1;
  }
  flush();
  return words;
}
