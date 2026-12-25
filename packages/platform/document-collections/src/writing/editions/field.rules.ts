import { z } from 'zod';

/** A text field of 1 to `max` characters, counted as code points, without NUL (DC-86). */
export function buildTextSchema(max: number): z.ZodString {
  return z.string().refine(
    (value) => {
      const length = Array.from(value).length;
      return length >= 1 && length <= max && !value.includes('\0');
    },
    `1..${String(max)} characters without NUL`,
  );
}
