import { READ_PAGE_UNITS } from '../story/story-limits.types.js';

/** A page fits this however its characters are escaped. */
export const MAX_PAGE_BYTES = 64 * 1024;

/** One page of a text, ending on a whole character, with where the rest starts. */
export function cutPage(
  text: string,
  offset = 0,
): { text: string; next?: number } {
  // An offset inside a character starts at that character.
  const start =
    offset > 0 && (text.codePointAt(offset - 1) ?? 0) > 0xffff
      ? offset - 1
      : offset;
  let end = start + READ_PAGE_UNITS;
  if (end >= text.length) {
    return { text: text.slice(start) };
  }
  if ((text.codePointAt(end - 1) ?? 0) > 0xffff) {
    end -= 1;
  }
  return { text: text.slice(start, end), next: end };
}
