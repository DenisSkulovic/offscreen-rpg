// Specification: an agent step request as a call input, and a stored result as an observation
// (MEX-21).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { StepRequest } from '@offscreen/agents/turn';
import { turnWordingDigest } from '@offscreen/agents/turn-wording';
import { PRICES, inputOf } from '../../test/fixtures/call-world.js';
import { toCallInput, toCallObservation } from './step.mapper.js';
import type { StepSource } from './step.types.js';

const request: StepRequest = {
  stepId: 'turn-1:s12',
  instructions: 'Be brief',
  messages: [{ role: 'user', content: 'hi' }],
  exposure: ['look'],
  finalOnly: false,
  terminal: { tool: 'finish' },
  remaining: {
    deadlineAt: Date.parse('2026-12-20T10:01:00.000Z'),
    inputTokens: 1000,
    outputTokens: 77,
  },
};

const given = inputOf([]);
const signal = new AbortController().signal;
const tools = {};
const asked: unknown[] = [];
const source: StepSource = {
  operationId: given.operationId,
  execution: given.execution,
  scope: given.scope,
  admit: given.admit,
  route: given.route,
  quote: given.quote,
  maxOutputTokens: 1000,
  prices: PRICES,
  instructionIds: { fixed: 'fixed-1' },
  signal,
  toolsFor: (exposure) => {
    asked.push(exposure);
    return tools;
  },
};

it('MEX-21 MEX-82 MEX-225 the call is built from the step: its number, recorded input, deadline, output cap, offered tools, the turn abort signal and the sentences of the turn', () => {
  const input = toCallInput(source, request);
  assert.deepEqual(input, {
    operationId: given.operationId,
    execution: given.execution,
    ordinal: 12,
    scope: given.scope,
    admit: given.admit,
    route: given.route,
    inputText:
      '{"instructions":"Be brief","messages":[{"role":"user","content":"hi"}],"exposure":["look"]}',
    instructionIds: { fixed: 'fixed-1' },
    turnWording: turnWordingDigest(),
    deadline: new Date('2026-12-20T10:01:00.000Z'),
    request: {
      maxOutputTokens: 77,
      instructions: 'Be brief',
      messages: [{ role: 'user', content: 'hi' }],
      tools,
      abortSignal: signal,
    },
    quote: given.quote,
    prices: PRICES,
  });
  assert.equal(input.request.abortSignal, signal);
  assert.deepEqual(asked, [['look']]);
});

it.each([
  { limit: 50, allowed: 50 },
  { limit: 100, allowed: 77 },
])(
  'MEX-194 with 77 output tokens left and a priced limit of $limit, the call allows $allowed',
  ({ limit, allowed }) => {
    const input = toCallInput({ ...source, maxOutputTokens: limit }, request);
    assert.equal(input.request.maxOutputTokens, allowed);
  },
);

it('MEX-85 the consumer’s identifiers go with the call', () => {
  const traceAttributes = { 'offscreen.story.id': 'story-1' };
  assert.equal(
    toCallInput({ ...source, traceAttributes }, request).traceAttributes,
    traceAttributes,
  );
});

const accepted = (stored: unknown) => ({
  kind: 'accepted' as const,
  resultText: JSON.stringify(stored),
});

it('MEX-21 a stored answer or proposals are the observation as stored', () => {
  for (const stored of [
    { kind: 'answer', responseMessages: [] },
    { kind: 'proposals', calls: [], responseMessages: [] },
  ]) {
    assert.deepEqual(toCallObservation(accepted(stored)), stored);
  }
});

it('MEX-21 a stored result that is not a step observation is a defect, not an observation', () => {
  for (const stored of [
    { kind: 'answer' },
    { kind: 'proposals', responseMessages: [] },
    { kind: 'refused', responseMessages: [] },
    null,
    'answer',
  ]) {
    assert.throws(
      () => toCallObservation(accepted(stored)),
      /not an observation/,
      JSON.stringify(stored),
    );
  }
});
