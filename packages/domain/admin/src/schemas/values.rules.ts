import { z } from 'zod';

/* The length, character and range rules of Admin's bounded values, and the schemas built from them. */

const MAX_BIGINT = 9223372036854775807n;

export const utf8Length = (value: string) =>
  new TextEncoder().encode(value).length;
export const hasControlCharacter = (value: string) => /\p{Cc}/u.test(value);

export const boundedText = (maxBytes: number) =>
  z.string().refine(
    (value) => {
      const length = utf8Length(value);
      return length >= 1 && length <= maxBytes;
    },
    `1..${String(maxBytes)} UTF-8 bytes`,
  );

/* `abort` stops BigInt() from ever seeing text that is not a whole number. */
export const bigintText = (min: bigint) =>
  z
    .string()
    .regex(/^(0|[1-9][0-9]{0,18})$/, { abort: true })
    .refine((value) => {
      const parsed = BigInt(value);
      return parsed >= min && parsed <= MAX_BIGINT;
    }, 'out of bigint range');
