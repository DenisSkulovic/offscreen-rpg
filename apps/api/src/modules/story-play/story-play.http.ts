import type { Refusal } from '@offscreen/story-play/renewal';
import { z } from 'zod';
import { RefusalError } from '../../http/refusal-codes.js';

export const numberParam = z.coerce.number().int().min(1);
export const cursorQuery = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
  before: z.string().min(1).max(512).optional(),
});
export type CursorQuery = z.infer<typeof cursorQuery>;

const isRefusal = (value: unknown): value is Refusal =>
  typeof value === 'object' && value !== null && 'refused' in value;

/** The method's success value, or the refusal the error filter renders through the table. */
export function served<T>(result: T | Refusal): T {
  if (!isRefusal(result)) {
    return result;
  }
  if (result.refused === 'maximum_changed') {
    throw new RefusalError(result.refused, { maximum: result.maximum });
  }
  if (result.refused === 'daily_steps_used_up') {
    throw new RefusalError(result.refused, { until: result.until });
  }
  throw new RefusalError(result.refused);
}
