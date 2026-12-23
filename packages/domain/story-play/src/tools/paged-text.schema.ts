import { z } from 'zod';
import { READ_PAGE_UNITS } from '../story/story-limits.types.js';

/** SP-232: what a reading tool says about paging, and the argument that asks for the rest. */
export const PAGED = `At most ${String(READ_PAGE_UNITS)} characters per call; a longer text has next: pass it as offset for the rest.`;
export const offsetArgument = z
  .int()
  .min(0)
  .describe(
    'Where to start reading, in characters: the next of the previous call. Omit for the start.',
  )
  .optional();
