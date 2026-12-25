import { z } from 'zod';
import { COST_BASES } from '../../db/tables/column.table.js';
import { text } from '../../input/input-value.rules.js';
import { MAX_PAGE, uuid } from '../../input/input-value.schema.js';
import { MoneyFormatError } from '../../money/money.errors.js';
import { parseDecimal } from '../../money/money.rules.js';

export type Outcome = z.input<typeof outcome>;
export type SettleInput = z.input<typeof settleInput>;
export type EffectInput = z.input<typeof effectInput>;
export type ClaimInput = z.input<typeof claimInput>;
export type CorrectInput = z.input<typeof correctInput>;
export type PostponeInput = z.input<typeof postponeInput>;

/** The most measurements of one settlement (USG-47). */
const MAX_MEASUREMENTS = 20;

/** The longest a claim keeps its reads from another claim (USG-173). */
const MAX_CLAIM_SECONDS = 3600;

const cost = z.string().refine((value) => {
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

/** What a provider call cost (USG-22). */
const outcome = z.strictObject({
  costUsd: cost,
  /** Null when the provider gave the call no identity. */
  effectId: text().nullable(),
  /** Whether the provider stated the cost or the caller worked it out (USG-147). */
  basis: z.enum(COST_BASES).optional(),
  measurements: measurements.optional(),
  /** The prices the caller used to rate the cost (USG-153). */
  priceList: measurements.optional(),
  /** The provider named identities that contradict each other: the attempt keeps none (USG-152). */
  contradictoryEffect: z.literal(true).optional(),
});

export const settleInput = z.strictObject({
  attemptId: uuid,
  outcome,
});

export const effectInput = z.strictObject({
  attemptId: uuid,
  effectId: text(),
});

/** How many due reads one claim takes, and how long it keeps them from another (USG-73, USG-173). */
export const claimInput = z.strictObject({
  provider: text(),
  limit: z.number().int().min(1).max(MAX_PAGE),
  claimSeconds: z.number().int().min(1).max(MAX_CLAIM_SECONDS),
});

export const correctInput = z.strictObject({
  attemptId: uuid,
  costUsd: cost,
  measurements: measurements.optional(),
});

export const postponeInput = z.strictObject({
  attemptId: uuid,
  /** The record found under the attempt's effect identity belongs to another model or host (USG-187). */
  otherIdentity: z.literal(true).optional(),
});
