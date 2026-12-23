import { z } from 'zod';

export const contentHashSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, 'Expected a 64-character lowercase SHA-256 hex');

export const starterKeySchema = z.string().regex(/^[a-z0-9-]{1,64}$/);

/** Release versions are persisted in Stories' signed 32-bit origin version column. */
export const releaseVersionSchema = z.int().min(1).max(2_147_483_647);
