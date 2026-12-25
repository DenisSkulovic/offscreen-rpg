import { z } from 'zod';

/** A text of 1 to `maxBytes` UTF-8 bytes without NUL, which PostgreSQL cannot store (USG-46). */
export function text(maxBytes = 256): z.ZodString {
  return z
    .string()
    .refine(
      (value) =>
        value.length > 0 &&
        !value.includes('\0') &&
        Buffer.byteLength(value, 'utf8') <= maxBytes,
      `1 to ${String(maxBytes)} UTF-8 bytes without NUL`,
    );
}
