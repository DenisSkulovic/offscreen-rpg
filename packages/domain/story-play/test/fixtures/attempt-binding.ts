import type { AttemptBinding } from '../../src/legacy/writing/steps/binding.js';
import { USAGE_OPERATION } from './usage-rows.js';

/** A complete binding; each test names only the fields its step reads. */
export function bindingOf(fields: Partial<AttemptBinding>): AttemptBinding {
  return {
    taskNamespace: 'story-play',
    taskId: 'attempt-1',
    operationId: USAGE_OPERATION,
    logicalAttemptId: '1',
    physicalDispatchKey: 'dispatch-1',
    execution: {
      executionInvocationId: USAGE_OPERATION,
      method: 'POST',
      endpoint: 'https://synthetic.invalid/v1',
      headerDigest: 'h',
      bytesDigest: 'b',
    },
    routeId: 'route',
    routeVersion: 'v1',
    priceDigest: 'p',
    issuer: 'issuer',
    billingNamespace: 'billing',
    quoteDigest: 'q',
    deadline: '2029-01-01T00:00:00.000Z',
    ...fields,
  };
}
