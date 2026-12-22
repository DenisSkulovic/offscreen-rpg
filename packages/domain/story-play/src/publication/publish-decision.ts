// SP-80, SP-82, SP-85, SP-204: what a publication does, decided from the locked rows and Usage's
// answers. The reads and writes are in publish-step.
import type {
  closeOperation,
  deliverability,
} from '@offscreen/usage/composition';
import type { StepRow } from './publish-proposal.js';

export type PublishOutcome =
  | { readonly state: 'published'; readonly passage: number }
  | { readonly state: 'fenced' }
  | { readonly state: 'cancelled' }
  | { readonly state: 'pending' }
  | { readonly state: 'refused' };

type StatusOf<T extends (...args: never[]) => Promise<{ status: string }>> =
  Awaited<ReturnType<T>>['status'];

/**
 * The answer of an attempt that is not publishing now: the passage its step already has (SP-82),
 * or a refusal unless this execution sealed it (SP-80). Undefined when it is to be published.
 */
export function settledOutcome(
  attempt: Pick<StepRow['attempt'], 'state' | 'executionRef'>,
  step: Pick<StepRow['step'], 'publishedPassage'>,
  execution: string,
): PublishOutcome | undefined {
  if (step.publishedPassage !== null) {
    return { state: 'published', passage: step.publishedPassage };
  }
  return attempt.state === 'sealed' && attempt.executionRef === execution
    ? undefined
    : { state: 'refused' };
}

/** SP-80: publish when Usage reports the operation clear, wait while it is held back. */
export function delivery(
  status: StatusOf<typeof deliverability>,
): 'publish' | 'wait' | 'cancel' {
  switch (status) {
    case 'clear':
      return 'publish';
    case 'blocked':
      return 'wait';
    case 'closed':
      // Closed under the sealed attempt, for example failed by its deadline.
      return 'cancel';
    case 'absent':
    case 'denied':
      throw new Error(`the operation of a sealed step is ${status}`);
  }
}

/** Whether the publication's own close stands; one that lost to another close undoes it all. */
export function closing(
  status: StatusOf<typeof closeOperation>,
): 'keep' | 'cancel' {
  if (status === 'conflict') {
    return 'cancel';
  }
  if (status !== 'closed') {
    throw new Error(`delivered close refused: ${status}`);
  }
  return 'keep';
}
