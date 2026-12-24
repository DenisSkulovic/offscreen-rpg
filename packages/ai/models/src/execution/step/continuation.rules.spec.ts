// Specification tests of the continuation state a response may carry (MOD-15).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  responseMessage,
  part,
  proposal,
  reply,
  text,
} from '../../../test/fixtures/native.js';
import type { NativeOk } from '../../../test/fixtures/native.js';
import {
  corroborated,
  collectReplies,
  type Reply,
} from './continuation.rules.js';

const MARK = { openrouter: { reasoning_details: [] } };

/** The rejection code of the response messages and their corroboration, as validation applies them. */
function problemOf(result: NativeOk): string | undefined {
  const replies: Reply[] = [];
  for (const message of result.responseMessages) {
    const problem = collectReplies(message, replies);
    if (problem !== undefined) {
      return problem;
    }
  }
  return corroborated(replies, result.content)
    ? undefined
    : 'unsupported-continuation-state';
}

/** A proposal whose replayed call carries `options`, corroborated by `metadata` in the native content. */
const marked = (options: object, metadata: object | null = MARK) =>
  proposal(undefined, {
    content: [{ ...part(), ...(metadata && { providerMetadata: metadata }) }],
    responseMessages: reply({ ...part(), ...options }),
  });

test('MOD-15: plain text and calls are read as replies, and the empty marker corroborated by the native content is accepted', () => {
  for (const key of ['providerOptions', 'providerMetadata']) {
    const replies: Reply[] = [];
    const [message] = marked({ [key]: MARK }).responseMessages;
    assert.equal(collectReplies(message, replies), undefined);
    assert.deepEqual(replies, [{ id: 'c1', name: 'read', marked: true }]);
    assert.equal(problemOf(marked({ [key]: MARK })), undefined);
  }
  const replies: Reply[] = [];
  collectReplies(
    { role: 'assistant', content: [{ type: 'text', text: 'a' }, part()] },
    replies,
  );
  assert.deepEqual(replies, [{ id: 'c1', name: 'read', marked: false }]);
  // An unmarked call needs no corroboration, and a string content holds no call.
  assert.equal(corroborated(replies, []), true);
  assert.equal(
    collectReplies({ role: 'assistant', content: 'a' }, []),
    undefined,
  );
});

const withOptions = (providerOptions: object) => marked({ providerOptions });
const details = { openrouter: { reasoning_details: [{ type: 'x' }] } };
const bare = { ...MARK };
Reflect.setPrototypeOf(bare, null);
const unsupportedState = {
  'another provider': withOptions({ anthropic: { reasoning_details: [] } }),
  'an extra key beside the details': withOptions({
    openrouter: { reasoning_details: [], provider: { order: ['x'] } },
  }),
  'an extra provider': withOptions({ ...MARK, other: {} }),
  'an extra key without a value': withOptions({ ...MARK, extra: undefined }),
  'a symbol key': withOptions({ ...MARK, [Symbol('x')]: 1 }),
  'its own toJSON': withOptions({ ...MARK, toJSON: () => MARK }),
  'no prototype': withOptions(bare),
  'details that are not a list': withOptions({
    openrouter: { reasoning_details: {} },
  }),
  'nonempty details': marked({ providerOptions: details }, details),
  'no corroboration': marked({ providerOptions: MARK }, null),
  'corroboration of another call': proposal(undefined, {
    content: [{ ...part({ toolCallId: 'c2' }), ...{ providerMetadata: MARK } }],
    responseMessages: reply({ ...part(), providerOptions: MARK }),
  }),
  'corroboration of another shape': marked(
    { providerOptions: MARK },
    { openrouter: { reasoning_details: [], annotations: [] } },
  ),
  'options on a text part': proposal(undefined, {
    responseMessages: reply(
      { type: 'text', text: 'a', providerOptions: MARK },
      part(),
    ),
  }),
  'options on the message': proposal(undefined, {
    responseMessages: [
      responseMessage({ providerOptions: MARK, content: [part()] }),
    ],
  }),
  'metadata on the message': proposal(undefined, {
    responseMessages: [
      responseMessage({ providerMetadata: MARK, content: [part()] }),
    ],
  }),
  'a reasoning part': proposal(undefined, {
    responseMessages: reply({ type: 'reasoning', text: 'r' }, part()),
  }),
  'a file part': proposal(undefined, {
    responseMessages: reply({ type: 'file', data: 'x' }, part()),
  }),
  'options on an answer': text('x', {
    responseMessages: reply({
      type: 'text',
      text: 'x',
      providerOptions: details,
    }),
  }),
};
for (const [name, result] of Object.entries(unsupportedState)) {
  test(`MOD-15: continuation state with ${name} is refused`, () => {
    assert.equal(problemOf(result), 'unsupported-continuation-state');
  });
}

test('MOD-13 MOD-15: a response message or part that is no plain reply is an unsupported response', () => {
  for (const message of [
    'x',
    null,
    { role: 'tool', content: [] },
    ...[
      'x',
      null,
      {},
      { type: 'tool-result' },
      { type: 'tool-error' },
      { type: 'tool-approval-request' },
      { type: 'tool-approval-response' },
      { type: 'tool-call' },
      { type: 'tool-call', toolCallId: 1 },
    ].map((one) => responseMessage({ content: [one] })),
  ]) {
    assert.equal(
      collectReplies(message, []),
      'unsupported-response',
      JSON.stringify(message),
    );
  }
});
