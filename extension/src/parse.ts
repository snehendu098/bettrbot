export const BOT = "bettrbot0";

export const CODE = /^[0-9A-HJKMNP-TV-Z]{4}$/;
// Words after "m y|n|c" up to the caret, stopping at "$" (the amount follows the code).
const COMMAND = new RegExp(`@${BOT}\\s+m\\s+[ync]\\s+([^$\\n]*?)\\s*$`, "i");

/**
 * Given compose text up to the caret, returns the words to search and their [start, end) span
 * (end includes trailing spaces, so replacing the span with "CODE " leaves one space).
 */
export function parseCommand(before: string): { words: string; start: number; end: number } | null {
  const m = COMMAND.exec(before);
  if (!m) return null;
  const words = m[1];
  if (words.length < 2 || CODE.test(words)) return null;
  const start = before.trimEnd().length - words.length;
  return { words, start, end: before.length };
}
