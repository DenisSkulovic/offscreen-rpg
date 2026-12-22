import type { z } from 'zod';
import type { UsageOperations } from '../composition/operations.js';
import { denied, type Refusal } from '../transaction.js';
import type { HeldOperation, Ledger } from './fake-ledger.js';
import type { UsageAnswers, UsageInputs } from './told-answers.js';

/* What each operation of the fake Usage is made from: the ledger, a clock and new ids. */

export interface FakeRules {
  readonly ledger: () => Ledger;
  readonly now: () => Date;
  readonly newId: () => string;
}

type Name = Exclude<keyof UsageOperations, 'financeTransaction'>;
/** The answer of each named operation to its input. */
export type Rules<K extends Name = Name> = {
  readonly [P in K]: (input: UsageInputs[P]) => UsageAnswers[P];
};

/** A rule over a parsed input; one out of bounds is refused (USG-46). */
export const parsed =
  <S extends z.ZodType, Answer>(
    schema: S,
    rule: (value: z.output<S>) => Answer,
  ) =>
  (input: z.input<S>): Answer | Refusal => {
    const result = schema.safeParse(input);
    return result.success ? rule(result.data) : denied('invalid_input');
  };

export const operationOfId = (
  rules: FakeRules,
  operationId: string,
): HeldOperation | undefined =>
  rules.ledger().operations.find((op) => op.operationId === operationId);
