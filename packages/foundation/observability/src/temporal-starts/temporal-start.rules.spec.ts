import { expect, test } from 'vitest';

import { startOutcome } from './temporal-start.rules.js';

/** A failure as the Temporal Client names it, with the gRPC code under it when there is one. */
function makeFailure(name: string, code?: number) {
  return Object.assign(new Error('a message naming story/1'), {
    name,
    ...(code !== undefined && { cause: { code } }),
  });
}

test.each([
  {
    thrown: makeFailure('WorkflowExecutionAlreadyStartedError'),
    outcome: 'already_started',
  },
  { thrown: makeFailure('ServiceError', 4), outcome: 'timeout' },
  { thrown: makeFailure('ServiceError', 14), outcome: 'unavailable' },
  { thrown: makeFailure('ServiceError', 8), outcome: 'refused' },
  { thrown: makeFailure('NamespaceNotFoundError'), outcome: 'refused' },
  { thrown: makeFailure('WorkflowNotFoundError'), outcome: 'refused' },
  { thrown: makeFailure('ServiceError', 1), outcome: 'failed' },
  { thrown: makeFailure('ServiceError', 2), outcome: 'failed' },
  { thrown: makeFailure('ServiceError'), outcome: 'failed' },
  { thrown: makeFailure('PayloadTooLargeError'), outcome: 'failed' },
  { thrown: 'a thrown string', outcome: 'failed' },
])('OBS-70 a failed start counts as $outcome', ({ thrown, outcome }) => {
  expect(startOutcome(thrown)).toBe(outcome);
});
