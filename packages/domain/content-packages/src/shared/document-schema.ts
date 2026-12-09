import { z } from 'zod';

export const contentHashSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, 'Expected a 64-character lowercase SHA-256 hex');

export const starterKeySchema = z.string().regex(/^[a-z0-9-]{1,64}$/);

/** Release versions are persisted in Stories' signed 32-bit origin version column. */
export const releaseVersionSchema = z.int().min(1).max(2_147_483_647);

/** Human-readable descriptor text: no NUL and no lone surrogate code unit. */
export const humanTextSchema = (maximumUnits: number) =>
  z
    .string()
    .min(1)
    .max(maximumUnits)
    .refine((value) => !value.includes('\u0000') && !/\p{Cs}/u.test(value), {
      message: 'Text must not contain NUL or a lone surrogate',
    });
