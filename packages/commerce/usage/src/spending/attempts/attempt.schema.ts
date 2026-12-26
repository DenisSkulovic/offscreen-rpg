import { z } from 'zod';
import { text } from '../../input/input-value.rules.js';
import { uuid } from '../../input/input-value.schema.js';
import { micro } from '../../money/money.schema.js';

export type ReserveInput = z.input<typeof reserveInput>;
export type AttemptInput = z.input<typeof attemptInput>;
export type ReleaseInput = z.input<typeof releaseInput>;
export type AttemptClearanceInput = z.input<typeof attemptClearanceInput>;

export const reserveInput = z.strictObject({
  operationId: uuid,
  execution: text(),
  attemptKey: text(),
  source: text(),
  provider: text(),
  item: text(),
  /** The upstream execution host, when known before dispatch: never a limit dimension (USG-278, USG-62). */
  host: text().optional(),
  amountMicrousd: micro,
  /** Only verify the stored attempt of this key; never allocate (USG-57). */
  expect: z.literal('existing').optional(),
});

export const attemptInput = z.strictObject({
  attemptId: uuid,
  execution: text(),
});

/** `notSent` is Models' proof that the request was never sent (USG-21). */
export const releaseInput = attemptInput.extend({
  notSent: z.literal(true).optional(),
});

export const attemptClearanceInput = z.strictObject({
  operationId: uuid,
  attemptKey: text(),
  /** The execution the operation is bound to. */
  binding: text(),
});
