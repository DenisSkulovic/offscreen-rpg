import { z } from 'zod';
import { text, uuid } from '../finance/usage-value.schema.js';

export const attemptClearanceInput = z.strictObject({
  operationId: uuid,
  attemptKey: text(),
  /** The execution the operation is bound to. */
  binding: text(),
});
export type AttemptClearanceInput = z.input<typeof attemptClearanceInput>;

export const deliverabilityInput = z.strictObject({ operationId: uuid });
export type DeliverabilityInput = z.input<typeof deliverabilityInput>;
