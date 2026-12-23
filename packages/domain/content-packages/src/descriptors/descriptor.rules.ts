import { z } from 'zod';

/** Human-readable descriptor text: no NUL and no lone surrogate code unit. */
export const humanTextSchema = (maximumUnits: number) =>
  z
    .string()
    .min(1)
    .max(maximumUnits)
    .refine((value) => !value.includes('\u0000') && !/\p{Cs}/u.test(value), {
      error: 'Text must not contain NUL or a lone surrogate',
    });
