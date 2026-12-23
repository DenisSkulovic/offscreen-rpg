// Specification: the content-free span of a call resolved after its run ended (MEX-54).
import assert from 'node:assert/strict';
import { beforeEach, it } from 'node:test';
import {
  ATTEMPT,
  callRow,
  scenario,
  seededAttempt,
} from '../../test/fixtures/call-world.js';
import { callParts } from '../../test/fixtures/call-parts.js';
import { exporter, onlySpan } from '../../test/fixtures/spans.js';
import { CallTelemetryClient } from './call-telemetry.client.js';

beforeEach(() => {
  exporter.reset();
});

it('MEX-54 a call resolved later reports its final cost', async () => {
  const s = await scenario({
    world: {
      calls: [callRow({ state: 'authorized', usageAttemptId: ATTEMPT })],
      attempts: [
        seededAttempt({
          state: 'settled',
          costUsd: '0.00025',
          effectId: 'late-1',
        }),
      ],
    },
  });
  await callParts(s.deps).budget.settleOpenCalls({
    operationId: s.input.operationId,
    execution: s.input.execution,
    scope: s.input.scope,
    traceAttributes: { 'offscreen.story.id': 'story-1' },
  });

  const span = onlySpan();
  assert.equal(span.name, 'resolve model call');
  assert.deepEqual(span.attributes, {
    'offscreen.story.id': 'story-1',
    'offscreen.model_call.step': 1,
    'offscreen.model_call.settlement': 'settled',
    'offscreen.usage.cost_known': true,
    'offscreen.usage.cost_usd': 0.00025,
    'gen_ai.response.id': 'late-1',
  });
});

it('MEX-54 a call with no known cost claims none, and one with no effect id names none', () => {
  const client = new CallTelemetryClient();
  client.traceResolved({
    attributes: undefined,
    ordinal: 3,
    state: 'released',
    settlement: null,
  });
  assert.deepEqual(onlySpan().attributes, {
    'offscreen.model_call.step': 3,
    'offscreen.model_call.settlement': 'released',
    'offscreen.usage.cost_known': false,
  });
  exporter.reset();
  client.traceResolved({
    attributes: undefined,
    ordinal: 1,
    state: 'settled',
    settlement: { costMicrousd: 250n, effectId: null },
  });
  assert.deepEqual(onlySpan().attributes, {
    'offscreen.model_call.step': 1,
    'offscreen.model_call.settlement': 'settled',
    'offscreen.usage.cost_known': true,
    'offscreen.usage.cost_usd': 0.00025,
  });
});
