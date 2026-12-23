import { z } from 'zod';
import { COST_BASES } from '../../db/tables/column.table.js';
import { MoneyFormatError } from '../../money/money.errors.js';
import { parseDecimal } from '../../money/money.rules.js';
import { text } from '../../input/input-value.rules.js';
import { MAX_PAGE, uuid } from '../../input/input-value.schema.js';

// Policy of USG-47 (REQUIREMENTS.md). Export it if a producer must check the same limit before sending.
const MAX_MEASUREMENTS = 20;

/** Policy of USG-73 (REQUIREMENTS.md). */
const MAX_CLAIM_SECONDS = 3_600;

const cost = z
  .string()
  .max(64)
  .refine((value) => {
    try {
      parseDecimal(value);
      return true;
    } catch (error) {
      if (error instanceof MoneyFormatError) {
        return false;
      }
      throw error;
    }
  }, 'exact decimal USD');

const measurements = z
  .record(text(), z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER))
  .refine(
    (value) => Object.keys(value).length <= MAX_MEASUREMENTS,
    `at most ${String(MAX_MEASUREMENTS)} measurements`,
  );

/** Whether the provider stated the cost or the caller worked it out (USG-68). */
const costBasis = z.enum(COST_BASES);

/** What a provider call cost (USG-22). */
const outcome = z.strictObject({
  costUsd: cost,
  /** Null when the provider gave the call no identity. */
  effectId: text().nullable(),
  basis: costBasis.optional(),
  measurements: measurements.optional(),
  /** The prices the caller used to rate the cost. */
  priceList: measurements.optional(),
  /** The provider named identities that contradict each other: the attempt keeps none. */
  contradictoryEffect: z.literal(true).optional(),
});
export type Outcome = z.input<typeof outcome>;

export const settleInput = z.strictObject({
  attemptId: uuid,
  outcome,
});
export type SettleInput = z.input<typeof settleInput>;

export const effectInput = z.strictObject({
  attemptId: uuid,
  effectId: text(),
});
export type EffectInput = z.input<typeof effectInput>;

/** USG-73: how many due reads one claim takes, and how long it keeps them from another. */
export const claimInput = z.strictObject({
  provider: text(),
  limit: z.number().int().min(1).max(MAX_PAGE),
  claimSeconds: z.number().int().min(1).max(MAX_CLAIM_SECONDS),
});
export type ClaimInput = z.input<typeof claimInput>;

export const correctInput = z.strictObject({
  attemptId: uuid,
  costUsd: cost,
  measurements: measurements.optional(),
});
export type CorrectInput = z.input<typeof correctInput>;

export const postponeInput = z.strictObject({
  attemptId: uuid,
  /** The record found under the attempt's effect identity belongs to another model or host. */
  otherIdentity: z.literal(true).optional(),
});
export type PostponeInput = z.input<typeof postponeInput>;
