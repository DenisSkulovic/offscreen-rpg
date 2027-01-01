// Specification: the report of an attempt's end and the totals it carries (SP-224, SP-227).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { AttemptView } from '@offscreen/usage/composition';
import { describeAttemptEnd } from './attempt-report.rules.js';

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
  authorizedAt: null,
  endedAt: null,
  ...rest,
});

/** What the host is told of none of, but its tally (SP-224). */
const turn = {
  turnCode: 'ok',
  refused: [{ ordinal: 1, tool: 'submit', code: 'tool-limit', atMs: 5 }],
  unrun: [{ effectKey: 'attempt:s1:c0' }],
  callTimes: [{ ordinal: 0, outcome: 'ok', startedAtMs: 1, endedAtMs: 2 }],
} as const;

const endedStep = (kind: string) => ({
  attempt: { id: 'attempt' },
  step: { storyId: 'story', kind },
});

const identities = {
  storyId: 'story',
  attemptId: 'attempt',
  mode: 'scripted',
} as const;

const nothingSpent = {
  modelCalls: 0,
  inputTokens: 0,
  outputTokens: 0,
  costUsd: 0,
  costEstimatedCalls: 0,
};

it('SP-224 SP-227 a failed attempt is reported with its reason, its totals and its tool calls', () => {
  const measurements = { input_tokens: 100, output_tokens: 20 };
  const report = describeAttemptEnd(
    endedStep('opening'),
    {
      mode: 'scripted',
      attempts: [call('settled', { costMicrousd: 1500n, measurements })],
    },
    {
      outcome: 'failed',
      reason: 'model_failure',
      turn: { ...turn, tally: { toolCalls: 2, refusedCalls: 0 } },
    },
  );
  assert.deepEqual(report, {
    ...identities,
    stepKind: 'opening',
    outcome: 'failed',
    reason: 'model_failure',
    modelCalls: 1,
    inputTokens: 100,
    outputTokens: 20,
    costUsd: 0.0015,
    costEstimatedCalls: 0,
    toolCalls: 2,
    refusedCalls: 0,
  });
});

it('SP-224 a published continuation is reported with its kind and no reason', () => {
  const report = describeAttemptEnd(
    endedStep('continuation'),
    { mode: 'scripted', attempts: [] },
    {
      outcome: 'published',
      turn: { ...turn, tally: { toolCalls: 1, refusedCalls: 1 } },
    },
  );
  assert.deepEqual(report, {
    ...identities,
    stepKind: 'continuation',
    outcome: 'published',
    ...nothingSpent,
    toolCalls: 1,
    refusedCalls: 1,
  });
});

it('SP-227 an attempt whose turn did not run here is reported without tool counts', () => {
  const report = describeAttemptEnd(
    endedStep('opening'),
    { mode: 'scripted', attempts: [] },
    { outcome: 'published' },
  );
  assert.deepEqual(report, {
    ...identities,
    stepKind: 'opening',
    outcome: 'published',
    ...nothingSpent,
  });
});

it('SP-227 only calls sent or possibly sent are counted and summed, and a missing measurement or cost adds nothing', () => {
  const spent = {
    measurements: { input_tokens: 10, output_tokens: 3 },
    costMicrousd: 1_500_000n,
  };
  const attempts = [
    call('settled', { ...spent, costBasis: 'estimated' }),
    call('settled', { ...spent, costBasis: 'reported' }),
    // Sent, its charge not yet known.
    call('authorized'),
    call('reserved', { ...spent, costBasis: 'estimated' }),
    call('released', { ...spent, costBasis: 'estimated' }),
  ];
  assert.deepEqual(
    describeAttemptEnd(
      endedStep('opening'),
      { mode: 'scripted', attempts },
      { outcome: 'published' },
    ),
    {
      ...identities,
      stepKind: 'opening',
      outcome: 'published',
      modelCalls: 3,
      inputTokens: 20,
      outputTokens: 6,
      costUsd: 3,
      costEstimatedCalls: 1,
    },
  );
});
