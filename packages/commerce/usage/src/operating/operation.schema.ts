import { z } from 'zod';
import { text, uuid } from '../finance/usage-value.schema.js';

export const bindInput = z.strictObject({
  operationId: uuid,
  execution: text(),
});
export type BindInput = z.input<typeof bindInput>;

export const closeInput = z.strictObject({
  operationId: uuid,
  execution: text().nullable(),
  outcome: z.enum(['delivered', 'failed']),
});
export type CloseInput = z.input<typeof closeInput>;
