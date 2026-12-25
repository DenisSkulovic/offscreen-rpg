import { z } from 'zod';
import { WINDOWS } from '../../db/tables/index.js';
import { mode, operatorRecord, uuid } from '../../input/input-value.schema.js';
import { micro } from '../../money/money.schema.js';
import { scopeInput } from '../meters/scope.schema.js';
import { DURATION_RULE, hasValidDuration } from './limit-input.rules.js';

export type SetLimitInput = z.input<typeof setLimitInput>;
export type RetireLimitInput = z.input<typeof retireLimitInput>;

/** What names a limit and records its change: the same for setting and retiring. */
const limitName = {
  /** The caller's idempotency key. */
  changeId: uuid,
  mode,
  accountId: uuid.nullable(),
  /** What the limit counts; everything when absent. */
  scope: scopeInput.default({ source: null, provider: null, item: null }),
  window: z.enum(WINDOWS),
  /** Whole minutes of an `elapsed` window; none for every other window. */
  durationMinutes: z.number().int().nullable().default(null),
};

export const setLimitInput = z
  .strictObject({
    ...limitName,
    amountMicrousd: micro,
    expectedVersion: z.number().int().positive().nullable(),
    ...operatorRecord,
  })
  .refine(hasValidDuration, DURATION_RULE);

export const retireLimitInput = z
  .strictObject({
    ...limitName,
    expectedVersion: z.number().int().positive(),
    ...operatorRecord,
  })
  .refine(hasValidDuration, DURATION_RULE);
