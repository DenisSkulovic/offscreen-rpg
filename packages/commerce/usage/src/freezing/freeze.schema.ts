import { z } from 'zod';
import { limitRecord } from '../limiting/limit.schema.js';
import { uuid } from '../values/usage-value.schema.js';

export const setFreezeInput = z.strictObject({
  changeId: uuid,
  /** None for the platform. */
  accountId: uuid.nullable(),
  frozen: z.boolean(),
  /** The current freeze version; none where nothing was recorded. */
  expectedVersion: z.number().int().positive().nullable(),
  ...limitRecord,
});
export type SetFreezeInput = z.input<typeof setFreezeInput>;
