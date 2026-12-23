import { z } from 'zod';
import { cost, measurements } from '../settling/settlement.schema.js';
import { MAX_PAGE, text, uuid } from '../finance/usage-value.schema.js';

/** Policy of USG-73 (REQUIREMENTS.md). */
const MAX_CLAIM_SECONDS = 3_600;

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
