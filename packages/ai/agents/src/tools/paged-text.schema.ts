import { z } from 'zod';

/** The argument of a tool that reads in pages that asks for the rest (AGT-163). */
export const offsetArgument = z
  .int()
  .min(0)
  .describe(
    'Where to start reading, in characters: the next of the previous call. Omit for the start.',
  )
  .optional();
