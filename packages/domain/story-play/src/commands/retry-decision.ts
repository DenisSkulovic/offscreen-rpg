// SP-40 to SP-42: what a retry is, decided from the attempt it names and that attempt's successor.
// The reads and writes are in retry.
import type { storyAttempt, storyStep } from '../db/tables/progression.js';
import { refuse, type Refusal, type StepKind } from './shared.js';

interface Named {
  readonly attempt: Pick<typeof storyAttempt.$inferSelect, 'state' | 'number'>;
  readonly step: Pick<typeof storyStep.$inferSelect, 'kind'>;
  /** The attempt that follows the named one in its step, once one was admitted. */
  readonly next: { readonly id: string } | undefined;
}

type RetryDecision =
  /** SP-41: this retry was made before; its attempt is the answer, whatever became of it. */
  | { readonly kind: 'repeated'; readonly attemptId: string }
  | { readonly kind: 'refused'; readonly refusal: Refusal }
  | {
      readonly kind: 'admit';
      readonly number: number;
      readonly step: StepKind;
    };

export function decideRetry({ attempt, step, next }: Named): RetryDecision {
  if (next !== undefined) {
    return { kind: 'repeated', attemptId: next.id };
  }
  if (attempt.state === 'held') {
    return { kind: 'refused', refusal: refuse('outcome_uncertain') };
  }
  if (attempt.state !== 'failed' && attempt.state !== 'fenced') {
    return { kind: 'refused', refusal: refuse('not_retryable') };
  }
  return {
    kind: 'admit',
    number: attempt.number + 1,
    step: step.kind === 'opening' ? 'opening' : 'continuation',
  };
}
