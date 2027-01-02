/*
 * How large and how complex a body may be to be read and drawn as Markdown (DV-26). All but the
 * depth is counted in the text, so that nothing costly is handed to the parser; the depth is
 * measured in what the parser read, before anything goes through that by recursion.
 */

const MAX_CHARACTERS = 100_000;
// The parser goes back or copies through all it has read for each closing mark, so its time grows
// with these marks times each other, and times the lines between them. A code span, an escape or a
// tag costs as a closing mark does.
export const MAX_LINES = 2_000;
const MAX_INLINE_MARKS = 3_000;
// A picture around pictures copies everything inside it once more, so it costs far more than a link.
const MAX_PICTURES = 100;
const MAX_BLOCK_MARKS = 2_000;
// The parser goes through every open quote and list for every line after it.
const MAX_PREFIX_COLUMNS = 100;
// The server's renderer silently leaves out what overflows its stack, which half the usual stack
// of Node reaches at about 13 lists inside each other.
export const MAX_TREE_DEPTH = 24;

/** What a line begins with before its words: spaces, and quote and list marks, in any order. */
const LINE_PREFIX = /^(?:[ \t\u{feff}]|>|(?:[-+*]|\d{1,9}[.)])(?=[ \t]|$))*/u;

export function exceedsMarkdownLimits(body: string): boolean {
  // First, so that nothing below goes through more than this many characters.
  if (body.length > MAX_CHARACTERS) {
    return true;
  }
  const lines = body.split(/\r\n?|\n/);
  return (
    lines.length > MAX_LINES ||
    occurrences(body, /[*_[\]!`<&\\]/g) > MAX_INLINE_MARKS ||
    occurrences(body, /!\[/g) > MAX_PICTURES ||
    exceedsLinePrefixes(lines)
  );
}

function exceedsLinePrefixes(lines: string[]): boolean {
  let blockMarks = 0;
  return lines.some((line) => {
    const prefix = (LINE_PREFIX.exec(line)?.[0] ?? '').replace('\u{feff}', '');
    blockMarks += occurrences(prefix, /[>*+-]|\d+[.)]/g);
    // A tab reaches at most 4 columns on.
    const columns = prefix.length + 3 * occurrences(prefix, /\t/g);
    return blockMarks > MAX_BLOCK_MARKS || columns > MAX_PREFIX_COLUMNS;
  });
}

function occurrences(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}
