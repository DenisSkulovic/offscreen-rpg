import { z } from 'zod';
import { WINDOWS } from '../db/tables/index.js';
import {
  micro,
  mode,
  scopeInput,
  text,
  uuid,
} from '../values/usage-value.schema.js';

/** The bounds of USG-67: an elapsed window lasts 60 to 527,040 whole minutes. */
const MIN_ELAPSED_MINUTES = 60;
const MAX_ELAPSED_MINUTES = 527_040;

/** Who changes a limit or a freeze, and why. */
export const limitRecord = { operatorId: text(), reason: text(1024) };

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

const hasValidDuration = (limit: {
  window: string;
  accountId: string | null;
  durationMinutes: number | null;
}): boolean =>
  limit.window === 'elapsed'
    ? limit.accountId !== null &&
      limit.durationMinutes !== null &&
      limit.durationMinutes >= MIN_ELAPSED_MINUTES &&
      limit.durationMinutes <= MAX_ELAPSED_MINUTES
    : limit.durationMinutes === null;
const DURATION_RULE =
  'an elapsed window of an account lasts 60 to 527,040 minutes; no other window has a duration';

export const setLimitInput = z
  .strictObject({
    ...limitName,
    amountMicrousd: micro,
    expectedVersion: z.number().int().positive().nullable(),
    ...limitRecord,
  })
  .refine(hasValidDuration, DURATION_RULE);
export type SetLimitInput = z.input<typeof setLimitInput>;

export const retireLimitInput = z
  .strictObject({
    ...limitName,
    expectedVersion: z.number().int().positive(),
    ...limitRecord,
  })
  .refine(hasValidDuration, DURATION_RULE);
export type RetireLimitInput = z.input<typeof retireLimitInput>;
