import { z } from 'zod';

/** Human-readable descriptor text: no NUL and no lone surrogate code unit. */
export const humanTextSchema = (maximumUnits: number) =>
  z
    .string()
    .min(1)
    // Zod's own `max` counts code points; the bound is in UTF-16 units.
    .refine((value) => value.length <= maximumUnits, {
      error: `Text must be at most ${String(maximumUnits)} UTF-16 units`,
    })
    .refine((value) => !value.includes('\u0000') && !/\p{Cs}/u.test(value), {
      error: 'Text must not contain NUL or a lone surrogate',
    });
