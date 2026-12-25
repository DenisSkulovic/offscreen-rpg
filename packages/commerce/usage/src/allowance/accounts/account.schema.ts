import { z } from 'zod';
import { text } from '../../input/input-value.rules.js';
import { operatorRecord, uuid } from '../../input/input-value.schema.js';

export type SetFreezeInput = z.input<typeof setFreezeInput>;

export const userInput = text();

export const setFreezeInput = z.strictObject({
  changeId: uuid,
  /** None for the platform. */
  accountId: uuid.nullable(),
  frozen: z.boolean(),
  /** The current freeze version; none where nothing was recorded. */
  expectedVersion: z.number().int().positive().nullable(),
  ...operatorRecord,
});
