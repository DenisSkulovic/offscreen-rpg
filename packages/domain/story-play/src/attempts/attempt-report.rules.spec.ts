// Specification: the totals an attempt's report carries (SP-227).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { AttemptView } from '@offscreen/usage/composition';
import { calculateAttemptTotals } from './attempt-report.rules.js';

const call = (
  state: AttemptView['state'],
  rest: Partial<AttemptView> = {},
): AttemptView => ({
  attemptId: 'a',
  attemptKey: 'k',
  source: 'llm',
  provider: 'p',
  item: 'm',
  state,
  amountMicrousd: 900n,
  host: null,
  effectId: null,
  costUsd: null,
  costMicrousd: null,
  costBasis: null,
  measurements: null,
  settledBy: null,
  ...rest,
});

it('SP-227 only calls sent or possibly sent are counted and summed, and a missing measurement or cost adds nothing', () => {
  const spent = {
    measurements: { input_tokens: 10, output_tokens: 3 },
    costMicrousd: 1_500_000n,
  };
  assert.deepEqual(
    calculateAttemptTotals([
      call('settled', { ...spent, costBasis: 'estimated' }),
      call('settled', { ...spent, costBasis: 'reported' }),
      // Sent, its charge not yet known.
      call('authorized'),
      call('reserved', { ...spent, costBasis: 'estimated' }),
      call('released', { ...spent, costBasis: 'estimated' }),
    ]),
    {
      modelCalls: 3,
      inputTokens: 20,
      outputTokens: 6,
      costUsd: 3,
      costEstimatedCalls: 1,
    },
  );
});
