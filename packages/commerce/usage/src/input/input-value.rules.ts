import { z } from 'zod';

/** USG-46: a text of 1 to `maxBytes` UTF-8 bytes without NUL. */
export const text = (maxBytes = 256) =>
  z
    .string()
    .refine(
      (value) =>
        value.length > 0 &&
        !value.includes('\0') &&
        Buffer.byteLength(value, 'utf8') <= maxBytes,
      `1 to ${String(maxBytes)} UTF-8 bytes without NUL`,
    );
