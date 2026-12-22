import { z } from 'zod';

/**
 * The API's error body (API-41, API-42). Unknown fields are dropped, never refused: a rejected body
 * would hide the code, and with it that the session changed.
 */
export const problemSchema = z.object({
  status: z.int().min(400).max(599),
  code: z.string().min(1).max(64),
});
