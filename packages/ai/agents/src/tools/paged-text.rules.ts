/** An output limit that holds a page however its characters are escaped (AGT-164). */
export function maxPageBytes(pageUnits: number): number {
  // JSON escapes one code unit into at most 6 bytes; the rest is for the other fields.
  return Math.max(64 * 1024, 6 * pageUnits + 4 * 1024);
}

/** One page of a text, ending on a whole character, with where the rest starts (AGT-162). */
export function cutPage(
  text: string,
  pageUnits: number,
  offset = 0,
): { text: string; next?: number } {
  // An offset inside a character starts at that character.
  const start =
    offset > 0 && (text.codePointAt(offset - 1) ?? 0) > 0xffff
      ? offset - 1
      : offset;
  let end = start + pageUnits;
  if (end >= text.length) {
    return { text: text.slice(start) };
  }
  if ((text.codePointAt(end - 1) ?? 0) > 0xffff) {
    end -= 1;
  }
  return { text: text.slice(start, end), next: end };
}

/** What a tool that reads in pages says about them (AGT-163). */
export function pagingNote(pageUnits: number): string {
  return `At most ${String(pageUnits)} characters per call; a longer text has next: pass it as offset for the rest.`;
}
