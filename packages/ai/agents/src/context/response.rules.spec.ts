// Specification of which response messages of a step join the context (AGT-22, AGT-23).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { proposals, read } from '../../test/fixtures/turn.js';
import type { ProposedCall } from '../ports/ports.types.js';
import { CONTEXT_CAPS } from './model-context.rules.js';
import { acceptResponse } from './response.rules.js';

const c1 = read('c1');
const assistant = (content: unknown) => [{ role: 'assistant', content }];
const toolCallPart = (c: ProposedCall, extra: object = {}) => ({
  type: 'tool-call',
  toolCallId: c.toolCallId,
  toolName: c.toolName,
  input: c.input,
  ...extra,
});
const accept = (messages: unknown, calls: readonly ProposedCall[] = [c1]) =>
  acceptResponse(messages, calls, CONTEXT_CAPS);

test('AGT-22 AGT-103 a response whose messages do not carry exactly the proposed calls is incompatible', () => {
  const bad: unknown[] = [
    assistant('I will read.'), // no tool-call part
    assistant([toolCallPart({ ...c1, toolCallId: 'other' })]),
    assistant([toolCallPart({ ...c1, toolName: 'other' })]),
    assistant([toolCallPart({ ...c1, input: { key: 'changed' } })]),
    assistant([toolCallPart(c1), toolCallPart(read('c9'))]),
    [{ role: 'user', content: 'hi' }],
    [{ role: 'tool', content: [] }],
    assistant([{ type: 'reasoning', text: 'hidden' }, toolCallPart(c1)]),
    assistant([{ type: 'text', text: 'bad\ud800' }, toolCallPart(c1)]),
    assistant([toolCallPart(c1, { providerExecuted: true })]),
    assistant([toolCallPart(c1, { extra: 1 })]),
    assistant([{ ...toolCallPart(c1), toolCallId: 1 }]),
    assistant([{ ...toolCallPart(c1), toolName: 1 }]),
    assistant(7),
    [{ role: 'assistant', content: [toolCallPart(c1)], name: 'x' }],
    'not a list',
  ];
  for (const messages of bad) {
    assert.equal(accept(messages), 'incompatible', JSON.stringify(messages));
  }
});

test('AGT-22 the calls must stand in the order they were proposed', () => {
  const c2 = read('c2');
  const content = [toolCallPart(c2), toolCallPart(c1)];
  assert.equal(accept(assistant(content), [c1, c2]), 'incompatible');
});

test('AGT-103 text beside the calls is allowed and the accepted messages are a copy', () => {
  const messages = assistant([
    { type: 'text', text: 'Reading.' },
    toolCallPart(c1, { providerExecuted: false }),
  ]);
  const accepted = accept(messages);
  assert.deepEqual(accepted, [
    {
      role: 'assistant',
      content: [{ type: 'text', text: 'Reading.' }, toolCallPart(c1)],
    },
  ]);
  assert.notEqual(accepted[0], messages[0]);
  const text = proposals([]).responseMessages;
  assert.deepEqual(accept(text, []), text);
  assert.deepEqual(accept(assistant('draft'), []), assistant('draft'));
});

test('AGT-22 an input with the same keys in another order is the same call', () => {
  const two = { ...c1, input: { a: 1, b: 2 } };
  const content = [toolCallPart({ ...c1, input: { b: 2, a: 1 } })];
  assert.ok(Array.isArray(accept(assistant(content), [two])));
});

test('AGT-23 AGT-104 only the empty OpenRouter reasoning marker is carried, unchanged; other provider state is refused', () => {
  const marker = { openrouter: { reasoning_details: [] } };
  const withMarker = assistant([toolCallPart(c1, { providerOptions: marker })]);
  assert.deepEqual(accept(withMarker), withMarker);
  const refused = [
    {
      openrouter: {
        reasoning_details: [{ type: 'reasoning.text', text: 'x' }],
      },
    },
    { openrouter: { reasoning_details: [], extra: 1 } },
    { anthropic: { cacheControl: { type: 'ephemeral' } } },
    { ...marker, other: {} },
  ];
  for (const providerOptions of refused) {
    assert.equal(
      accept(assistant([toolCallPart(c1, { providerOptions })])),
      'incompatible',
      JSON.stringify(providerOptions),
    );
  }
  assert.equal(
    accept(
      assistant([
        { type: 'text', text: 'x', providerOptions: marker },
        toolCallPart(c1),
      ]),
    ),
    'incompatible',
  );
});

test('AGT-24 an input over a JSON cap is a limit, not an incompatibility', () => {
  assert.equal(
    acceptResponse(assistant([toolCallPart(c1)]), [c1], {
      ...CONTEXT_CAPS,
      jsonNodes: 1,
    }),
    'limit',
  );
});
