import { z } from 'zod';

/* The values Admin's browser-safe shapes are built from: identifiers, money and reasons. */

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

/* ---------- Identifiers ---------- */

/** AuthN's opaque user ID. */
export const userIdSchema = boundedText(256).refine(
  (value) => !hasControlCharacter(value),
  'control characters are not allowed',
);
export const lowercaseUuidSchema = z.uuid().lowercase();
/** The checkout's local project name. */
export const environmentSchema = z.string().regex(/^offscreen-[0-9a-f]{16}$/);
export const instantSchema = z.iso.datetime();

/* ---------- Money and revisions ---------- */

/* `abort` stops BigInt() from ever seeing text that is not a whole number. */
const bigintText = (min: bigint) =>
  z
    .string()
    .regex(/^(0|[1-9][0-9]{0,18})$/, { abort: true })
    .refine((value) => {
      const parsed = BigInt(value);
      return parsed >= min && parsed <= MAX_BIGINT;
    }, 'out of bigint range');
export const capSchema = bigintText(0n);
export const positiveRevisionSchema = bigintText(1n);

/* Sums of many rows can exceed a bigint, so only the text length is bounded. */
export const totalSchema = z
  .string()
  .max(100)
  .regex(/^(0|[1-9][0-9]*)$/);
export const signedTotalSchema = z
  .string()
  .max(100)
  .regex(/^(0|-?[1-9][0-9]*)$/);

export const reasonSchema = boundedText(1024).refine(
  (value) => value.trim() !== '' && !hasControlCharacter(value),
  'reason must not be blank or contain control characters',
);
