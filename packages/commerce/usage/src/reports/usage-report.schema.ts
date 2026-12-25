import { z } from 'zod';
import { userInput } from '../allowance/accounts/account.schema.js';
import { MAX_PAGE, mode } from '../input/input-value.schema.js';
import { scopeInput } from '../allowance/meters/scope.schema.js';

export type SpendingInput = z.input<typeof spendingInput>;

/** One page of an account's scopes, after the scope the last page ended with; null: the first (USG-65). */
export const spendingInput = z.strictObject({
  userId: userInput,
  mode,
  after: scopeInput.nullable(),
  limit: z.number().int().min(1).max(MAX_PAGE),
});
