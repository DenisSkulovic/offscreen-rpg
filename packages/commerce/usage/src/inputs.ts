import { z } from 'zod';
import { MODES, WINDOWS } from './db/tables.js';
import { MAX_BIGINT, MoneyFormatError, parseDecimal } from './money.js';

/*
 * The bounds of every input (USG-46, USG-47). A call whose input does not parse refuses
 * with `invalid_input` and writes nothing.
 */

// Policy of USG-47 (REQUIREMENTS.md). Export it if a producer must check the same limit before sending.
const MAX_MEASUREMENTS = 20;

const text = (maxBytes = 256) =>
  z
    .string()
    .refine(
      (value) =>
        value.length > 0 && Buffer.byteLength(value, 'utf8') <= maxBytes,
      `1 to ${String(maxBytes)} UTF-8 bytes`,
    );
const micro = z.bigint().min(0n).max(MAX_BIGINT);
const instant = z.union([z.date(), z.iso.datetime({ offset: true })]);
const uuid = z.uuid();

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

export const mode = z.enum(MODES);
export type Mode = z.infer<typeof mode>;

export const setLimitInput = z.strictObject({
  /** The caller's idempotency key. */
  changeId: uuid,
  mode,
  accountId: uuid.nullable(),
  window: z.enum(WINDOWS),
  amountMicrousd: micro,
  expectedVersion: z.number().int().positive().nullable(),
  operatorId: text(),
  reason: text(1024),
});
export type SetLimitInput = z.input<typeof setLimitInput>;

export const headroomInput = z.strictObject({
  accountId: uuid,
  mode,
  amountMicrousd: micro.min(1n),
});
export type HeadroomInput = z.input<typeof headroomInput>;

export const openInput = z.strictObject({
  taskKey: text(),
  mode,
  accountId: uuid,
  capMicrousd: micro.min(1n),
  maxAttempts: z.number().int().min(1).max(1000),
  deadline: instant,
  actorId: text(),
  purpose: text(),
  storyId: text().nullable(),
});
export type OpenInput = z.input<typeof openInput>;

export const bindInput = z.strictObject({
  operationId: uuid,
  execution: text(),
});
export type BindInput = z.input<typeof bindInput>;

export const reserveInput = z.strictObject({
  operationId: uuid,
  execution: text(),
  attemptKey: text(),
  source: text(),
  provider: text(),
  item: text(),
  amountMicrousd: micro,
  /** Only verify the stored attempt of this key; never allocate (USG-57). */
  expect: z.literal('existing').optional(),
});
export type ReserveInput = z.input<typeof reserveInput>;

export const attemptClearanceInput = z.strictObject({
  operationId: uuid,
  attemptKey: text(),
  /** The execution the operation is bound to. */
  binding: text(),
});
export type AttemptClearanceInput = z.input<typeof attemptClearanceInput>;

export const deliverabilityInput = z.strictObject({ operationId: uuid });
export type DeliverabilityInput = z.input<typeof deliverabilityInput>;

export const attemptInput = z.strictObject({
  attemptId: uuid,
  execution: text(),
});
export type AttemptInput = z.input<typeof attemptInput>;

/** `notSent` is Models' proof that the request was never sent (USG-21). */
export const releaseInput = attemptInput.extend({
  notSent: z.literal(true).optional(),
});
export type ReleaseInput = z.input<typeof releaseInput>;

export const outcome = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('charged'),
    costUsd: cost,
    effectId: text(),
    measurements: measurements.optional(),
  }),
  z.strictObject({
    kind: z.literal('not_charged'),
    effectId: text().nullable(),
    measurements: measurements.optional(),
  }),
  z.strictObject({
    kind: z.literal('unknown'),
    /** The provider's identity for the effect, when it is known before the cost. */
    effectId: text().nullable().optional(),
  }),
]);
export type Outcome = z.input<typeof outcome>;

export const settleInput = z.strictObject({
  attemptId: uuid,
  outcome,
});
export type SettleInput = z.input<typeof settleInput>;

export const resolveInput = z.strictObject({
  attemptId: uuid,
  outcome: outcome.refine(
    (value) => value.kind !== 'unknown',
    'a known outcome',
  ),
  operatorId: text(),
  reason: text(1024),
});
export type ResolveInput = z.input<typeof resolveInput>;

export const acknowledgeInput = z.strictObject({
  attemptId: uuid,
  flag: z.enum(['overrun', 'effect_conflict', 'amount_conflict']),
  operatorId: text(),
  reason: text(1024),
});
export type AcknowledgeInput = z.input<typeof acknowledgeInput>;

export const closeInput = z.strictObject({
  operationId: uuid,
  execution: text().nullable(),
  outcome: z.enum(['delivered', 'failed']),
});
export type CloseInput = z.input<typeof closeInput>;

export const userInput = text();
export const accountIdInput = uuid;
