/*
 * How large and how complex a body may be to be read as Markdown (DV-26). The time to read Markdown
 * grows far faster than the text with each of these, so they are counted first, in one pass.
 */

const MAX_CHARACTERS = 100_000;
export const MAX_LINES = 5_000;
const MAX_INLINE_MARKS = 4_000;
const MAX_PICTURES = 500;
const MAX_BLOCK_MARKS = 2_000;
const MAX_DEPTH = 100;

/** What a line begins with before its words: indentation, then quote and list marks. */
const LINE_PREFIX =
  /^([ \t\u{feff}]*)((?:(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t]|$))[ \t]*)*)/u;

export function exceedsMarkdownLimits(body: string): boolean {
  // First, so that nothing below goes through more than this many characters.
  if (body.length > MAX_CHARACTERS) {
    return true;
  }
  const lines = body.split(/\r\n?|\n/);
  return (
    lines.length > MAX_LINES ||
    occurrences(body, /[*_[]/g) > MAX_INLINE_MARKS ||
    occurrences(body, /!\[/g) > MAX_PICTURES ||
    exceedsNesting(lines)
  );
}

function exceedsNesting(lines: string[]): boolean {
  let blockMarks = 0;
  return lines.some((line) => {
    const [, indentation = '', markers = ''] = LINE_PREFIX.exec(line) ?? [];
    const marks = occurrences(markers, /[>*+-]|\d+[.)]/g);
    blockMarks += marks;
    const columns = indentation.length + 3 * occurrences(indentation, /\t/g);
    return (
      blockMarks > MAX_BLOCK_MARKS ||
      marks + Math.floor(columns / 2) > MAX_DEPTH
    );
  });
}

function occurrences(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}
