import { z } from 'zod';
import { READ_PAGE_UNITS } from '../limits.js';

/** SP-232: what a reading tool says about paging, and the argument that asks for the rest. */
export const PAGED = `At most ${String(READ_PAGE_UNITS)} characters per call; a longer text has next: pass it as offset for the rest.`;
export const offsetArgument = z
  .int()
  .min(0)
  .describe(
    'Where to start reading, in characters: the next of the previous call. Omit for the start.',
  )
  .optional();

/** A page fits this however its characters are escaped. */
export const MAX_PAGE_BYTES = 64 * 1024;

/** One page of a text, ending on a whole character, with where the rest starts. */
export function pageOf(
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
